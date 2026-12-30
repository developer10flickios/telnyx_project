import "server-only";
import { connectToDatabase } from "@/lib/db/mongoose";
import { getMergedDisplayTags } from "@/lib/number-tags";
import { canonicalPhoneDigits, toE164 } from "@/lib/utils";
import {
  DEFAULT_PRODUCT_RULES,
  PortalSettingsModel,
  TelnyxBillingMonthModel,
  TelnyxCallModel,
  TelnyxCampaignModel,
  TelnyxNumberModel,
  TelnyxProfileModel,
  type ITelnyxBillingMonth,
} from "@/models";
import {
  aggregateBillingMonthsData,
  buildAvailableYearsList,
  buildEffectiveRateCard,
  buildFallbackNumberCostBreakdown,
  buildLastNMonthWindows,
  computeCostOptimizations,
  computePeriodComparison,
  computeProductCostAttribution,
  formatMonthLabel,
  normalizePeriodMode,
  parseCdrUsageReportRows,
  parseChargesBreakdownRows,
  parseChargesSummaryPayload,
  parseMdrUsageReportRows,
  resolvePeriodMonthKeys,
  round2,
  round4,
} from "@/server/telnyx/billing-math";
import { listCampaignsOverview } from "@/server/telnyx/campaigns.service";
import { listPhoneNumbersInventory } from "@/server/telnyx/numbers.service";
import { classifyProduct } from "@/server/telnyx/product-classifier";
import { telnyxClient } from "@/server/telnyx/telnyx-client";
import type {
  BillingMonthTrendPoint,
  BillingNumberChargeRow,
  BillingPeriodMode,
  ProductClassificationRule,
  TelnyxBillingOverviewResponse,
  TelnyxInvoiceRow,
} from "@/types/telnyx";

const CURRENT_MONTH_STALE_MS = 20 * 60 * 1000;

let activeBillingSyncPromise: Promise<void> | null = null;

