import { canonicalPhoneDigits, toE164 } from "@/lib/utils";
import type {
  ITelnyxBillingMonth,
  StoredConnectionVoiceUsageItem,
  StoredNumberChargeItem,
  StoredProfileSmsUsageItem,
} from "@/models/telnyx-billing-month.model";
import type {
  BillingAvailableYear,
  BillingPeriodComparison,
  BillingPeriodMode,
  BillingSummaryCategoryLine,
  CostOptimizationCandidate,
  CostOptimizationSummary,
  NumberCostBreakdown,
  ProductCostAttributionRow,
  RateCardEntry,
  TelnyxAutoRechargePrefs,
  TelnyxCampaignRow,
  TelnyxNumberRow,
} from "@/types/telnyx";

export interface AggregatedNumberChargeItem extends StoredNumberChargeItem {
  monthsBilled: number;
  avgMonthlyMrc: number;
}

export function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function round4(n: number): number {
  return Math.round((Number(n) || 0) * 10000) / 10000;
}

export function formatMonthLabel(
  monthKey: string,
  isCurrentMonth = false
): string {
  const [yStr, mStr] = monthKey.split("-");
  const year = Number(yStr);
  const monthIdx = Number(mStr) - 1;
  const names = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const base =
    Number.isFinite(year) && monthIdx >= 0 && monthIdx < 12
      ? `${names[monthIdx]} ${year}`
      : monthKey;
  return isCurrentMonth ? `${base} (MTD)` : base;
}

export function buildLastNMonthWindows(
  monthsBack = 12,
  now = new Date()
): Array<{
  monthKey: string;
  startDate: string;
  endDate: string;
  startIso: string;
  endIso: string;
  isCurrentMonth: boolean;
}> {
  const out: Array<{
    monthKey: string;
    startDate: string;
    endDate: string;
    startIso: string;
    endIso: string;
    isCurrentMonth: boolean;
  }> = [];

  const curYear = now.getUTCFullYear();
  const curMonth = now.getUTCMonth(); // 0-indexed
  const curDay = now.getUTCDate();

  for (let offset = 0; offset < monthsBack; offset++) {
    const d = new Date(Date.UTC(curYear, curMonth - offset, 1));
    const y = d.getUTCFullYear();
    const m0 = d.getUTCMonth();
    const mStr = String(m0 + 1).padStart(2, "0");
    const monthKey = `${y}-${mStr}`;
    const isCurrentMonth = offset === 0;

    const lastDayOfMonth = new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
    const effectiveEndDay = isCurrentMonth
      ? Math.min(curDay, lastDayOfMonth)
      : lastDayOfMonth;

    const startDate = `${y}-${mStr}-01`;
    const endDate = `${y}-${mStr}-${String(effectiveEndDay).padStart(2, "0")}`;

    out.push({
      monthKey,
      startDate,
      endDate,
      startIso: `${startDate}T00:00:00Z`,
      endIso: isCurrentMonth
        ? now.toISOString()
        : `${y}-${mStr}-${String(lastDayOfMonth).padStart(2, "0")}T23:59:59Z`,
      isCurrentMonth,
    });
  }

  return out;
}

export function buildFallbackNumberCostBreakdown(input: {
  monthlyCost?: number | null;
  phoneNumberType?: string | null;
  messagingProfileId?: string | null;
  voiceForwardingEnabled?: boolean;
  voiceForwardsTo?: string | null;
  cnamListingEnabled?: boolean;
}): NumberCostBreakdown {
  const isVanity = String(input.phoneNumberType ?? "")
    .toLowerCase()
    .includes("vanity");
  const baseDidMrc =
    typeof input.monthlyCost === "number" &&
    Number.isFinite(input.monthlyCost) &&
    input.monthlyCost > 0
      ? round4(input.monthlyCost)
      : isVanity
        ? 2.0
        : 1.0;
  const smsMrc = input.messagingProfileId ? 0.1 : 0;
  const callForwardingMrc =
    input.voiceForwardingEnabled && input.voiceForwardsTo ? 0.2 : 0;
  const cnamMrc = input.cnamListingEnabled ? 0.4 : 0;
  const totalMrc = round4(baseDidMrc + smsMrc + callForwardingMrc + cnamMrc);

  return {
    baseDidMrc,
    smsMrc,
    callForwardingMrc,
    cnamMrc,
    otherMrc: 0,
    otcCost: 0,
    totalMrc,
  };
}

export function parseChargesBreakdownRows(
  rawResults: Array<Record<string, any>>
): StoredNumberChargeItem[] {
  const byDigits = new Map<string, StoredNumberChargeItem>();

  for (const r of rawResults) {
    const rawTn = String(r?.tn ?? r?.phone_number ?? "").trim();
    const e164 = toE164(rawTn) ?? rawTn;
    const digits = canonicalPhoneDigits(e164);
    if (!digits) continue;

    const existing = byDigits.get(digits) ?? {
      phoneDigits: digits,
      phoneNumber: e164,
      chargeType: String(r?.charge_type ?? "long-code-number"),
      baseDidMrc: 0,
      smsMrc: 0,
      callForwardingMrc: 0,
      cnamMrc: 0,
      otherMrc: 0,
      otcCost: 0,
      totalMrc: 0,
    };

    const services = Array.isArray(r?.services) ? r.services : [];
    for (const s of services) {
      const cost = Math.abs(Number(s?.cost ?? 0)) || 0;
      if (cost === 0) continue;
      const costType = String(s?.cost_type ?? "mrc").toLowerCase();
      const name = String(s?.name ?? "").toLowerCase();

      if (costType === "otc") {
        existing.otcCost = round4(existing.otcCost + cost);
      } else if (name === "numbers" || name.includes("did")) {
        existing.baseDidMrc = round4(existing.baseDidMrc + cost);
      } else if (name.includes("sms") || name.includes("messaging")) {
        existing.smsMrc = round4(existing.smsMrc + cost);
      } else if (name.includes("forward")) {
        existing.callForwardingMrc = round4(existing.callForwardingMrc + cost);
      } else if (name.includes("cnam") || name.includes("caller")) {
        existing.cnamMrc = round4(existing.cnamMrc + cost);
      } else {
        existing.otherMrc = round4(existing.otherMrc + cost);
      }
    }

    existing.totalMrc = round4(
      existing.baseDidMrc +
        existing.smsMrc +
        existing.callForwardingMrc +
        existing.cnamMrc +
        existing.otherMrc
    );
    byDigits.set(digits, existing);
  }

  return [...byDigits.values()].sort((a, b) => b.totalMrc - a.totalMrc);
}

