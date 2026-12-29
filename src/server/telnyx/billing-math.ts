import { canonicalPhoneDigits, toE164 } from "@/lib/utils";
import type {
  StoredConnectionVoiceUsageItem,
  StoredNumberChargeItem,
  StoredProfileSmsUsageItem,
} from "@/models/telnyx-billing-month.model";
import type {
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
}): RateCardEntry[] {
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

  return [
    {
      id: "local-did",
      title: "US Local Phone Number (DID)",
      category: "Fixed Monthly (MRC)",
      rateDisplay: `$${(local?.unitRateEstimate ?? 1.0).toFixed(2)} / number / mo`,
      activeUnitsDisplay: `${local?.totalQuantity ?? 0} active numbers`,
      monthlySpend: round2((local?.existingMrc ?? 0) + (local?.newMrc ?? 0)),
      notes:
        "Standard 10-digit local numbers; newly purchased numbers prorate in month 1.",
    },
    {
      id: "vanity-did",
      title: "Vanity Phone Number (DID)",
      category: "Fixed Monthly (MRC)",
      rateDisplay: `$${(vanity?.unitRateEstimate ?? 2.0).toFixed(2)} / number / mo`,
      activeUnitsDisplay: `${vanity?.totalQuantity ?? 0} vanity numbers`,
      monthlySpend: round2((vanity?.existingMrc ?? 0) + (vanity?.newMrc ?? 0)),
      notes: "Custom pattern / memorable DID phone numbers.",
    },
    {
      id: "10dlc-campaign",
      title: "10DLC Carrier Campaign Registration",
      category: "Compliance (MRC)",
      rateDisplay: `$${(dlc?.unitRateEstimate ?? 10.0).toFixed(2)} / campaign / mo`,
      activeUnitsDisplay: `${dlc?.totalQuantity ?? 0} active campaigns (up to 49 numbers each)`,
      monthlySpend: round2(dlc?.totalAmount ?? 0),
      notes:
        "TCR + US carrier monthly compliance fee for Standard/Marketing/Customer Care campaigns.",
    },
    {
      id: "cnam-listing",
      title: "CNAM Outbound Caller ID Listing",
      category: "Add-on Feature (MRC)",
      rateDisplay: `$${(cnam?.unitRateEstimate ?? 0.4).toFixed(2)} / number / mo`,
      activeUnitsDisplay: `${cnam?.totalQuantity ?? 0} CNAM-enabled numbers`,
      monthlySpend: round2(cnam?.totalAmount ?? 0),
      notes:
        "Displays business caller ID name on outbound voice calls; unnecessary on SMS-only numbers.",
    },
    {
      id: "call-forwarding",
      title: "Voice Call Forwarding Feature",
      category: "Add-on Feature (MRC)",
      rateDisplay: `$${(cf?.unitRateEstimate ?? 0.2).toFixed(2)} / number / mo`,
      activeUnitsDisplay: `${cf?.totalQuantity ?? 0} forwarding numbers`,
      monthlySpend: round2(cf?.totalAmount ?? 0),
      notes:
        "Monthly feature fee per number with Call Forwarding enabled (plus per-minute forwarded leg usage).",
    },
    {
      id: "sms-capability",
      title: "SMS Messaging Capability on DID",
      category: "Add-on Feature (MRC)",
      rateDisplay: `$${(smsFeat?.unitRateEstimate ?? 0.1).toFixed(2)} / number / mo`,
      activeUnitsDisplay: `${smsFeat?.totalQuantity ?? 0} SMS-enabled numbers`,
      monthlySpend: round2(smsFeat?.totalAmount ?? 0),
      notes:
        "Telnyx monthly messaging enablement fee on SMS-capable long-code numbers.",
    },
    {
      id: "number-otc",
      title: "New Number Setup Fee (OTC)",
      category: "One-Time (OTC)",
      rateDisplay: "~$0.79 – $1.00 / new order",
      activeUnitsDisplay: `${local?.newQuantity ?? 0} newly ordered this cycle`,
      monthlySpend: round2(params.newOtc),
      notes: "One-time provisioning fee charged only when buying new numbers.",
    },
    {
      id: "sms-usage",
      title: "SMS / MMS Pay-As-You-Go Segments",
      category: "Pay-As-You-Go Usage",
      rateDisplay: `~$${avgSmsAllIn.toFixed(4)} / segment ($${avgSmsBase.toFixed(4)} base + $${avgCarrierFee.toFixed(4)} carrier)`,
      activeUnitsDisplay: `${params.smsParts.toLocaleString("en-US")} segments`,
      monthlySpend: round2(params.smsUsageCost),
      notes:
        "Combines Telnyx platform rate (~$0.004/part) + US carrier passthrough surcharges (T-Mobile, AT&T, Verizon).",
    },
    {
      id: "voice-usage",
      title: "Voice & Call Forwarding Minutes",
      category: "Pay-As-You-Go Usage",
      rateDisplay: `~$${avgVoicePerMin.toFixed(4)} / billed min`,
      activeUnitsDisplay: `${voiceMinutes.toFixed(1)} billed mins`,
      monthlySpend: round2(params.voiceUsageCost),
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