export async function syncBillingLedger(options?: {
  monthsBack?: number;
  forceRefreshAll?: boolean;
  targetMonths?: string[];
}): Promise<void> {
  if (activeBillingSyncPromise) {
    return activeBillingSyncPromise;
  }

  const monthsBack = Math.min(24, Math.max(1, options?.monthsBack ?? 12));
  const forceRefreshAll = Boolean(options?.forceRefreshAll);
  const targetSet = new Set(options?.targetMonths ?? []);

  activeBillingSyncPromise = (async () => {
    try {
      await connectToDatabase();
      const now = new Date();
      const windows = buildLastNMonthWindows(monthsBack, now);

      const [existingDocs, invoices] = await Promise.all([
        TelnyxBillingMonthModel.find({
          monthKey: { $in: windows.map((w) => w.monthKey) },
        })
          .lean()
          .exec(),
        telnyxClient.listInvoices(3),
      ]);

      const existingByMonth = new Map(
        existingDocs.map((d) => [d.monthKey, d])
      );
      const invoiceByMonth = new Map<
        string,
        {
          invoiceId: string;
          fileId: string | null;
          periodStart: string;
          periodEnd: string;
          paid: boolean;
        }
      >();
      for (const inv of invoices) {
        const mk = inv.periodStart.slice(0, 7);
        if (mk && !invoiceByMonth.has(mk)) {
          invoiceByMonth.set(mk, inv);
        }
      }

      const windowsToFetch: typeof windows = [];
      for (const w of windows) {
        const cached = existingByMonth.get(w.monthKey);
        const inv = invoiceByMonth.get(w.monthKey) ?? null;

        if (!cached || forceRefreshAll || targetSet.has(w.monthKey)) {
          windowsToFetch.push(w);
          continue;
        }

        if (w.isCurrentMonth) {
          const syncedMs = cached.syncedAt
            ? new Date(cached.syncedAt).getTime()
            : 0;
          if (now.getTime() - syncedMs > CURRENT_MONTH_STALE_MS) {
            windowsToFetch.push(w);
            continue;
          }
        }

        // Backfill newly issued invoice onto closed cached month without re-pulling usage reports
        if (inv && (!cached.invoice || cached.invoice.paid !== inv.paid)) {
          await TelnyxBillingMonthModel.updateOne(
            { monthKey: w.monthKey },
            { $set: { invoice: inv } }
          ).exec();
        }
      }

      let cursor = 0;
      const concurrency = Math.min(3, Math.max(1, windowsToFetch.length));
      const workers = Array.from({ length: concurrency }, async () => {
        while (cursor < windowsToFetch.length) {
          const w = windowsToFetch[cursor++];
          const [rawSummary, rawBreakdown, rawMdrReport, rawCdrReport] =
            await Promise.all([
              telnyxClient.getChargesSummary(w.startDate, w.endDate),
              telnyxClient.getChargesBreakdown(w.startDate, w.endDate),
              telnyxClient.getMdrUsageSyncReport({
                startDateIso: w.startIso,
                endDateIso: w.endIso,
                aggregationType: "PROFILE",
              }),
              telnyxClient.getCdrUsageSyncReport({
                startDateIso: w.startIso,
                endDateIso: w.endIso,
                aggregationType: "CONNECTION",
              }),
            ]);

          const parsedSummary = parseChargesSummaryPayload(rawSummary);
          const numberBreakdowns = parseChargesBreakdownRows(rawBreakdown);
          const mdrUsage = parseMdrUsageReportRows(rawMdrReport);
          const cdrUsage = parseCdrUsageReportRows(rawCdrReport);

          const totalMeteredCost = round4(
            mdrUsage.smsUsageCost + cdrUsage.voiceUsageCost
          );
          const totalConsumptionCost = round4(
            parsedSummary.totalFixedCost + totalMeteredCost
          );

          await TelnyxBillingMonthModel.updateOne(
            { monthKey: w.monthKey },
            {
              $set: {
                monthKey: w.monthKey,
                startDate: w.startDate,
                endDate: w.endDate,
                isCurrentMonth: w.isCurrentMonth,
                currency: parsedSummary.currency || "USD",
                totals: {
                  paymentsAmount: parsedSummary.paymentsAmount,
                  paymentsCount: parsedSummary.paymentsCount,
                  existingMrc: parsedSummary.existingMrc,
                  newMrc: parsedSummary.newMrc,
                  newOtc: parsedSummary.newOtc,
                  surcharges: parsedSummary.surcharges,
                  credits: parsedSummary.credits,
                  promoCodes: parsedSummary.promoCodes,
                  adjustments: parsedSummary.adjustments,
                  didMrcTotal: parsedSummary.didMrcTotal,
                  addonsMrcTotal: parsedSummary.addonsMrcTotal,
                  cnamMrcTotal: parsedSummary.cnamMrcTotal,
                  callForwardingMrcTotal: parsedSummary.callForwardingMrcTotal,
                  smsFeatureMrcTotal: parsedSummary.smsFeatureMrcTotal,
                  campaign10DlcMrcTotal: parsedSummary.campaign10DlcMrcTotal,
                  campaign10DlcQuantity: parsedSummary.campaign10DlcQuantity,
                  totalFixedCost: parsedSummary.totalFixedCost,
                  smsBaseCost: mdrUsage.smsBaseCost,
                  smsCarrierFeeCost: mdrUsage.smsCarrierFeeCost,
                  smsUsageCost: mdrUsage.smsUsageCost,
                  smsParts: mdrUsage.smsParts,
                  smsOutboundCount: mdrUsage.smsOutboundCount,
                  smsInboundCount: mdrUsage.smsInboundCount,
                  voiceUsageCost: cdrUsage.voiceUsageCost,
                  voiceBilledSec: cdrUsage.voiceBilledSec,
                  voiceCallCount: cdrUsage.voiceCallCount,
                  totalMeteredCost,
                  totalConsumptionCost,
                },
                summaryLines: parsedSummary.lines,
                numberBreakdowns,
                smsByProfile: mdrUsage.rows,
                voiceByConnection: cdrUsage.rows,
                invoice: invoiceByMonth.get(w.monthKey) ?? null,
                syncedAt: new Date(),
              },
            },
            { upsert: true }
          ).exec();
        }
      });

      await Promise.all(workers);

      // Reconcile latest month's per-number MRC & 10DLC campaign fee onto TelnyxNumberModel and TelnyxCampaignModel
      const currentMonthKey = windows[0]?.monthKey;
      if (currentMonthKey) {
        const latestMonthDoc = await TelnyxBillingMonthModel.findOne({
          monthKey: currentMonthKey,
        })
          .lean()
          .exec();

        if (latestMonthDoc) {
          if (latestMonthDoc.numberBreakdowns.length > 0) {
            await TelnyxNumberModel.bulkWrite(
              latestMonthDoc.numberBreakdowns.map((nb) => ({
                updateOne: {
                  filter: { phoneDigits: nb.phoneDigits },
                  update: {
                    $set: {
                      monthlyCost: round2(nb.totalMrc),
                      costBreakdown: {
                        baseDidMrc: nb.baseDidMrc,
                        smsMrc: nb.smsMrc,
                        callForwardingMrc: nb.callForwardingMrc,
                        cnamMrc: nb.cnamMrc,
                        otherMrc: nb.otherMrc,
                        otcCost: nb.otcCost,
                        totalMrc: nb.totalMrc,
                      },
                    },
                  },
                },
              }))
            );
          }

          const dlcTotal = latestMonthDoc.totals.campaign10DlcMrcTotal;
          const dlcQty = latestMonthDoc.totals.campaign10DlcQuantity;
          if (dlcTotal > 0 && dlcQty > 0) {
            const perCampaignFee = round2(dlcTotal / dlcQty);
            await TelnyxCampaignModel.updateMany(
              {
                status: {
                  $in: [
                    "ACTIVE",
                    "MNO_PROVISIONED",
                    "TCR_ACCEPTED",
                    "APPROVED",
                  ],
                },
              },
              { $set: { monthlyFee: perCampaignFee } }
            ).exec();
          }
        }
      }

      await PortalSettingsModel.updateOne(
        { key: "global" },
        { $set: { lastBillingSyncAt: new Date() } },
        { upsert: true }
      ).exec();
    } finally {
      activeBillingSyncPromise = null;
    }
  })();

  return activeBillingSyncPromise;
}