export function parseChargesSummaryPayload(rawData: Record<string, any> | null): {
  currency: string;
  paymentsAmount: number;
  paymentsCount: number;
  existingMrc: number;
  newMrc: number;
  newOtc: number;
  surcharges: number;
  credits: number;
  promoCodes: number;
  adjustments: number;
  didMrcTotal: number;
  addonsMrcTotal: number;
  cnamMrcTotal: number;
  callForwardingMrcTotal: number;
  smsFeatureMrcTotal: number;
  campaign10DlcMrcTotal: number;
  campaign10DlcQuantity: number;
  totalFixedCost: number;
  lines: BillingSummaryCategoryLine[];
} {
  const t = rawData?.total ?? {};
  const currency = String(rawData?.currency ?? "USD");

  const paymentsAmount = round4(Math.abs(Number(t.payments ?? 0)) || 0);
  const existingMrc = round4(Math.abs(Number(t.existing_mrc ?? 0)) || 0);
  const newMrc = round4(Math.abs(Number(t.new_mrc ?? 0)) || 0);
  const newOtc = round4(Math.abs(Number(t.new_otc ?? 0)) || 0);
  const surcharges = round4(Math.abs(Number(t.surcharges ?? 0)) || 0);
  const credits = round4(Math.abs(Number(t.credits ?? 0)) || 0);
  const promoCodes = round4(Math.abs(Number(t.promo_codes ?? 0)) || 0);
  const adjustments = round4(Math.abs(Number(t.ledger_adjustments ?? 0)) || 0);

  const rawLines = Array.isArray(rawData?.summary?.lines)
    ? rawData.summary.lines
    : [];

  let paymentsCount = 0;
  let didMrcTotal = 0;
  let addonsMrcTotal = 0;
  let cnamMrcTotal = 0;
  let callForwardingMrcTotal = 0;
  let smsFeatureMrcTotal = 0;
  let campaign10DlcMrcTotal = 0;
  let campaign10DlcQuantity = 0;

  const lines: BillingSummaryCategoryLine[] = [];

  for (const l of rawLines) {
    const alias = String(l?.alias ?? "").trim().toLowerCase();
    const name = String(l?.name ?? alias ?? "Line Item").trim();
    const lineType = String(l?.type ?? "simple").toLowerCase();
    const section = String(l?.section ?? "").toLowerCase();

    let existingQty = 0;
    let exMrc = 0;
    let newQty = 0;
    let nMrc = 0;
    let nOtc = 0;
    let totalAmount = 0;

    if (lineType === "comparative") {
      existingQty = Number(l?.existing_this_month?.quantity ?? 0) || 0;
      exMrc = Math.abs(Number(l?.existing_this_month?.mrc ?? 0)) || 0;
      newQty = Number(l?.new_this_month?.quantity ?? 0) || 0;
      nMrc = Math.abs(Number(l?.new_this_month?.mrc ?? 0)) || 0;
      nOtc = Math.abs(Number(l?.new_this_month?.otc ?? 0)) || 0;
      totalAmount = round4(exMrc + nMrc + nOtc);
    } else {
      existingQty = Number(l?.quantity ?? 0) || 0;
      totalAmount = round4(Math.abs(Number(l?.amount ?? 0)) || 0);
    }

    const totalQty = existingQty + newQty;

    let category: BillingSummaryCategoryLine["category"] = "other";
    let unitLabel = "units";
    if (["local", "vanity", "toll_free", "wireless"].includes(alias)) {
      category = "did";
      unitLabel = "numbers";
      didMrcTotal = round4(didMrcTotal + exMrc + nMrc);
    } else if (alias === "10dlc") {
      category = "compliance";
      unitLabel = "campaigns";
      campaign10DlcMrcTotal = round4(campaign10DlcMrcTotal + exMrc + nMrc);
      campaign10DlcQuantity = Math.max(campaign10DlcQuantity, totalQty);
    } else if (
      [
        "cnam",
        "call_forwarding",
        "sms",
        "inbound_block_call",
        "high_definition_voice",
        "bcid",
        "emergency",
        "channels",
        "number_reputation",
        "bundle_pricing",
      ].includes(alias)
    ) {
      category = "addon";
      unitLabel = "numbers";
      addonsMrcTotal = round4(addonsMrcTotal + exMrc + nMrc);
      if (alias === "cnam") cnamMrcTotal = round4(cnamMrcTotal + exMrc + nMrc);
      if (alias === "call_forwarding")
        callForwardingMrcTotal = round4(callForwardingMrcTotal + exMrc + nMrc);
      if (alias === "sms")
        smsFeatureMrcTotal = round4(smsFeatureMrcTotal + exMrc + nMrc);
    } else if (alias === "payments") {
      category = "payment";
      unitLabel = "recharges";
      paymentsCount = totalQty;
    } else if (
      section === "account_credits" ||
      alias === "promo_codes" ||
      alias.includes("credit")
    ) {
      category = "credit";
      unitLabel = "credits";
    }

    const unitRateEstimate =
      existingQty > 0 && exMrc > 0
        ? round4(exMrc / existingQty)
        : totalQty > 0 && totalAmount > 0 && category !== "payment"
          ? round4(totalAmount / totalQty)
          : null;

    if (totalAmount > 0 || totalQty > 0 || ["local", "vanity", "toll_free", "10dlc", "cnam", "call_forwarding", "sms", "payments"].includes(alias)) {
      lines.push({
        alias,
        name,
        category,
        existingQuantity: existingQty,
        existingMrc: round4(exMrc),
        newQuantity: newQty,
        newMrc: round4(nMrc),
        newOtc: round4(nOtc),
        totalQuantity: totalQty,
        unitRateEstimate,
        totalAmount,
        unitLabel,
      });
    }
  }

  const summedFixed = round4(existingMrc + newMrc + newOtc + surcharges);
  const fallbackFixed = round4(
    didMrcTotal + addonsMrcTotal + campaign10DlcMrcTotal + newOtc + surcharges
  );
  const totalFixedCost = summedFixed > 0 ? summedFixed : fallbackFixed;

  return {
    currency,
    paymentsAmount,
    paymentsCount,
    existingMrc,
    newMrc,
    newOtc,
    surcharges,
    credits,
    promoCodes,
    adjustments,
    didMrcTotal,
    addonsMrcTotal,
    cnamMrcTotal,
    callForwardingMrcTotal,
    smsFeatureMrcTotal,
    campaign10DlcMrcTotal,
    campaign10DlcQuantity,
    totalFixedCost,
    lines,
  };
}

export function parseMdrUsageReportRows(
  rawRows: Array<Record<string, any>>
): {
  smsBaseCost: number;
  smsCarrierFeeCost: number;
  smsUsageCost: number;
  smsParts: number;
  smsOutboundCount: number;
  smsInboundCount: number;
  rows: StoredProfileSmsUsageItem[];
} {
  // Filter out global summary rows if specific profile rows also exist
  const hasSpecificProfiles = rawRows.some((r) => {
    const pid = String(r?.profile_id ?? "").trim();
    return pid !== "" && pid.toLowerCase() !== "all";
  });

  let smsBaseCost = 0;
  let smsCarrierFeeCost = 0;
  let smsUsageCost = 0;
  let smsParts = 0;
  let smsOutboundCount = 0;
  let smsInboundCount = 0;
  const rows: StoredProfileSmsUsageItem[] = [];

  for (const r of rawRows) {
    const pid = String(r?.profile_id ?? "").trim();
    const pname = String(r?.profile_name ?? "Unassigned").trim();
    if (
      hasSpecificProfiles &&
      pid.toLowerCase() === "all" &&
      pname.toLowerCase() === "all"
    ) {
      continue;
    }

    const rawDir = String(r?.direction ?? "outbound").toLowerCase();
    const direction: "inbound" | "outbound" = rawDir.includes("in")
      ? "inbound"
      : "outbound";
    const totalCost = Math.abs(Number(r?.cost ?? 0)) || 0;
    const carrierFeeCost =
      Math.abs(Number(r?.carrier_passthrough_fee ?? 0)) || 0;
    const baseCost = Math.max(0, round4(totalCost - carrierFeeCost));
    const parts = Number(r?.parts ?? 0) || 0;
    const sent = Number(r?.sent ?? 0) || 0;
    const delivered = Number(r?.delivered ?? 0) || 0;
    const received = Number(r?.received ?? 0) || 0;

    smsBaseCost = round4(smsBaseCost + baseCost);
    smsCarrierFeeCost = round4(smsCarrierFeeCost + carrierFeeCost);
    smsUsageCost = round4(smsUsageCost + totalCost);
    smsParts += parts;
    if (direction === "outbound") {
      smsOutboundCount += sent > 0 ? sent : parts;
    } else {
      smsInboundCount += received > 0 ? received : parts;
    }

    rows.push({
      profileId: pid && pid.toLowerCase() !== "all" ? pid : "unassigned",
      profileName:
        pname && pname.toLowerCase() !== "all" ? pname : "No Messaging Profile",
      direction,
      messageType: String(r?.message_type ?? "SMS"),
      sent,
      delivered,
      received,
      parts,
      baseCost: round4(baseCost),
      carrierFeeCost: round4(carrierFeeCost),
      totalCost: round4(totalCost),
    });
  }

  return {
    smsBaseCost,
    smsCarrierFeeCost,
    smsUsageCost,
    smsParts,
    smsOutboundCount,
    smsInboundCount,
    rows,
  };
}

export function parseCdrUsageReportRows(
  rawRows: Array<Record<string, any>>
): {
  voiceUsageCost: number;
  voiceBilledSec: number;
  voiceCallCount: number;
  rows: StoredConnectionVoiceUsageItem[];
} {
  let voiceUsageCost = 0;
  let voiceBilledSec = 0;
  let voiceCallCount = 0;
  const rows: StoredConnectionVoiceUsageItem[] = [];

  for (const r of rawRows) {
    const cid = String(r?.connection_id ?? "").trim();
    const cname = String(r?.connection_name ?? "Direct / Forwarded").trim();
    const rawDir = String(r?.direction ?? "Inbound").toLowerCase();
    const direction: "inbound" | "outbound" = rawDir.includes("out")
      ? "outbound"
      : "inbound";
    const cost = Math.abs(Number(r?.cost ?? 0)) || 0;
    const billedSec = Number(r?.billed_duration ?? 0) || 0;
    const totalCalls = Number(r?.total_calls ?? 0) || 0;
    const billableCalls = Number(r?.billable_calls ?? 0) || 0;

    voiceUsageCost = round4(voiceUsageCost + cost);
    voiceBilledSec += billedSec;
    voiceCallCount += totalCalls;

    rows.push({
      connectionId: cid && cid.toLowerCase() !== "all" ? cid : "unassigned",
      connectionName:
        cname && cname.toLowerCase() !== "all"
          ? cname
          : "Call Forwarding / Unassigned Trunk",
      direction,
      totalCalls,
      billableCalls,
      billedSec,
      cost: round4(cost),
    });
  }

  return {
    voiceUsageCost,
    voiceBilledSec,
    voiceCallCount,
    rows,
  };
}

export function computeProductCostAttribution(params: {
  numberBreakdowns: StoredNumberChargeItem[];
  liveNumbers: TelnyxNumberRow[];
  productByDigits: Map<string, string>;
  campaigns: Array<
    Pick<
      TelnyxCampaignRow,
      "campaignId" | "status" | "monthlyFee" | "assignedNumbers"
    >
  >;
  ledger10DlcTotal: number;
  smsByProfile: StoredProfileSmsUsageItem[];
  productByProfileId: Map<string, string>;
  voiceByConnection: StoredConnectionVoiceUsageItem[];
  productByConnectionId: Map<string, string>;
  productByConnectionName: Map<string, string>;
  voice30dCostByProduct?: Map<string, number>;
}): ProductCostAttributionRow[] {
  const bucketMap = new Map<string, ProductCostAttributionRow>();

  const ensure = (prodRaw: string | null | undefined): ProductCostAttributionRow => {
    const product = prodRaw?.trim() || "Unassigned";
    let row = bucketMap.get(product);
    if (!row) {
      row = {
        product,
        numberCount: 0,
        usedNumbers: 0,
        idleOrAvailableNumbers: 0,
        baseDidMrc: 0,
        smsMrc: 0,
        callForwardingMrc: 0,
        cnamMrc: 0,
        otherMrc: 0,
        addonsMrc: 0,
        campaign10DlcShare: 0,
        otcCost: 0,
        fixedTotal: 0,
        smsBaseCost: 0,
        smsCarrierFeeCost: 0,
        smsUsageCost: 0,
        smsParts: 0,
        voiceUsageCost: 0,
        voiceBilledSec: 0,
        meteredTotal: 0,
        totalSpend: 0,
        sharePct: 0,
      };
      bucketMap.set(product, row);
    }
    return row;
  };

  // 1. Live inventory counts per product
  for (const n of params.liveNumbers) {
    const row = ensure(n.product);
    row.numberCount += 1;
    if (n.usageStatus === "used") row.usedNumbers += 1;
    else row.idleOrAvailableNumbers += 1;
  }

  // 2. Per-number itemized MRCs & OTCs from Telnyx charges_breakdown (or fallback live numbers if month has 0 breakdown rows yet)
  if (params.numberBreakdowns.length > 0) {
    for (const nb of params.numberBreakdowns) {
      const prod = params.productByDigits.get(nb.phoneDigits) ?? "Unassigned";
      const row = ensure(prod);
      row.baseDidMrc = round4(row.baseDidMrc + nb.baseDidMrc);
      row.smsMrc = round4(row.smsMrc + nb.smsMrc);
      row.callForwardingMrc = round4(
        row.callForwardingMrc + nb.callForwardingMrc
      );
      row.cnamMrc = round4(row.cnamMrc + nb.cnamMrc);
      row.otherMrc = round4(row.otherMrc + nb.otherMrc);
      row.otcCost = round4(row.otcCost + nb.otcCost);
    }
  } else {
    for (const n of params.liveNumbers) {
      const row = ensure(n.product);
      const cb = n.costBreakdown;
      row.baseDidMrc = round4(row.baseDidMrc + cb.baseDidMrc);
      row.smsMrc = round4(row.smsMrc + cb.smsMrc);
      row.callForwardingMrc = round4(
        row.callForwardingMrc + cb.callForwardingMrc
      );
      row.cnamMrc = round4(row.cnamMrc + cb.cnamMrc);
      row.otherMrc = round4(row.otherMrc + cb.otherMrc);
      row.otcCost = round4(row.otcCost + cb.otcCost);
    }
  }

  // 3. Proportional 10DLC Campaign MRC Split across assigned numbers' products
  const activeCampaigns = params.campaigns.filter((c) =>
    ["ACTIVE", "MNO_PROVISIONED", "TCR_ACCEPTED", "APPROVED"].includes(
      String(c.status || "").toUpperCase()
    )
  );
  const targetCampaigns =
    activeCampaigns.length > 0 ? activeCampaigns : params.campaigns;

  const rawFeeSum = targetCampaigns.reduce(
    (s, c) => s + (Number(c.monthlyFee) > 0 ? Number(c.monthlyFee) : 10),
    0
  );
  const effective10DlcTotal =
    params.ledger10DlcTotal > 0 ? params.ledger10DlcTotal : rawFeeSum;

  if (effective10DlcTotal > 0) {
    if (targetCampaigns.length === 0) {
      const unassigned = ensure("Unassigned");
      unassigned.campaign10DlcShare = round4(
        unassigned.campaign10DlcShare + effective10DlcTotal
      );
    } else {
      for (const c of targetCampaigns) {
        const baseWeight = Number(c.monthlyFee) > 0 ? Number(c.monthlyFee) : 10;
        const campFee =
          rawFeeSum > 0
            ? (effective10DlcTotal * baseWeight) / rawFeeSum
            : effective10DlcTotal / targetCampaigns.length;

        const assignedDigits = (c.assignedNumbers ?? [])
          .map((p) => canonicalPhoneDigits(p))
          .filter(Boolean);

        if (assignedDigits.length === 0) {
          const unassigned = ensure("Unassigned");
          unassigned.campaign10DlcShare = round4(
            unassigned.campaign10DlcShare + campFee
          );
        } else {
          const perNumberShare = campFee / assignedDigits.length;
          for (const digits of assignedDigits) {
            const prod = params.productByDigits.get(digits) ?? "Unassigned";
            const row = ensure(prod);
            row.campaign10DlcShare = round4(
              row.campaign10DlcShare + perNumberShare
            );
          }
        }
      }
    }
  }

  // 4. SMS Usage attribution from synchronous MDR usage report (by Messaging Profile)
  for (const s of params.smsByProfile) {
    const prod = params.productByProfileId.get(s.profileId) ?? "Unassigned";
    const row = ensure(prod);
    row.smsBaseCost = round4(row.smsBaseCost + s.baseCost);
    row.smsCarrierFeeCost = round4(row.smsCarrierFeeCost + s.carrierFeeCost);
    row.smsUsageCost = round4(row.smsUsageCost + s.totalCost);
    row.smsParts += s.parts;
  }

  // 5. Voice Usage attribution from synchronous CDR usage report (by Connection, with fallback proportional distribution for Call Forwarding legs)
  let unmappedVoiceCost = 0;
  let unmappedVoiceSec = 0;
  for (const v of params.voiceByConnection) {
    const mappedById =
      v.connectionId && v.connectionId !== "unassigned"
        ? params.productByConnectionId.get(v.connectionId)
        : undefined;
    const mappedByName = v.connectionName
      ? params.productByConnectionName.get(v.connectionName.toLowerCase())
      : undefined;
    const prod = mappedById ?? mappedByName;

    if (prod) {
      const row = ensure(prod);
      row.voiceUsageCost = round4(row.voiceUsageCost + v.cost);
      row.voiceBilledSec += v.billedSec;
    } else {
      unmappedVoiceCost = round4(unmappedVoiceCost + v.cost);
      unmappedVoiceSec += v.billedSec;
    }
  }

  if (unmappedVoiceCost > 0 || unmappedVoiceSec > 0) {
    // Distribute call-forwarding / trunk-less voice cost proportionally by synced 30d call cost per product if available
    const voiceWeights = params.voice30dCostByProduct;
    let weightTotal = 0;
    if (voiceWeights) {
      for (const w of voiceWeights.values()) weightTotal += w;
    }
    if (voiceWeights && weightTotal > 0) {
      for (const [prod, w] of voiceWeights.entries()) {
        if (w <= 0) continue;
        const ratio = w / weightTotal;
        const row = ensure(prod);
        row.voiceUsageCost = round4(
          row.voiceUsageCost + unmappedVoiceCost * ratio
        );
        row.voiceBilledSec += Math.round(unmappedVoiceSec * ratio);
      }
    } else {
      const row = ensure("Unassigned");
      row.voiceUsageCost = round4(row.voiceUsageCost + unmappedVoiceCost);
      row.voiceBilledSec += unmappedVoiceSec;
    }
  }

  // 6. Finalize totals and percentages
  let grandTotal = 0;
  for (const row of bucketMap.values()) {
    row.addonsMrc = round4(
      row.smsMrc + row.callForwardingMrc + row.cnamMrc + row.otherMrc
    );
    row.fixedTotal = round4(
      row.baseDidMrc + row.addonsMrc + row.campaign10DlcShare + row.otcCost
    );
    row.meteredTotal = round4(row.smsUsageCost + row.voiceUsageCost);
    row.totalSpend = round4(row.fixedTotal + row.meteredTotal);
    grandTotal += row.totalSpend;
  }

  const list = [...bucketMap.values()].sort(
    (a, b) => b.totalSpend - a.totalSpend || b.numberCount - a.numberCount
  );

  for (const row of list) {
    row.sharePct =
      grandTotal > 0 ? round2((row.totalSpend / grandTotal) * 100) : 0;
  }

  return list;
}