export async function getBillingFlowOverview(params?: {
  periodMode?: BillingPeriodMode | string;
  month?: string;
  year?: string;
  fromMonth?: string;
  toMonth?: string;
  viewerRole?: "ADMIN" | "VIEWER";
}): Promise<TelnyxBillingOverviewResponse> {
  await connectToDatabase();

  const now = new Date();
  const windows12 = buildLastNMonthWindows(12, now);
  const windows24 = buildLastNMonthWindows(24, now);
  const currentMonthKey = windows12[0].monthKey;
  const oldest12Key = windows12[windows12.length - 1].monthKey;

  const periodMode = normalizePeriodMode(params?.periodMode);
  const reqYear = params?.year?.trim();
  const reqFrom = params?.fromMonth?.trim();
  const needs24Months =
    (periodMode === "yearly" &&
      Boolean(reqYear) &&
      reqYear !== "last_12m" &&
      /^\d{4}$/.test(reqYear!) &&
      `${reqYear}-01` < oldest12Key) ||
    (periodMode === "custom" && Boolean(reqFrom) && reqFrom! < oldest12Key);

  const requiredWindows = needs24Months ? windows24 : windows12;

  const existingCount = await TelnyxBillingMonthModel.countDocuments({
    monthKey: { $in: requiredWindows.map((w) => w.monthKey) },
  });
  const currentDocCheck = await TelnyxBillingMonthModel.findOne({
    monthKey: currentMonthKey,
  })
    .select("syncedAt")
    .lean()
    .exec();

  const isStale =
    !currentDocCheck?.syncedAt ||
    now.getTime() - new Date(currentDocCheck.syncedAt).getTime() >
      CURRENT_MONTH_STALE_MS;

  if (existingCount < requiredWindows.length || isStale) {
    await syncBillingLedger({ monthsBack: requiredWindows.length });
  }

  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const [
    wallet,
    autoRecharge,
    rawInvoices,
    billingGroups,
    inventory,
    campaignsData,
    profiles,
    allNumberDocs,
    monthDocs,
    settings,
    recentCallsAgg,
  ] = await Promise.all([
    telnyxClient.getBalance(),
    telnyxClient.getAutoRechargePrefs(),
    telnyxClient.listInvoices(4),
    telnyxClient.listBillingGroups(),
    listPhoneNumbersInventory(),
    listCampaignsOverview(),
    TelnyxProfileModel.find({}).lean().exec(),
    TelnyxNumberModel.find({})
      .select(
        "phoneDigits phoneNumber productOverride autoProduct webhookUrl profileName telnyxTags customTags customerReference messagingProfileId connectionId connectionName lifecycleStatus"
      )
      .lean()
      .exec(),
    TelnyxBillingMonthModel.find({
      monthKey: { $in: windows24.map((w) => w.monthKey) },
    })
      .sort({ monthKey: -1 })
      .lean()
      .exec(),
    PortalSettingsModel.findOne({ key: "global" }).lean().exec(),
    TelnyxCallModel.aggregate([
      {
        $match: {
          startedAt: { $gte: thirtyDaysAgo },
          ownPhoneDigits: { $ne: null },
        },
      },
      {
        $group: {
          _id: "$ownPhoneDigits",
          cost: { $sum: "$cost" },
        },
      },
    ]).exec(),
  ]);

  const rules: ProductClassificationRule[] =
    Array.isArray(settings?.productRules) && settings.productRules.length > 0
      ? settings.productRules
      : DEFAULT_PRODUCT_RULES;

  const sortedMonthDocs: ITelnyxBillingMonth[] = [...monthDocs].sort((a, b) =>
    b.monthKey.localeCompare(a.monthKey)
  );
  const monthDocByKey = new Map(sortedMonthDocs.map((m) => [m.monthKey, m]));

  const periodRes = resolvePeriodMonthKeys({
    availableMonthKeysDesc: sortedMonthDocs.map((m) => m.monthKey),
    currentMonthKey,
    periodMode,
    month: params?.month,
    year: params?.year,
    fromMonth: params?.fromMonth,
    toMonth: params?.toMonth,
  });

  const selectedDocs = periodRes.selectedMonthKeys
    .map((mk) => monthDocByKey.get(mk))
    .filter((d): d is ITelnyxBillingMonth => Boolean(d));
  const previousDocs = periodRes.previousMonthKeys
    .map((mk) => monthDocByKey.get(mk))
    .filter((d): d is ITelnyxBillingMonth => Boolean(d));

  const agg = aggregateBillingMonthsData(selectedDocs, currentMonthKey);
  const comparison = computePeriodComparison({
    selectedDocs,
    previousDocs,
    previousLabel: periodRes.previousLabel,
  });
  const selectedMonthKeySet = new Set(periodRes.selectedMonthKeys);
  const includesCurrentMonth = selectedMonthKeySet.has(currentMonthKey);

  // Build product attribution lookup maps across live + released numbers, profiles, and connections
  const productByDigits = new Map<string, string>();
  const profileVoteMap = new Map<string, Map<string, number>>();
  const connIdVoteMap = new Map<string, Map<string, number>>();
  const connNameVoteMap = new Map<string, Map<string, number>>();

  const addVote = (
    outer: Map<string, Map<string, number>>,
    key: string | null | undefined,
    product: string
  ) => {
    const k = key?.trim();
    if (!k || !product || product === "Unassigned") return;
    let inner = outer.get(k);
    if (!inner) {
      inner = new Map();
      outer.set(k, inner);
    }
    inner.set(product, (inner.get(product) ?? 0) + 1);
  };

  const pickTopVote = (votes?: Map<string, number>): string | undefined => {
    if (!votes || votes.size === 0) return undefined;
    let bestProd: string | undefined;
    let bestCount = -1;
    for (const [prod, cnt] of votes.entries()) {
      if (cnt > bestCount) {
        bestCount = cnt;
        bestProd = prod;
      }
    }
    return bestProd;
  };

  for (const n of allNumberDocs) {
    const prod =
      n.productOverride?.trim() ||
      classifyProduct(
        {
          webhookUrl: n.webhookUrl,
          profileName: n.profileName,
          connectionName: n.connectionName,
          tags: [...(n.telnyxTags ?? []), ...(n.customTags ?? [])],
          customerReference: n.customerReference,
        },
        rules
      );
    productByDigits.set(n.phoneDigits, prod);
    addVote(profileVoteMap, n.messagingProfileId, prod);
    addVote(connIdVoteMap, n.connectionId, prod);
    addVote(
      connNameVoteMap,
      n.connectionName ? n.connectionName.toLowerCase() : null,
      prod
    );
  }

  const productByProfileId = new Map<string, string>();
  for (const p of profiles) {
    const voted = pickTopVote(profileVoteMap.get(p.profileId));
    const classified = classifyProduct(
      { webhookUrl: p.webhookUrl, profileName: p.name },
      rules
    );
    productByProfileId.set(
      p.profileId,
      voted ?? (classified !== "Unassigned" ? classified : "Unassigned")
    );
  }

  const productByConnectionId = new Map<string, string>();
  for (const [cid, votes] of connIdVoteMap.entries()) {
    const top = pickTopVote(votes);
    if (top) productByConnectionId.set(cid, top);
  }

  const productByConnectionName = new Map<string, string>();
  for (const [cname, votes] of connNameVoteMap.entries()) {
    const top = pickTopVote(votes);
    if (top) productByConnectionName.set(cname, top);
  }

  const voice30dCostByProduct = new Map<string, number>();
  for (const c of recentCallsAgg) {
    const digits = String(c._id ?? "");
    const prod = productByDigits.get(digits) ?? "Unassigned";
    voice30dCostByProduct.set(
      prod,
      (voice30dCostByProduct.get(prod) ?? 0) + (Number(c.cost) || 0)
    );
  }

  const liveByDigits = new Map(
    inventory.rows.map((r) => [r.phoneDigits, r])
  );

  const selectedTotals = agg.totals;
  const selectedMonthKey = periodRes.anchorMonth || currentMonthKey;
  const isSelectedCurrent =
    periodRes.periodMode === "monthly" && selectedMonthKey === currentMonthKey;
  const monthsCount = Math.max(1, agg.monthsCount);

  const scaledCampaignsForFallback = campaignsData.campaigns.map((c) => ({
    ...c,
    monthlyFee:
      (Number(c.monthlyFee) > 0 ? Number(c.monthlyFee) : 10) * monthsCount,
  }));

  const productAttribution = computeProductCostAttribution({
    numberBreakdowns: agg.numberBreakdowns,
    liveNumbers: inventory.rows,
    productByDigits,
    campaigns: scaledCampaignsForFallback,
    ledger10DlcTotal: selectedTotals.campaign10DlcMrcTotal,
    smsByProfile: agg.smsByProfile,
    productByProfileId,
    voiceByConnection: agg.voiceByConnection,
    productByConnectionId,
    productByConnectionName,
    voice30dCostByProduct,
  });

  const rateCard = buildEffectiveRateCard({
    summaryLines: agg.summaryLines,
    smsBaseCost: selectedTotals.smsBaseCost,
    smsCarrierFeeCost: selectedTotals.smsCarrierFeeCost,
    smsUsageCost: selectedTotals.smsUsageCost,
    smsParts: selectedTotals.smsParts,
    voiceUsageCost: selectedTotals.voiceUsageCost,
    voiceBilledSec: selectedTotals.voiceBilledSec,
    newOtc: selectedTotals.newOtc,
    monthsCount,
  });

  // Build Per-Number Itemized Charge Rows across the selected period
  const numberChargeMap = new Map<string, BillingNumberChargeRow>();
  for (const nb of agg.numberBreakdowns) {
    const live = liveByDigits.get(nb.phoneDigits);
    const prod =
      live?.product ?? productByDigits.get(nb.phoneDigits) ?? "Unassigned";
    const usage30d = live?.cost30d ?? 0;
    const avgMoMrc = round2(nb.avgMonthlyMrc);
    numberChargeMap.set(nb.phoneDigits, {
      phoneDigits: nb.phoneDigits,
      phoneNumber: live?.phoneNumber ?? nb.phoneNumber,
      chargeType: nb.chargeType,
      product: prod,
      usageStatus: live ? live.usageStatus : "released",
      doNotRelease: live?.doNotRelease ?? false,
      campaignId: live?.campaignId ?? null,
      campaignName: live?.campaignName ?? null,
      profileName: live?.profileName ?? null,
      tags: live ? getMergedDisplayTags(live.telnyxTags, live.customTags) : [],
      purposeNote: live?.purposeNote ?? null,
      assignedOwnerLabel: live?.assignedOwnerLabel ?? null,
      voiceForwardingEnabled:
        live?.voiceForwardingEnabled ?? nb.callForwardingMrc > 0,
      cnamListingEnabled: live?.cnamListingEnabled ?? nb.cnamMrc > 0,
      monthsBilled: nb.monthsBilled,
      avgMonthlyMrc: avgMoMrc,
      annualizedMrc: round2(avgMoMrc * 12),
      baseDidMrc: round2(nb.baseDidMrc),
      smsMrc: round2(nb.smsMrc),
      callForwardingMrc: round2(nb.callForwardingMrc),
      cnamMrc: round2(nb.cnamMrc),
      otherMrc: round2(nb.otherMrc),
      otcCost: round2(nb.otcCost),
      totalMrc: round2(nb.totalMrc),
      usage30dCost: round4(usage30d),
      outbound30d: live?.outboundCount30d ?? 0,
      inbound30d: live?.inboundCount30d ?? 0,
      calls30d: live?.callCount30d ?? 0,
      totalMonthlyWithUsage: round4(
        nb.totalMrc + nb.otcCost + (includesCurrentMonth ? usage30d : 0)
      ),
    });
  }

  if (includesCurrentMonth) {
    for (const live of inventory.rows) {
      if (numberChargeMap.has(live.phoneDigits)) continue;
      const cb = live.costBreakdown;
      const avgMoMrc = round2(cb.totalMrc);
      numberChargeMap.set(live.phoneDigits, {
        phoneDigits: live.phoneDigits,
        phoneNumber: live.phoneNumber,
        chargeType: live.phoneNumberType || "local",
        product: live.product,
        usageStatus: live.usageStatus,
        doNotRelease: live.doNotRelease,
        campaignId: live.campaignId,
        campaignName: live.campaignName,
        profileName: live.profileName,
        tags: getMergedDisplayTags(live.telnyxTags, live.customTags),
        purposeNote: live.purposeNote ?? null,
        assignedOwnerLabel: live.assignedOwnerLabel ?? null,
        voiceForwardingEnabled: live.voiceForwardingEnabled,
        cnamListingEnabled: live.cnamListingEnabled,
        monthsBilled: 1,
        avgMonthlyMrc: avgMoMrc,
        annualizedMrc: round2(avgMoMrc * 12),
        baseDidMrc: round2(cb.baseDidMrc),
        smsMrc: round2(cb.smsMrc),
        callForwardingMrc: round2(cb.callForwardingMrc),
        cnamMrc: round2(cb.cnamMrc),
        otherMrc: round2(cb.otherMrc),
        otcCost: round2(cb.otcCost),
        totalMrc: round2(cb.totalMrc),
        usage30dCost: round4(live.cost30d),
        outbound30d: live.outboundCount30d,
        inbound30d: live.inboundCount30d,
        calls30d: live.callCount30d,
        totalMonthlyWithUsage: round4(
          cb.totalMrc + cb.otcCost + live.cost30d
        ),
      });
    }
  }

  const numberCharges = [...numberChargeMap.values()].sort(
    (a, b) => b.totalMonthlyWithUsage - a.totalMonthlyWithUsage
  );

  // Build Chronological Trend Series (12m default, up to 24m if older months are cached)
  const oldestCachedKey =
    sortedMonthDocs[sortedMonthDocs.length - 1]?.monthKey ?? oldest12Key;
  const chartWindows = windows24.filter(
    (w) => w.monthKey >= oldestCachedKey || w.monthKey >= oldest12Key
  );
  const trend12m: BillingMonthTrendPoint[] = [...chartWindows]
    .reverse()
    .map((w) => {
      const m = monthDocByKey.get(w.monthKey);
      const t = m?.totals;
      const didMrc = round2(t?.didMrcTotal ?? 0);
      const addonsMrc = round2(t?.addonsMrcTotal ?? 0);
      const campaign10DlcMrc = round2(t?.campaign10DlcMrcTotal ?? 0);
      const totalFixedCost = round2(t?.totalFixedCost ?? 0);
      const otcAndOtherFixed = round2(
        Math.max(0, totalFixedCost - didMrc - addonsMrc - campaign10DlcMrc)
      );
      return {
        monthKey: w.monthKey,
        label: formatMonthLabel(w.monthKey, false),
        isCurrentMonth: w.isCurrentMonth,
        inSelectedPeriod: selectedMonthKeySet.has(w.monthKey),
        didMrc,
        addonsMrc,
        campaign10DlcMrc,
        otcAndOtherFixed,
        totalFixedCost,
        smsBaseCost: round2(t?.smsBaseCost ?? 0),
        smsCarrierFeeCost: round2(t?.smsCarrierFeeCost ?? 0),
        smsUsageCost: round2(t?.smsUsageCost ?? 0),
        voiceUsageCost: round2(t?.voiceUsageCost ?? 0),
        totalMeteredCost: round2(t?.totalMeteredCost ?? 0),
        totalConsumptionCost: round2(t?.totalConsumptionCost ?? 0),
        paymentsAmount: round2(t?.paymentsAmount ?? 0),
        paymentsCount: t?.paymentsCount ?? 0,
        creditsAmount: round2((t?.credits ?? 0) + (t?.promoCodes ?? 0)),
        invoiceId: m?.invoice?.invoiceId ?? null,
        invoicePaid: m?.invoice?.paid ?? null,
      };
    });

  // Build Invoices Archive enriched with cached monthly totals & period flag
  const invoices: TelnyxInvoiceRow[] = rawInvoices.map((inv) => {
    const mk = inv.periodStart.slice(0, 7);
    const cached = monthDocByKey.get(mk);
    return {
      invoiceId: inv.invoiceId,
      fileId: inv.fileId,
      periodStart: inv.periodStart,
      periodEnd: inv.periodEnd,
      monthKey: mk,
      paid: inv.paid,
      fixedCostTotal: cached ? round2(cached.totals.totalFixedCost) : null,
      meteredCostTotal: cached ? round2(cached.totals.totalMeteredCost) : null,
      paymentsTotal: cached ? round2(cached.totals.paymentsAmount) : null,
      estimatedTotalSpend: cached
        ? round2(cached.totals.totalConsumptionCost)
        : null,
      inSelectedPeriod: selectedMonthKeySet.has(mk),
    };
  });

  // Live Inventory Snapshot & Annualized Run-Rate for Projections & Calculator
  const vanityNumbers = inventory.rows.filter((r) =>
    String(r.phoneNumberType ?? "")
      .toLowerCase()
      .includes("vanity")
  ).length;
  const localNumbers = Math.max(0, inventory.rows.length - vanityNumbers);
  const activeCampaignList = campaignsData.campaigns.filter((c) =>
    ["ACTIVE", "MNO_PROVISIONED", "TCR_ACCEPTED", "APPROVED"].includes(
      String(c.status || "").toUpperCase()
    )
  );
  const cnamEnabledNumbers = inventory.rows.filter(
    (r) => r.cnamListingEnabled || r.costBreakdown.cnamMrc > 0
  ).length;
  const callForwardingNumbers = inventory.rows.filter(
    (r) => r.voiceForwardingEnabled || r.costBreakdown.callForwardingMrc > 0
  ).length;
  const smsEnabledNumbers = inventory.rows.filter(
    (r) => Boolean(r.messagingProfileId) || r.costBreakdown.smsMrc > 0
  ).length;

  const liveNumbersMrc = inventory.rows.reduce(
    (s, r) => s + r.costBreakdown.totalMrc,
    0
  );
  const liveCampaignsMrc = activeCampaignList.reduce(
    (s, c) => s + (Number(c.monthlyFee) > 0 ? Number(c.monthlyFee) : 10),
    0
  );
  const currentMonthlyFixedRunRate = round2(liveNumbersMrc + liveCampaignsMrc);

  const closedInSelected = selectedDocs.filter(
    (d) => !d.isCurrentMonth && d.monthKey !== currentMonthKey
  );
  const recentClosedFallback = sortedMonthDocs
    .filter((d) => !d.isCurrentMonth && d.monthKey !== currentMonthKey)
    .slice(0, 3);
  const paceDocs =
    closedInSelected.length > 0
      ? closedInSelected
      : recentClosedFallback.length > 0
        ? recentClosedFallback
        : selectedDocs;
  const paceDenom = Math.max(1, paceDocs.length);

  const avgMonthlySmsSegments = Math.round(
    paceDocs.reduce((s, d) => s + (d.totals?.smsParts ?? 0), 0) / paceDenom
  );
  const avgMonthlyVoiceMinutes = round2(
    paceDocs.reduce((s, d) => s + (d.totals?.voiceBilledSec ?? 0) / 60, 0) /
      paceDenom
  );
  const paceMeteredMonthly =
    paceDocs.reduce((s, d) => s + (d.totals?.totalMeteredCost ?? 0), 0) /
    paceDenom;

  const effectiveSmsBaseRate =
    selectedTotals.smsParts > 0
      ? round4(selectedTotals.smsBaseCost / selectedTotals.smsParts)
      : 0.004;
  const effectiveSmsCarrierRate =
    selectedTotals.smsParts > 0
      ? round4(selectedTotals.smsCarrierFeeCost / selectedTotals.smsParts)
      : 0.0042;
  const effectiveSmsRatePerSegment =
    selectedTotals.smsParts > 0
      ? round4(selectedTotals.smsUsageCost / selectedTotals.smsParts)
      : 0.0082;
  const totalVoiceMins = selectedTotals.voiceBilledSec / 60;
  const effectiveVoiceRatePerMin =
    totalVoiceMins > 0
      ? round4(selectedTotals.voiceUsageCost / totalVoiceMins)
      : 0.007;

  const fixedRunRateBase =
    currentMonthlyFixedRunRate > 0
      ? currentMonthlyFixedRunRate
      : selectedTotals.totalFixedCost / monthsCount;
  const annualizedRunRateSpend = round2(
    (fixedRunRateBase + paceMeteredMonthly) * 12
  );

  const selectedLabel = periodRes.label;
  const optimizer = computeCostOptimizations({
    liveNumbers: inventory.rows,
    autoRecharge,
    paymentsCount: Math.round(selectedTotals.paymentsCount / monthsCount),
    paymentsAmount: round2(selectedTotals.paymentsAmount / monthsCount),
    monthLabel: selectedLabel,
  });

  const latestSyncedDoc = selectedDocs[0] ?? sortedMonthDocs[0];

  return {
    viewerRole: params?.viewerRole ?? "ADMIN",
    periodMode: periodRes.periodMode,
    selectedMonth: selectedMonthKey,
    selectedYear: periodRes.selectedYear,
    fromMonth: periodRes.fromMonth,
    toMonth: periodRes.toMonth,
    availableMonths: sortedMonthDocs.map((m) => ({
      monthKey: m.monthKey,
      label: formatMonthLabel(m.monthKey, m.monthKey === currentMonthKey),
      isCurrentMonth: m.monthKey === currentMonthKey,
      totalConsumptionCost: round2(m.totals.totalConsumptionCost),
      paymentsAmount: round2(m.totals.paymentsAmount),
    })),
    availableYears: buildAvailableYearsList(sortedMonthDocs, currentMonthKey),
    lastBillingSyncAt: settings?.lastBillingSyncAt
      ? new Date(settings.lastBillingSyncAt).toISOString()
      : latestSyncedDoc?.syncedAt
        ? new Date(latestSyncedDoc.syncedAt).toISOString()
        : null,
    wallet,
    autoRecharge,
    liveInventorySnapshot: {
      totalNumbers: inventory.rows.length,
      localNumbers,
      vanityNumbers,
      activeCampaigns: activeCampaignList.length,
      cnamEnabledNumbers,
      callForwardingNumbers,
      smsEnabledNumbers,
      currentMonthlyFixedRunRate,
      avgMonthlySmsSegments,
      avgMonthlyVoiceMinutes,
      effectiveSmsRatePerSegment,
      effectiveSmsBaseRate,
      effectiveSmsCarrierRate,
      effectiveVoiceRatePerMin,
    },
    selectedMonthSummary: {
      periodMode: periodRes.periodMode,
      monthsCount,
      includedMonths: agg.includedMonths,
      monthKey: selectedMonthKey,
      label: selectedLabel,
      startDate: agg.startDate,
      endDate: agg.endDate,
      isCurrentMonth: isSelectedCurrent,
      currency: agg.currency,
      paymentsAmount: round2(selectedTotals.paymentsAmount),
      paymentsCount: selectedTotals.paymentsCount,
      existingMrc: round2(selectedTotals.existingMrc),
      newMrc: round2(selectedTotals.newMrc),
      newOtc: round2(selectedTotals.newOtc),
      surcharges: round2(selectedTotals.surcharges),
      credits: round2(selectedTotals.credits + selectedTotals.promoCodes),
      totalFixedCost: round2(selectedTotals.totalFixedCost),
      didMrcTotal: round2(selectedTotals.didMrcTotal),
      addonsMrcTotal: round2(selectedTotals.addonsMrcTotal),
      cnamMrcTotal: round2(selectedTotals.cnamMrcTotal),
      callForwardingMrcTotal: round2(selectedTotals.callForwardingMrcTotal),
      smsFeatureMrcTotal: round2(selectedTotals.smsFeatureMrcTotal),
      campaign10DlcMrcTotal: round2(selectedTotals.campaign10DlcMrcTotal),
      smsBaseCost: round2(selectedTotals.smsBaseCost),
      smsCarrierFeeCost: round2(selectedTotals.smsCarrierFeeCost),
      smsUsageCost: round2(selectedTotals.smsUsageCost),
      smsParts: selectedTotals.smsParts,
      smsOutboundCount: selectedTotals.smsOutboundCount,
      smsInboundCount: selectedTotals.smsInboundCount,
      voiceUsageCost: round2(selectedTotals.voiceUsageCost),
      voiceBilledSec: selectedTotals.voiceBilledSec,
      voiceCallCount: selectedTotals.voiceCallCount,
      totalMeteredCost: round2(selectedTotals.totalMeteredCost),
      totalConsumptionCost: round2(selectedTotals.totalConsumptionCost),
      monthlyAverageSpend: round2(
        selectedTotals.totalConsumptionCost / monthsCount
      ),
      monthlyAverageFixed: round2(selectedTotals.totalFixedCost / monthsCount),
      monthlyAverageMetered: round2(
        selectedTotals.totalMeteredCost / monthsCount
      ),
      annualizedRunRateSpend,
      netWalletDelta: round2(
        selectedTotals.paymentsAmount - selectedTotals.totalConsumptionCost
      ),
      comparison,
    },
    trend12m,
    productAttribution,
    categoryLines: agg.summaryLines,
    rateCard,
    numberCharges,
    invoices,
    billingGroups,
    optimizer,
  };
}