export function buildEffectiveRateCard(params: {
  summaryLines: BillingSummaryCategoryLine[];
  smsBaseCost: number;
  smsCarrierFeeCost: number;
  smsUsageCost: number;
  smsParts: number;
  voiceUsageCost: number;
  voiceBilledSec: number;
  newOtc: number;
  monthsCount?: number;
}): RateCardEntry[] {
  const monthsCount = Math.max(1, params.monthsCount ?? 1);
  const byAlias = new Map(params.summaryLines.map((l) => [l.alias, l]));
  const local = byAlias.get("local");
  const vanity = byAlias.get("vanity");
  const dlc = byAlias.get("10dlc");
  const cnam = byAlias.get("cnam");
  const cf = byAlias.get("call_forwarding");
  const smsFeat = byAlias.get("sms");

  const avgSmsBase =
    params.smsParts > 0 ? params.smsBaseCost / params.smsParts : 0.004;
  const avgCarrierFee =
    params.smsParts > 0 ? params.smsCarrierFeeCost / params.smsParts : 0.0042;
  const avgSmsAllIn =
    params.smsParts > 0 ? params.smsUsageCost / params.smsParts : 0.0082;
  const voiceMinutes = params.voiceBilledSec / 60;
  const avgVoicePerMin =
    voiceMinutes > 0 ? params.voiceUsageCost / voiceMinutes : 0.007;

  const localUnitMo = round4(local?.unitRateEstimate ?? 1.0);
  const localPeriodSpend = round2(
    (local?.existingMrc ?? 0) + (local?.newMrc ?? 0)
  );
  const localAvgMo = round2(localPeriodSpend / monthsCount);
  const localQty = local?.totalQuantity ?? 0;

  const vanityUnitMo = round4(vanity?.unitRateEstimate ?? 2.0);
  const vanityPeriodSpend = round2(
    (vanity?.existingMrc ?? 0) + (vanity?.newMrc ?? 0)
  );
  const vanityAvgMo = round2(vanityPeriodSpend / monthsCount);
  const vanityQty = vanity?.totalQuantity ?? 0;

  const dlcUnitMo = round4(dlc?.unitRateEstimate ?? 10.0);
  const dlcPeriodSpend = round2(dlc?.totalAmount ?? 0);
  const dlcAvgMo = round2(dlcPeriodSpend / monthsCount);
  const dlcQty = dlc?.totalQuantity ?? 0;

  const cnamUnitMo = round4(cnam?.unitRateEstimate ?? 0.4);
  const cnamPeriodSpend = round2(cnam?.totalAmount ?? 0);
  const cnamAvgMo = round2(cnamPeriodSpend / monthsCount);
  const cnamQty = cnam?.totalQuantity ?? 0;

  const cfUnitMo = round4(cf?.unitRateEstimate ?? 0.2);
  const cfPeriodSpend = round2(cf?.totalAmount ?? 0);
  const cfAvgMo = round2(cfPeriodSpend / monthsCount);
  const cfQty = cf?.totalQuantity ?? 0;

  const smsFeatUnitMo = round4(smsFeat?.unitRateEstimate ?? 0.1);
  const smsFeatPeriodSpend = round2(smsFeat?.totalAmount ?? 0);
  const smsFeatAvgMo = round2(smsFeatPeriodSpend / monthsCount);
  const smsFeatQty = smsFeat?.totalQuantity ?? 0;

  const otcPeriodSpend = round2(params.newOtc);
  const otcAvgMo = round2(otcPeriodSpend / monthsCount);
  const otcQty = (local?.newQuantity ?? 0) + (vanity?.newQuantity ?? 0);

  const smsPeriodSpend = round2(params.smsUsageCost);
  const smsAvgMo = round2(smsPeriodSpend / monthsCount);

  const voicePeriodSpend = round2(params.voiceUsageCost);
  const voiceAvgMo = round2(voicePeriodSpend / monthsCount);

  return [
    {
      id: "local-did",
      title: "US Local Phone Number (DID)",
      plainTitle: "Standard Local Phone Numbers",
      plainDescription:
        "Monthly line rent for every active 10-digit US local phone number in your account.",
      category: "Fixed Monthly (MRC)",
      billingModel: "recurring",
      isOptionalAddon: false,
      rateDisplay: `$${localUnitMo.toFixed(2)} / number / mo`,
      rateYearlyDisplay: `$${(localUnitMo * 12).toFixed(2)} / number / yr`,
      unitRateMonthly: localUnitMo,
      unitRateYearly: round2(localUnitMo * 12),
      activeQuantity: localQty,
      unitLabel: "numbers",
      activeUnitsDisplay:
        monthsCount > 1
          ? `~${localQty} avg active numbers`
          : `${localQty} active numbers`,
      monthlySpend: localAvgMo,
      periodSpend: localPeriodSpend,
      annualizedSpend: round2(
        localQty > 0 ? localQty * localUnitMo * 12 : localAvgMo * 12
      ),
      notes:
        "Standard 10-digit local numbers; newly purchased numbers prorate in month 1.",
    },
    {
      id: "vanity-did",
      title: "Vanity Phone Number (DID)",
      plainTitle: "Custom / Vanity Phone Numbers",
      plainDescription:
        "Higher monthly rent for memorable or custom-pattern phone numbers.",
      category: "Fixed Monthly (MRC)",
      billingModel: "recurring",
      isOptionalAddon: false,
      rateDisplay: `$${vanityUnitMo.toFixed(2)} / number / mo`,
      rateYearlyDisplay: `$${(vanityUnitMo * 12).toFixed(2)} / number / yr`,
      unitRateMonthly: vanityUnitMo,
      unitRateYearly: round2(vanityUnitMo * 12),
      activeQuantity: vanityQty,
      unitLabel: "vanity numbers",
      activeUnitsDisplay:
        monthsCount > 1
          ? `~${vanityQty} avg vanity numbers`
          : `${vanityQty} vanity numbers`,
      monthlySpend: vanityAvgMo,
      periodSpend: vanityPeriodSpend,
      annualizedSpend: round2(
        vanityQty > 0 ? vanityQty * vanityUnitMo * 12 : vanityAvgMo * 12
      ),
      notes: "Custom pattern / memorable DID phone numbers.",
    },
    {
      id: "10dlc-campaign",
      title: "10DLC Carrier Campaign Registration",
      plainTitle: "US Carrier SMS Compliance (10DLC)",
      plainDescription:
        "Required US mobile carrier registration fee to send business SMS. Each campaign covers up to 49 numbers.",
      category: "Compliance (MRC)",
      billingModel: "recurring",
      isOptionalAddon: false,
      rateDisplay: `$${dlcUnitMo.toFixed(2)} / campaign / mo`,
      rateYearlyDisplay: `$${(dlcUnitMo * 12).toFixed(2)} / campaign / yr`,
      unitRateMonthly: dlcUnitMo,
      unitRateYearly: round2(dlcUnitMo * 12),
      activeQuantity: dlcQty,
      unitLabel: "campaigns",
      activeUnitsDisplay: `${dlcQty} active campaigns (up to 49 numbers each)`,
      monthlySpend: dlcAvgMo,
      periodSpend: dlcPeriodSpend,
      annualizedSpend: round2(
        dlcQty > 0 ? dlcQty * dlcUnitMo * 12 : dlcAvgMo * 12
      ),
      notes:
        "TCR + US carrier monthly compliance fee for Standard/Marketing/Customer Care campaigns.",
    },
    {
      id: "cnam-listing",
      title: "CNAM Outbound Caller ID Listing",
      plainTitle: "Caller ID Name Display (CNAM)",
      plainDescription:
        "Optional add-on that shows your business name on outbound voice calls. Not needed for SMS-only numbers.",
      category: "Add-on Feature (MRC)",
      billingModel: "recurring",
      isOptionalAddon: true,
      rateDisplay: `$${cnamUnitMo.toFixed(2)} / number / mo`,
      rateYearlyDisplay: `$${(cnamUnitMo * 12).toFixed(2)} / number / yr`,
      unitRateMonthly: cnamUnitMo,
      unitRateYearly: round2(cnamUnitMo * 12),
      activeQuantity: cnamQty,
      unitLabel: "CNAM numbers",
      activeUnitsDisplay: `${cnamQty} CNAM-enabled numbers`,
      monthlySpend: cnamAvgMo,
      periodSpend: cnamPeriodSpend,
      annualizedSpend: round2(
        cnamQty > 0 ? cnamQty * cnamUnitMo * 12 : cnamAvgMo * 12
      ),
      notes:
        "Displays business caller ID name on outbound voice calls; unnecessary on SMS-only numbers.",
    },
    {
      id: "call-forwarding",
      title: "Voice Call Forwarding Feature",
      plainTitle: "Incoming Call Forwarding Add-on",
      plainDescription:
        "Optional monthly fee on numbers configured to forward incoming calls to another phone.",
      category: "Add-on Feature (MRC)",
      billingModel: "recurring",
      isOptionalAddon: true,
      rateDisplay: `$${cfUnitMo.toFixed(2)} / number / mo`,
      rateYearlyDisplay: `$${(cfUnitMo * 12).toFixed(2)} / number / yr`,
      unitRateMonthly: cfUnitMo,
      unitRateYearly: round2(cfUnitMo * 12),
      activeQuantity: cfQty,
      unitLabel: "forwarding numbers",
      activeUnitsDisplay: `${cfQty} forwarding numbers`,
      monthlySpend: cfAvgMo,
      periodSpend: cfPeriodSpend,
      annualizedSpend: round2(cfQty > 0 ? cfQty * cfUnitMo * 12 : cfAvgMo * 12),
      notes:
        "Monthly feature fee per number with Call Forwarding enabled (plus per-minute forwarded leg usage).",
    },
    {
      id: "sms-capability",
      title: "SMS Messaging Capability on DID",
      plainTitle: "SMS Texting Feature on Number",
      plainDescription:
        "Small monthly feature charge enabling a phone number to send and receive SMS messages.",
      category: "Add-on Feature (MRC)",
      billingModel: "recurring",
      isOptionalAddon: false,
      rateDisplay: `$${smsFeatUnitMo.toFixed(2)} / number / mo`,
      rateYearlyDisplay: `$${(smsFeatUnitMo * 12).toFixed(2)} / number / yr`,
      unitRateMonthly: smsFeatUnitMo,
      unitRateYearly: round2(smsFeatUnitMo * 12),
      activeQuantity: smsFeatQty,
      unitLabel: "SMS numbers",
      activeUnitsDisplay: `${smsFeatQty} SMS-enabled numbers`,
      monthlySpend: smsFeatAvgMo,
      periodSpend: smsFeatPeriodSpend,
      annualizedSpend: round2(
        smsFeatQty > 0 ? smsFeatQty * smsFeatUnitMo * 12 : smsFeatAvgMo * 12
      ),
      notes:
        "Telnyx monthly messaging enablement fee on SMS-capable long-code numbers.",
    },
    {
      id: "number-otc",
      title: "New Number Setup Fee (OTC)",
      plainTitle: "New Number Purchase Setup Fee",
      plainDescription:
        "Charged once only when you buy a brand-new phone number (never charged again on renewals).",
      category: "One-Time (OTC)",
      billingModel: "one_time",
      isOptionalAddon: false,
      rateDisplay: "~$0.79 – $1.00 / new order",
      rateYearlyDisplay: "~$0.79 – $1.00 / new order (one-time)",
      unitRateMonthly: 0.89,
      unitRateYearly: 0.89,
      activeQuantity: otcQty,
      unitLabel: "new orders",
      activeUnitsDisplay:
        monthsCount > 1
          ? `${otcQty} newly ordered in period`
          : `${otcQty} newly ordered this cycle`,
      monthlySpend: otcAvgMo,
      periodSpend: otcPeriodSpend,
      annualizedSpend: round2(otcAvgMo * 12),
      notes: "One-time provisioning fee charged only when buying new numbers.",
    },
    {
      id: "sms-usage",
      title: "SMS / MMS Pay-As-You-Go Segments",
      plainTitle: "SMS Text Traffic (Base + Carrier Fees)",
      plainDescription:
        "Pay only per text segment sent or received: Telnyx platform fee plus T-Mobile / AT&T / Verizon carrier fee.",
      category: "Pay-As-You-Go Usage",
      billingModel: "usage",
      isOptionalAddon: false,
      rateDisplay: `~$${avgSmsAllIn.toFixed(4)} / seg ($${avgSmsBase.toFixed(4)} base + $${avgCarrierFee.toFixed(4)} carrier)`,
      rateYearlyDisplay: `~$${(avgSmsAllIn * 1000).toFixed(2)} per 1,000 segments`,
      unitRateMonthly: round4(avgSmsAllIn),
      unitRateYearly: round4(avgSmsAllIn),
      activeQuantity: params.smsParts,
      unitLabel: "segments",
      activeUnitsDisplay: `${params.smsParts.toLocaleString("en-US")} segments`,
      monthlySpend: smsAvgMo,
      periodSpend: smsPeriodSpend,
      annualizedSpend: round2(smsAvgMo * 12),
      notes:
        "Combines Telnyx platform rate (~$0.004/part) + US carrier passthrough surcharges (T-Mobile, AT&T, Verizon).",
    },
    {
      id: "voice-usage",
      title: "Voice & Call Forwarding Minutes",
      plainTitle: "Voice Call & Forwarding Minutes",
      plainDescription:
        "Pay per billed minute for inbound, outbound, or forwarded phone calls.",
      category: "Pay-As-You-Go Usage",
      billingModel: "usage",
      isOptionalAddon: false,
      rateDisplay: `~$${avgVoicePerMin.toFixed(4)} / billed min`,
      rateYearlyDisplay: `~$${(avgVoicePerMin * 1000).toFixed(2)} per 1,000 mins`,
      unitRateMonthly: round4(avgVoicePerMin),
      unitRateYearly: round4(avgVoicePerMin),
      activeQuantity: round2(voiceMinutes),
      unitLabel: "mins",
      activeUnitsDisplay: `${voiceMinutes.toFixed(1)} billed mins`,
      monthlySpend: voiceAvgMo,
      periodSpend: voicePeriodSpend,
      annualizedSpend: round2(voiceAvgMo * 12),
      notes:
        "Inbound & outbound SIP trunking / Call Control / Call Forwarding leg minutes.",
    },
  ];
}

export function computeCostOptimizations(params: {
  liveNumbers: TelnyxNumberRow[];
  autoRecharge: TelnyxAutoRechargePrefs | null;
  paymentsCount: number;
  paymentsAmount: number;
  monthLabel: string;
}): CostOptimizationSummary {
  const unusedCnamItems: CostOptimizationCandidate[] = [];
  const unusedCfItems: CostOptimizationCandidate[] = [];
  const idleUnlockedItems: CostOptimizationCandidate[] = [];

  const nowMs = Date.now();
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

  for (const n of params.liveNumbers) {
    const cb = n.costBreakdown;
    const isZeroTraffic30d =
      n.outboundCount30d === 0 &&
      n.inboundCount30d === 0 &&
      n.callCount30d === 0;
    const purchasedMs = n.purchasedAt ? new Date(n.purchasedAt).getTime() : 0;
    const isRecentlyPurchased =
      Number.isFinite(purchasedMs) &&
      purchasedMs > 0 &&
      purchasedMs <= nowMs + 86_400_000 &&
      Math.max(0, nowMs - purchasedMs) <= thirtyDaysMs;

    // 1. Idle 30d+ (or unassigned 30d+ spare) AND unlocked AND not bought <30d ago => candidate for safe release
    if (
      !n.doNotRelease &&
      !isRecentlyPurchased &&
      isZeroTraffic30d &&
      (n.usageStatus === "idle_30d" || n.usageStatus === "available")
    ) {
      const mrc = cb.totalMrc > 0 ? cb.totalMrc : n.monthlyCost ?? 1.0;
      idleUnlockedItems.push({
        phoneNumber: n.phoneNumber,
        phoneDigits: n.phoneDigits,
        product: n.product,
        usageStatus: n.usageStatus,
        doNotRelease: n.doNotRelease,
        lastUsedAt: n.lastUsedAt,
        outbound30d: n.outboundCount30d,
        inbound30d: n.inboundCount30d,
        calls30d: n.callCount30d,
        monthlySavings: round2(mrc),
        currentTotalMrc: round2(mrc),
        detail: `0 SMS & 0 calls in 30+ days (${n.product}) — releasing saves full $${mrc.toFixed(2)}/mo MRC`,
      });
    }

    // 2. Unused CNAM ($0.40/mo) on numbers with 0 voice calls in 30d
    if ((n.cnamListingEnabled || cb.cnamMrc > 0) && n.callCount30d === 0) {
      const save = cb.cnamMrc > 0 ? cb.cnamMrc : 0.4;
      unusedCnamItems.push({
        phoneNumber: n.phoneNumber,
        phoneDigits: n.phoneDigits,
        product: n.product,
        usageStatus: n.usageStatus,
        doNotRelease: n.doNotRelease,
        lastUsedAt: n.lastUsedAt,
        outbound30d: n.outboundCount30d,
        inbound30d: n.inboundCount30d,
        calls30d: n.callCount30d,
        monthlySavings: round2(save),
        currentTotalMrc: round2(cb.totalMrc),
        detail: `CNAM Caller ID enabled${n.cnamListingDetails ? ` ("${n.cnamListingDetails}")` : ""} with 0 voice calls in 30d`,
      });
    }

    // 3. Unused Call Forwarding ($0.20/mo) on idle/available numbers with 0 calls in 30d
    if (
      (n.voiceForwardingEnabled || cb.callForwardingMrc > 0) &&
      n.callCount30d === 0 &&
      n.usageStatus !== "used"
    ) {
      const save = cb.callForwardingMrc > 0 ? cb.callForwardingMrc : 0.2;
      unusedCfItems.push({
        phoneNumber: n.phoneNumber,
        phoneDigits: n.phoneDigits,
        product: n.product,
        usageStatus: n.usageStatus,
        doNotRelease: n.doNotRelease,
        lastUsedAt: n.lastUsedAt,
        outbound30d: n.outboundCount30d,
        inbound30d: n.inboundCount30d,
        calls30d: n.callCount30d,
        monthlySavings: round2(save),
        currentTotalMrc: round2(cb.totalMrc),
        detail: `Call Forwarding enabled${n.voiceForwardsTo ? ` -> ${n.voiceForwardsTo}` : ""} on ${n.usageStatus} number with 0 calls`,
      });
    }
  }

  idleUnlockedItems.sort((a, b) => b.monthlySavings - a.monthlySavings);
  unusedCnamItems.sort((a, b) => b.monthlySavings - a.monthlySavings);
  unusedCfItems.sort((a, b) => b.monthlySavings - a.monthlySavings);

  const cnamMonthly = round2(
    unusedCnamItems.reduce((s, x) => s + x.monthlySavings, 0)
  );
  const cfMonthly = round2(
    unusedCfItems.reduce((s, x) => s + x.monthlySavings, 0)
  );
  const idleMonthly = round2(
    idleUnlockedItems.reduce((s, x) => s + x.monthlySavings, 0)
  );

  // Deduplicate savings per phoneDigits so releasing an idle number doesn't double-count its CNAM/CF add-ons
  const idleDigits = new Set(idleUnlockedItems.map((x) => x.phoneDigits));
  let dedupedTotal = idleMonthly;
  for (const item of unusedCnamItems) {
    if (!idleDigits.has(item.phoneDigits)) dedupedTotal += item.monthlySavings;
  }
  for (const item of unusedCfItems) {
    if (!idleDigits.has(item.phoneDigits)) dedupedTotal += item.monthlySavings;
  }
  const totalPotentialMonthlySavings = round2(dedupedTotal);

  const advisories: CostOptimizationSummary["advisories"] = [];
  if (params.autoRecharge && !params.autoRecharge.enabled) {
    advisories.push({
      id: "auto-recharge-disabled",
      severity: "warn",
      title: "Auto-Recharge is currently DISABLED on Telnyx",
      description:
        "If the prepaid wallet reaches $0.00, outbound SMS & voice calls will fail immediately. Enable Auto-Recharge in Telnyx Mission Control.",
    });
  } else if (
    params.autoRecharge?.enabled &&
    params.autoRecharge.rechargeAmount <= 25 &&
    params.paymentsCount >= 6
  ) {
    advisories.push({
      id: "frequent-small-recharges",
      severity: "info",
      title: `${params.paymentsCount} separate $${params.autoRecharge.rechargeAmount.toFixed(0)} Auto-Recharges (${params.monthLabel})`,
      description: `Telnyx charged your payment method ${params.paymentsCount} times ($${params.paymentsAmount.toFixed(2)} total) because Auto-Recharge tops up $${params.autoRecharge.rechargeAmount.toFixed(2)} whenever balance drops below $${params.autoRecharge.thresholdAmount.toFixed(2)}. Raising the recharge chunk to $100 in Telnyx Mission Control reduces statement noise by ~5x.`,
    });
  }

  return {
    totalPotentialMonthlySavings,
    totalPotentialAnnualSavings: round2(totalPotentialMonthlySavings * 12),
    unusedCnam: {
      count: unusedCnamItems.length,
      monthlySavings: cnamMonthly,
      items: unusedCnamItems,
    },
    unusedCallForwarding: {
      count: unusedCfItems.length,
      monthlySavings: cfMonthly,
      items: unusedCfItems,
    },
    idleUnlockedNumbers: {
      count: idleUnlockedItems.length,
      monthlySavings: idleMonthly,
      items: idleUnlockedItems,
    },
    advisories,
  };
}