export async function executeCostOptimizerAction(params: {
  action: "disable_cnam" | "disable_call_forwarding";
  phoneNumbers: string[];
}): Promise<{
  updatedCount: number;
  estimatedMonthlySavings: number;
  results: Array<{
    phoneNumber: string;
    success: boolean;
    savedMonthly: number;
    error?: string;
  }>;
}> {
  await connectToDatabase();
  const targets = [
    ...new Set(
      params.phoneNumbers
        .map((p) => toE164(p))
        .filter((p): p is string => Boolean(p))
    ),
  ].slice(0, 25);

  if (targets.length === 0) {
    throw new Error("Select at least one valid phone number.");
  }

  const results: Array<{
    phoneNumber: string;
    success: boolean;
    savedMonthly: number;
    error?: string;
  }> = [];
  let updatedCount = 0;
  let estimatedMonthlySavings = 0;

  for (const e164 of targets) {
    const digits = canonicalPhoneDigits(e164);
    const doc = await TelnyxNumberModel.findOne({ phoneDigits: digits })
      .lean()
      .exec();

    if (!doc || !doc.telnyxPhoneId) {
      results.push({
        phoneNumber: e164,
        success: false,
        savedMonthly: 0,
        error: "Phone number or Telnyx Phone ID missing — run Sync first.",
      });
      continue;
    }

    const fallbackCb = buildFallbackNumberCostBreakdown({
      monthlyCost: doc.monthlyCost,
      phoneNumberType: doc.phoneNumberType,
      messagingProfileId: doc.messagingProfileId,
      voiceForwardingEnabled: doc.voiceForwardingEnabled,
      voiceForwardsTo: doc.voiceForwardsTo,
      cnamListingEnabled: doc.cnamListingEnabled,
    });
    const cb = doc.costBreakdown ?? fallbackCb;

    try {
      if (params.action === "disable_cnam") {
        await telnyxClient.updateVoiceSettings(doc.telnyxPhoneId, {
          cnamListingEnabled: false,
        });
        const saved = cb.cnamMrc > 0 ? cb.cnamMrc : 0.4;
        const nextCb = {
          ...cb,
          cnamMrc: 0,
          totalMrc: round4(Math.max(0, cb.totalMrc - cb.cnamMrc)),
        };
        await TelnyxNumberModel.updateOne(
          { phoneDigits: digits },
          {
            $set: {
              cnamListingEnabled: false,
              costBreakdown: nextCb,
              monthlyCost: round2(nextCb.totalMrc),
            },
          }
        ).exec();

        updatedCount += 1;
        estimatedMonthlySavings = round2(estimatedMonthlySavings + saved);
        results.push({
          phoneNumber: e164,
          success: true,
          savedMonthly: round2(saved),
        });
      } else {
        await telnyxClient.updateVoiceSettings(doc.telnyxPhoneId, {
          enabled: false,
          forwardsTo: "",
        });
        const saved =
          cb.callForwardingMrc > 0 ? cb.callForwardingMrc : 0.2;
        const nextCb = {
          ...cb,
          callForwardingMrc: 0,
          totalMrc: round4(Math.max(0, cb.totalMrc - cb.callForwardingMrc)),
        };
        await TelnyxNumberModel.updateOne(
          { phoneDigits: digits },
          {
            $set: {
              voiceForwardingEnabled: false,
              costBreakdown: nextCb,
              monthlyCost: round2(nextCb.totalMrc),
            },
          }
        ).exec();

        updatedCount += 1;
        estimatedMonthlySavings = round2(estimatedMonthlySavings + saved);
        results.push({
          phoneNumber: e164,
          success: true,
          savedMonthly: round2(saved),
        });
      }
    } catch (err: any) {
      results.push({
        phoneNumber: e164,
        success: false,
        savedMonthly: 0,
        error: err?.message || "Failed to update Telnyx voice setting",
      });
    }
  }

  return { updatedCount, estimatedMonthlySavings, results };
}