export type BillingMonthDocLike = Pick<
  ITelnyxBillingMonth,
  | "monthKey"
  | "startDate"
  | "endDate"
  | "isCurrentMonth"
  | "currency"
  | "totals"
  | "summaryLines"
  | "numberBreakdowns"
  | "smsByProfile"
  | "voiceByConnection"
>;

export function normalizePeriodMode(raw?: string | null): BillingPeriodMode {
  const val = String(raw ?? "").trim().toLowerCase();
  if (
    val === "monthly" ||
    val === "quarterly" ||
    val === "semiannual" ||
    val === "yearly" ||
    val === "custom"
  ) {
    return val;
  }
  return "monthly";
}

export function formatRangeLabel(
  monthKeysDesc: string[],
  currentMonthKey: string,
  prefix?: string
): string {
  if (monthKeysDesc.length === 0) {
    return formatMonthLabel(currentMonthKey, true);
  }
  const sortedAsc = [...monthKeysDesc].sort((a, b) => a.localeCompare(b));
  if (sortedAsc.length === 1) {
    const mk = sortedAsc[0];
    return formatMonthLabel(mk, mk === currentMonthKey);
  }
  const first = formatMonthLabel(sortedAsc[0], false);
  const lastKey = sortedAsc[sortedAsc.length - 1];
  const last = formatMonthLabel(lastKey, lastKey === currentMonthKey);
  const span = `${first} – ${last}`;
  return prefix ? `${prefix} (${span})` : `${span} (${sortedAsc.length} mo)`;
}

export function buildAvailableYearsList(
  monthDocs: BillingMonthDocLike[],
  currentMonthKey: string
): BillingAvailableYear[] {
  const sortedDesc = [...monthDocs].sort((a, b) =>
    b.monthKey.localeCompare(a.monthKey)
  );
  const out: BillingAvailableYear[] = [];

  const rolling12 = sortedDesc.slice(0, 12);
  if (rolling12.length > 0) {
    out.push({
      year: "last_12m",
      label: `Last 12 Months (${rolling12.length} mo)`,
      monthsCount: rolling12.length,
      totalConsumptionCost: round2(
        rolling12.reduce(
          (s, m) => s + (m.totals?.totalConsumptionCost ?? 0),
          0
        )
      ),
      paymentsAmount: round2(
        rolling12.reduce((s, m) => s + (m.totals?.paymentsAmount ?? 0), 0)
      ),
      isRolling12m: true,
    });
  }

  const byYear = new Map<string, BillingMonthDocLike[]>();
  for (const m of sortedDesc) {
    const y = m.monthKey.slice(0, 4);
    if (!/^\d{4}$/.test(y)) continue;
    const arr = byYear.get(y) ?? [];
    arr.push(m);
    byYear.set(y, arr);
  }

  const curYear = currentMonthKey.slice(0, 4);
  const yearsDesc = [...byYear.keys()].sort((a, b) => b.localeCompare(a));
  for (const y of yearsDesc) {
    const docs = byYear.get(y) ?? [];
    const isYtd = y === curYear;
    out.push({
      year: y,
      label: isYtd
        ? `Year ${y} (YTD — ${docs.length} mo)`
        : `Year ${y} (${docs.length} mo)`,
      monthsCount: docs.length,
      totalConsumptionCost: round2(
        docs.reduce((s, m) => s + (m.totals?.totalConsumptionCost ?? 0), 0)
      ),
      paymentsAmount: round2(
        docs.reduce((s, m) => s + (m.totals?.paymentsAmount ?? 0), 0)
      ),
      isYtd,
    });
  }

  return out;
}

export function resolvePeriodMonthKeys(input: {
  availableMonthKeysDesc: string[];
  currentMonthKey: string;
  periodMode?: BillingPeriodMode;
  month?: string;
  year?: string;
  fromMonth?: string;
  toMonth?: string;
}): {
  periodMode: BillingPeriodMode;
  anchorMonth: string;
  selectedYear: string;
  fromMonth: string;
  toMonth: string;
  selectedMonthKeys: string[];
  previousMonthKeys: string[];
  label: string;
  previousLabel: string;
} {
  const mode = input.periodMode ?? "monthly";
  const allDesc =
    input.availableMonthKeysDesc.length > 0
      ? [...input.availableMonthKeysDesc].sort((a, b) => b.localeCompare(a))
      : [input.currentMonthKey];
  const latestKey = allDesc[0] ?? input.currentMonthKey;
  const earliestKey = allDesc[allDesc.length - 1] ?? latestKey;

  const requestedMonth = input.month?.trim();
  const anchorMonth =
    requestedMonth && allDesc.includes(requestedMonth)
      ? requestedMonth
      : latestKey;
  const anchorIdx = Math.max(0, allDesc.indexOf(anchorMonth));

  let selectedMonthKeys: string[] = [anchorMonth];
  let previousMonthKeys: string[] = [];
  let selectedYear = input.year?.trim() || "last_12m";
  let label = formatMonthLabel(
    anchorMonth,
    anchorMonth === input.currentMonthKey
  );
  let previousLabel = "";

  if (mode === "monthly") {
    selectedMonthKeys = [anchorMonth];
    if (anchorIdx + 1 < allDesc.length) {
      previousMonthKeys = [allDesc[anchorIdx + 1]];
      previousLabel = formatMonthLabel(previousMonthKeys[0], false);
    }
    label = formatMonthLabel(
      anchorMonth,
      anchorMonth === input.currentMonthKey
    );
  } else if (mode === "quarterly") {
    selectedMonthKeys = allDesc.slice(anchorIdx, anchorIdx + 3);
    previousMonthKeys = allDesc.slice(anchorIdx + 3, anchorIdx + 6);
    label = formatRangeLabel(
      selectedMonthKeys,
      input.currentMonthKey,
      "3M Quarter"
    );
    previousLabel =
      previousMonthKeys.length > 0
        ? formatRangeLabel(previousMonthKeys, input.currentMonthKey, "Prior 3M")
        : "";
  } else if (mode === "semiannual") {
    selectedMonthKeys = allDesc.slice(anchorIdx, anchorIdx + 6);
    previousMonthKeys = allDesc.slice(anchorIdx + 6, anchorIdx + 12);
    label = formatRangeLabel(
      selectedMonthKeys,
      input.currentMonthKey,
      "6 Months"
    );
    previousLabel =
      previousMonthKeys.length > 0
        ? formatRangeLabel(previousMonthKeys, input.currentMonthKey, "Prior 6M")
        : "";
  } else if (mode === "yearly") {
    if (selectedYear !== "last_12m" && /^\d{4}$/.test(selectedYear)) {
      const yearKeys = allDesc.filter((mk) =>
        mk.startsWith(`${selectedYear}-`)
      );
      if (yearKeys.length > 0) {
        selectedMonthKeys = yearKeys;
        const prevYearNum = Number(selectedYear) - 1;
        const activeMonthSuffixes = new Set(
          yearKeys.map((mk) => mk.slice(5, 7))
        );
        const prevYearMatching = allDesc.filter(
          (mk) =>
            mk.startsWith(`${prevYearNum}-`) &&
            activeMonthSuffixes.has(mk.slice(5, 7))
        );
        const prevYearAny = allDesc.filter((mk) =>
          mk.startsWith(`${prevYearNum}-`)
        );
        previousMonthKeys =
          prevYearMatching.length > 0 ? prevYearMatching : prevYearAny;
        const isYtd = selectedYear === input.currentMonthKey.slice(0, 4);
        label = isYtd
          ? `Year ${selectedYear} YTD (${formatRangeLabel(selectedMonthKeys, input.currentMonthKey)})`
          : `Year ${selectedYear} (${formatRangeLabel(selectedMonthKeys, input.currentMonthKey)})`;
        previousLabel =
          previousMonthKeys.length > 0
            ? `Year ${prevYearNum} (${previousMonthKeys.length} mo)`
            : "";
      } else {
        selectedYear = "last_12m";
      }
    }

    if (selectedYear === "last_12m") {
      selectedMonthKeys = allDesc.slice(0, 12);
      previousMonthKeys = allDesc.slice(12, 24);
      label = formatRangeLabel(
        selectedMonthKeys,
        input.currentMonthKey,
        "Last 12 Months"
      );
      previousLabel =
        previousMonthKeys.length > 0
          ? formatRangeLabel(
              previousMonthKeys,
              input.currentMonthKey,
              "Prior 12M"
            )
          : "";
    }
  } else if (mode === "custom") {
    const rawFrom = input.fromMonth?.trim() || earliestKey;
    const rawTo = input.toMonth?.trim() || latestKey;
    const [minKey, maxKey] =
      rawFrom <= rawTo ? [rawFrom, rawTo] : [rawTo, rawFrom];
    const customMatches = allDesc.filter(
      (mk) => mk >= minKey && mk <= maxKey
    );
    selectedMonthKeys =
      customMatches.length > 0 ? customMatches : [anchorMonth];

    const oldestSelected =
      selectedMonthKeys[selectedMonthKeys.length - 1] ?? anchorMonth;
    const oldestIdx = allDesc.indexOf(oldestSelected);
    if (oldestIdx >= 0 && oldestIdx + 1 < allDesc.length) {
      previousMonthKeys = allDesc.slice(
        oldestIdx + 1,
        oldestIdx + 1 + selectedMonthKeys.length
      );
    }
    label = formatRangeLabel(selectedMonthKeys, input.currentMonthKey);
    previousLabel =
      previousMonthKeys.length > 0
        ? formatRangeLabel(
            previousMonthKeys,
            input.currentMonthKey,
            "Prior Period"
          )
        : "";
  }

  const sortedSelAsc = [...selectedMonthKeys].sort((a, b) =>
    a.localeCompare(b)
  );
  const resolvedFrom = sortedSelAsc[0] ?? anchorMonth;
  const resolvedTo = sortedSelAsc[sortedSelAsc.length - 1] ?? anchorMonth;

  return {
    periodMode: mode,
    anchorMonth: resolvedTo,
    selectedYear,
    fromMonth: resolvedFrom,
    toMonth: resolvedTo,
    selectedMonthKeys,
    previousMonthKeys,
    label,
    previousLabel,
  };
}

export function aggregateBillingMonthsData(
  docsInput: BillingMonthDocLike[],
  currentMonthKey?: string
): {
  monthsCount: number;
  includedMonths: string[];
  startDate: string;
  endDate: string;
  isCurrentMonth: boolean;
  currency: string;
  totals: ITelnyxBillingMonth["totals"];
  summaryLines: BillingSummaryCategoryLine[];
  numberBreakdowns: AggregatedNumberChargeItem[];
  smsByProfile: StoredProfileSmsUsageItem[];
  voiceByConnection: StoredConnectionVoiceUsageItem[];
} {
  const docs = [...docsInput].sort((a, b) =>
    b.monthKey.localeCompare(a.monthKey)
  );

  const emptyTotals: ITelnyxBillingMonth["totals"] = {
    paymentsAmount: 0,
    paymentsCount: 0,
    existingMrc: 0,
    newMrc: 0,
    newOtc: 0,
    surcharges: 0,
    credits: 0,
    promoCodes: 0,
    adjustments: 0,
    didMrcTotal: 0,
    addonsMrcTotal: 0,
    cnamMrcTotal: 0,
    callForwardingMrcTotal: 0,
    smsFeatureMrcTotal: 0,
    campaign10DlcMrcTotal: 0,
    campaign10DlcQuantity: 0,
    totalFixedCost: 0,
    smsBaseCost: 0,
    smsCarrierFeeCost: 0,
    smsUsageCost: 0,
    smsParts: 0,
    smsOutboundCount: 0,
    smsInboundCount: 0,
    voiceUsageCost: 0,
    voiceBilledSec: 0,
    voiceCallCount: 0,
    totalMeteredCost: 0,
    totalConsumptionCost: 0,
  };

  if (docs.length === 0) {
    const fallbackKey = currentMonthKey || "2026-01";
    return {
      monthsCount: 1,
      includedMonths: [fallbackKey],
      startDate: `${fallbackKey}-01`,
      endDate: `${fallbackKey}-28`,
      isCurrentMonth: true,
      currency: "USD",
      totals: emptyTotals,
      summaryLines: [],
      numberBreakdowns: [],
      smsByProfile: [],
      voiceByConnection: [],
    };
  }

  const latest = docs[0];
  const earliest = docs[docs.length - 1];
  const totals = { ...emptyTotals };
  let dlcQtySum = 0;
  let dlcQtyMonths = 0;

  // Line aggregation accumulators
  const lineMap = new Map<
    string,
    {
      name: string;
      category: BillingSummaryCategoryLine["category"];
      unitLabel: string;
      sumExistingQty: number;
      sumExistingMrc: number;
      sumNewQty: number;
      sumNewMrc: number;
      sumNewOtc: number;
      sumTotalQty: number;
      sumTotalAmount: number;
      activeMonths: number;
      fallbackUnitRate: number | null;
    }
  >();

  const numberMap = new Map<string, AggregatedNumberChargeItem>();
  const smsMap = new Map<string, StoredProfileSmsUsageItem>();
  const voiceMap = new Map<string, StoredConnectionVoiceUsageItem>();

  for (const doc of docs) {
    const t = doc.totals;
    if (t) {
      totals.paymentsAmount = round4(
        totals.paymentsAmount + (t.paymentsAmount ?? 0)
      );
      totals.paymentsCount += t.paymentsCount ?? 0;
      totals.existingMrc = round4(totals.existingMrc + (t.existingMrc ?? 0));
      totals.newMrc = round4(totals.newMrc + (t.newMrc ?? 0));
      totals.newOtc = round4(totals.newOtc + (t.newOtc ?? 0));
      totals.surcharges = round4(totals.surcharges + (t.surcharges ?? 0));
      totals.credits = round4(totals.credits + (t.credits ?? 0));
      totals.promoCodes = round4(totals.promoCodes + (t.promoCodes ?? 0));
      totals.adjustments = round4(totals.adjustments + (t.adjustments ?? 0));
      totals.didMrcTotal = round4(totals.didMrcTotal + (t.didMrcTotal ?? 0));
      totals.addonsMrcTotal = round4(
        totals.addonsMrcTotal + (t.addonsMrcTotal ?? 0)
      );
      totals.cnamMrcTotal = round4(totals.cnamMrcTotal + (t.cnamMrcTotal ?? 0));
      totals.callForwardingMrcTotal = round4(
        totals.callForwardingMrcTotal + (t.callForwardingMrcTotal ?? 0)
      );
      totals.smsFeatureMrcTotal = round4(
        totals.smsFeatureMrcTotal + (t.smsFeatureMrcTotal ?? 0)
      );
      totals.campaign10DlcMrcTotal = round4(
        totals.campaign10DlcMrcTotal + (t.campaign10DlcMrcTotal ?? 0)
      );
      if ((t.campaign10DlcQuantity ?? 0) > 0) {
        dlcQtySum += t.campaign10DlcQuantity;
        dlcQtyMonths += 1;
      }
      totals.totalFixedCost = round4(
        totals.totalFixedCost + (t.totalFixedCost ?? 0)
      );
      totals.smsBaseCost = round4(totals.smsBaseCost + (t.smsBaseCost ?? 0));
      totals.smsCarrierFeeCost = round4(
        totals.smsCarrierFeeCost + (t.smsCarrierFeeCost ?? 0)
      );
      totals.smsUsageCost = round4(totals.smsUsageCost + (t.smsUsageCost ?? 0));
      totals.smsParts += t.smsParts ?? 0;
      totals.smsOutboundCount += t.smsOutboundCount ?? 0;
      totals.smsInboundCount += t.smsInboundCount ?? 0;
      totals.voiceUsageCost = round4(
        totals.voiceUsageCost + (t.voiceUsageCost ?? 0)
      );
      totals.voiceBilledSec += t.voiceBilledSec ?? 0;
      totals.voiceCallCount += t.voiceCallCount ?? 0;
      totals.totalMeteredCost = round4(
        totals.totalMeteredCost + (t.totalMeteredCost ?? 0)
      );
      totals.totalConsumptionCost = round4(
        totals.totalConsumptionCost + (t.totalConsumptionCost ?? 0)
      );
    }

    for (const l of doc.summaryLines ?? []) {
      let entry = lineMap.get(l.alias);
      if (!entry) {
        entry = {
          name: l.name,
          category: l.category,
          unitLabel: l.unitLabel,
          sumExistingQty: 0,
          sumExistingMrc: 0,
          sumNewQty: 0,
          sumNewMrc: 0,
          sumNewOtc: 0,
          sumTotalQty: 0,
          sumTotalAmount: 0,
          activeMonths: 0,
          fallbackUnitRate: l.unitRateEstimate,
        };
        lineMap.set(l.alias, entry);
      }
      entry.sumExistingQty += l.existingQuantity ?? 0;
      entry.sumExistingMrc = round4(
        entry.sumExistingMrc + (l.existingMrc ?? 0)
      );
      entry.sumNewQty += l.newQuantity ?? 0;
      entry.sumNewMrc = round4(entry.sumNewMrc + (l.newMrc ?? 0));
      entry.sumNewOtc = round4(entry.sumNewOtc + (l.newOtc ?? 0));
      entry.sumTotalQty += l.totalQuantity ?? 0;
      entry.sumTotalAmount = round4(
        entry.sumTotalAmount + (l.totalAmount ?? 0)
      );
      if ((l.totalQuantity ?? 0) > 0 || (l.totalAmount ?? 0) > 0) {
        entry.activeMonths += 1;
      }
      if (entry.fallbackUnitRate === null && l.unitRateEstimate !== null) {
        entry.fallbackUnitRate = l.unitRateEstimate;
      }
    }

    for (const nb of doc.numberBreakdowns ?? []) {
      const existing = numberMap.get(nb.phoneDigits);
      const billedInThisMonth =
        (nb.totalMrc ?? 0) > 0 || (nb.otcCost ?? 0) > 0 ? 1 : 0;
      if (!existing) {
        numberMap.set(nb.phoneDigits, {
          ...nb,
          monthsBilled: Math.max(1, billedInThisMonth),
          avgMonthlyMrc: round4(nb.totalMrc),
        });
      } else {
        existing.baseDidMrc = round4(existing.baseDidMrc + nb.baseDidMrc);
        existing.smsMrc = round4(existing.smsMrc + nb.smsMrc);
        existing.callForwardingMrc = round4(
          existing.callForwardingMrc + nb.callForwardingMrc
        );
        existing.cnamMrc = round4(existing.cnamMrc + nb.cnamMrc);
        existing.otherMrc = round4(existing.otherMrc + nb.otherMrc);
        existing.otcCost = round4(existing.otcCost + nb.otcCost);
        existing.totalMrc = round4(existing.totalMrc + nb.totalMrc);
        existing.monthsBilled += billedInThisMonth;
        existing.avgMonthlyMrc = round4(
          existing.totalMrc / Math.max(1, existing.monthsBilled)
        );
      }
    }

    for (const s of doc.smsByProfile ?? []) {
      const key = `${s.profileId}::${s.direction}::${s.messageType}`;
      const existing = smsMap.get(key);
      if (!existing) {
        smsMap.set(key, { ...s });
      } else {
        existing.sent += s.sent;
        existing.delivered += s.delivered;
        existing.received += s.received;
        existing.parts += s.parts;
        existing.baseCost = round4(existing.baseCost + s.baseCost);
        existing.carrierFeeCost = round4(
          existing.carrierFeeCost + s.carrierFeeCost
        );
        existing.totalCost = round4(existing.totalCost + s.totalCost);
      }
    }

    for (const v of doc.voiceByConnection ?? []) {
      const key = `${v.connectionId}::${v.connectionName.toLowerCase()}::${v.direction}`;
      const existing = voiceMap.get(key);
      if (!existing) {
        voiceMap.set(key, { ...v });
      } else {
        existing.totalCalls += v.totalCalls;
        existing.billableCalls += v.billableCalls;
        existing.billedSec += v.billedSec;
        existing.cost = round4(existing.cost + v.cost);
      }
    }
  }

  totals.campaign10DlcQuantity =
    dlcQtyMonths > 0 ? Math.round(dlcQtySum / dlcQtyMonths) : 0;

  const summaryLines: BillingSummaryCategoryLine[] = [];
  for (const [alias, e] of lineMap.entries()) {
    const isCumulativeEvent =
      e.category === "payment" || e.category === "credit";
    const denom = Math.max(1, e.activeMonths || docs.length);

    const existingQuantity = isCumulativeEvent
      ? e.sumExistingQty
      : Math.round(e.sumExistingQty / denom);
    const totalQuantity = isCumulativeEvent
      ? e.sumTotalQty
      : Math.max(existingQuantity, Math.round(e.sumTotalQty / denom));

    const unitRateEstimate = isCumulativeEvent
      ? null
      : e.sumExistingQty > 0 && e.sumExistingMrc > 0
        ? round4(e.sumExistingMrc / e.sumExistingQty)
        : e.sumTotalQty > 0 && e.sumTotalAmount > 0
          ? round4(e.sumTotalAmount / e.sumTotalQty)
          : e.fallbackUnitRate;

    summaryLines.push({
      alias,
      name: e.name,
      category: e.category,
      existingQuantity,
      existingMrc: round4(e.sumExistingMrc),
      newQuantity: e.sumNewQty,
      newMrc: round4(e.sumNewMrc),
      newOtc: round4(e.sumNewOtc),
      totalQuantity,
      unitRateEstimate,
      totalAmount: round4(e.sumTotalAmount),
      unitLabel: e.unitLabel,
    });
  }

  return {
    monthsCount: docs.length,
    includedMonths: docs.map((d) => d.monthKey),
    startDate: earliest.startDate,
    endDate: latest.endDate,
    isCurrentMonth:
      docs.length === 1 &&
      (latest.isCurrentMonth || latest.monthKey === currentMonthKey),
    currency: latest.currency || "USD",
    totals,
    summaryLines,
    numberBreakdowns: [...numberMap.values()].sort(
      (a, b) => b.totalMrc - a.totalMrc
    ),
    smsByProfile: [...smsMap.values()],
    voiceByConnection: [...voiceMap.values()],
  };
}

export function computePeriodComparison(params: {
  selectedDocs: BillingMonthDocLike[];
  previousDocs: BillingMonthDocLike[];
  previousLabel: string;
}): BillingPeriodComparison | null {
  if (params.previousDocs.length === 0 || params.selectedDocs.length === 0) {
    return null;
  }

  const selCount = params.selectedDocs.length;
  const prevCount = params.previousDocs.length;
  const selTotal = params.selectedDocs.reduce(
    (s, d) => s + (d.totals?.totalConsumptionCost ?? 0),
    0
  );
  const rawPrevTotal = params.previousDocs.reduce(
    (s, d) => s + (d.totals?.totalConsumptionCost ?? 0),
    0
  );
  const rawPrevFixed = params.previousDocs.reduce(
    (s, d) => s + (d.totals?.totalFixedCost ?? 0),
    0
  );
  const rawPrevMetered = params.previousDocs.reduce(
    (s, d) => s + (d.totals?.totalMeteredCost ?? 0),
    0
  );

  // Normalize prior total if month counts differ so % change is always apples-to-apples
  const scale = selCount === prevCount ? 1 : selCount / prevCount;
  const prevTotalSpend = round2(rawPrevTotal * scale);
  const prevFixedCost = round2(rawPrevFixed * scale);
  const prevMeteredCost = round2(rawPrevMetered * scale);
  const deltaAmount = round2(selTotal - prevTotalSpend);
  const deltaPct =
    prevTotalSpend > 0
      ? round2(((selTotal - prevTotalSpend) / prevTotalSpend) * 100)
      : null;

  const label =
    selCount === prevCount
      ? params.previousLabel
      : `${params.previousLabel} (avg-adjusted)`;

  return {
    prevLabel: label,
    prevMonthsCount: prevCount,
    prevTotalSpend,
    prevFixedCost,
    prevMeteredCost,
    deltaAmount,
    deltaPct,
  };
}
