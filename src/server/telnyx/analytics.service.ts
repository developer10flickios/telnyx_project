import "server-only";
import { connectToDatabase } from "@/lib/db/mongoose";
import { getMergedDisplayTags } from "@/lib/number-tags";
import { canonicalPhoneDigits, toE164 } from "@/lib/utils";
import {
  DEFAULT_PRODUCT_RULES,
  TelnyxCallModel,
  TelnyxMessageModel,
  TelnyxNumberModel,
  TelnyxProfileModel,
  TelnyxWebhookEventModel,
} from "@/models";
import { listCampaignsOverview } from "@/server/telnyx/campaigns.service";
import { listPhoneNumbersInventory } from "@/server/telnyx/numbers.service";
import { classifyProduct } from "@/server/telnyx/product-classifier";
import {
  getOrCreatePortalSettings,
  getSyncStatus,
  recomputeNumberActivityPointers,
} from "@/server/telnyx/sync.service";
import { telnyxClient } from "@/server/telnyx/telnyx-client";
import type { TelnyxCallRow, TelnyxMessageRow } from "@/types/telnyx";

const DAY_MS = 24 * 60 * 60 * 1000;

export function resolveDateWindow(params?: {
  preset?: string;
  from?: string;
  to?: string;
}): {
  preset: string;
  fromDate: Date;
  toDate: Date;
  grain: "hour" | "day" | "month";
} {
  const preset = (params?.preset || "30d").toLowerCase();
  const now = new Date();

  if (preset === "custom" && params?.from && params?.to) {
    const f = new Date(params.from);
    const t = new Date(params.to);
    if (!Number.isNaN(f.getTime()) && !Number.isNaN(t.getTime())) {
      if (t.getHours() === 0 && t.getMinutes() === 0) {
        t.setUTCHours(23, 59, 59, 999);
      }
      const spanDays = (t.getTime() - f.getTime()) / DAY_MS;
      return {
        preset: "custom",
        fromDate: f,
        toDate: t,
        grain: spanDays <= 2 ? "hour" : spanDays > 120 ? "month" : "day",
      };
    }
  }

  if (preset === "24h" || preset === "day") {
    return {
      preset: "24h",
      fromDate: new Date(now.getTime() - DAY_MS),
      toDate: now,
      grain: "hour",
    };
  }
  if (preset === "7d" || preset === "week") {
    return {
      preset: "7d",
      fromDate: new Date(now.getTime() - 7 * DAY_MS),
      toDate: now,
      grain: "day",
    };
  }
  if (preset === "90d") {
    return {
      preset: "90d",
      fromDate: new Date(now.getTime() - 90 * DAY_MS),
      toDate: now,
      grain: "day",
    };
  }
  if (preset === "365d" || preset === "year") {
    return {
      preset: "365d",
      fromDate: new Date(now.getTime() - 365 * DAY_MS),
      toDate: now,
      grain: "month",
    };
  }

  return {
    preset: "30d",
    fromDate: new Date(now.getTime() - 30 * DAY_MS),
    toDate: now,
    grain: "day",
  };
}

async function buildNumberLookupMap() {
  const [settings, numbers, profiles] = await Promise.all([
    getOrCreatePortalSettings(),
    TelnyxNumberModel.find({}).lean().exec(),
    TelnyxProfileModel.find({}).lean().exec(),
  ]);

  const rules =
    Array.isArray(settings.productRules) && settings.productRules.length > 0
      ? settings.productRules
      : DEFAULT_PRODUCT_RULES;

  const profileMap = new Map(profiles.map((p) => [p.profileId, p]));
  const numberMetaByDigits = new Map<
    string,
    {
      phoneNumber: string;
      product: string;
      campaignId: string | null;
      profileName: string | null;
      messagingProfileId: string | null;
      tags: string[];
      purposeNote: string | null;
      assignedOwnerLabel: string | null;
    }
  >();

  for (const n of numbers) {
    const product =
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
    numberMetaByDigits.set(n.phoneDigits, {
      phoneNumber: n.phoneNumber,
      product,
      campaignId: n.campaignId ?? null,
      profileName: n.profileName ?? null,
      messagingProfileId: n.messagingProfileId ?? null,
      tags: getMergedDisplayTags(n.telnyxTags, n.customTags),
      purposeNote: n.purposeNote ?? null,
      assignedOwnerLabel: n.assignedOwnerLabel ?? null,
    });
  }

  return { numberMetaByDigits, profileMap, rules };
}

export async function getOverviewDashboard(params?: {
  preset?: string;
  from?: string;
  to?: string;
}) {
  await connectToDatabase();
  const window = resolveDateWindow(params);

  const [balance, autoRecharge, inventory, campaigns, syncStatus, msgAgg, callAgg] =
    await Promise.all([
      telnyxClient.getBalance(),
      telnyxClient.getAutoRechargePrefs(),
      listPhoneNumbersInventory(),
      listCampaignsOverview(),
      getSyncStatus(),
      TelnyxMessageModel.aggregate([
        {
          $match: {
            sentAt: { $gte: window.fromDate, $lte: window.toDate },
          },
        },
        {
          $group: {
            _id: {
              $dateToString: {
                format:
                  window.grain === "hour"
                    ? "%Y-%m-%dT%H:00:00Z"
                    : window.grain === "month"
                      ? "%Y-%m-01"
                      : "%Y-%m-%d",
                date: "$sentAt",
              },
            },
            inbound: {
              $sum: { $cond: [{ $eq: ["$direction", "inbound"] }, 1, 0] },
            },
            outbound: {
              $sum: { $cond: [{ $eq: ["$direction", "outbound"] }, 1, 0] },
            },
            delivered: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ["$direction", "outbound"] },
                      {
                        $in: [
                          "$deliveryStatus",
                          ["delivered", "sent", "completed"],
                        ],
                      },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            failed: {
              $sum: {
                $cond: [
                  {
                    $in: [
                      "$deliveryStatus",
                      [
                        "delivery_failed",
                        "sending_failed",
                        "failed",
                        "expired",
                        "gw_timeout",
                      ],
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            segments: { $sum: "$parts" },
            cost: { $sum: "$cost" },
          },
        },
        { $sort: { _id: 1 } },
      ]).exec(),
      TelnyxCallModel.aggregate([
        {
          $match: {
            startedAt: { $gte: window.fromDate, $lte: window.toDate },
          },
        },
        {
          $group: {
            _id: {
              $dateToString: {
                format:
                  window.grain === "hour"
                    ? "%Y-%m-%dT%H:00:00Z"
                    : window.grain === "month"
                      ? "%Y-%m-01"
                      : "%Y-%m-%d",
                date: "$startedAt",
              },
            },
            inboundCalls: {
              $sum: { $cond: [{ $eq: ["$direction", "inbound"] }, 1, 0] },
            },
            outboundCalls: {
              $sum: { $cond: [{ $eq: ["$direction", "outbound"] }, 1, 0] },
            },
            durationSec: { $sum: "$durationSec" },
            cost: { $sum: "$cost" },
          },
        },
        { $sort: { _id: 1 } },
      ]).exec(),
    ]);

  let inboundSms = 0;
  let outboundSms = 0;
  let deliveredSms = 0;
  let failedSms = 0;
  let smsSegments = 0;
  let smsCost = 0;

  const seriesMap = new Map<
    string,
    {
      bucket: string;
      inboundSms: number;
      outboundSms: number;
      failedSms: number;
      calls: number;
      cost: number;
    }
  >();

  for (const r of msgAgg) {
    const b = String(r._id);
    inboundSms += r.inbound || 0;
    outboundSms += r.outbound || 0;
    deliveredSms += r.delivered || 0;
    failedSms += r.failed || 0;
    smsSegments += r.segments || 0;
    smsCost += r.cost || 0;

    seriesMap.set(b, {
      bucket: b,
      inboundSms: r.inbound || 0,
      outboundSms: r.outbound || 0,
      failedSms: r.failed || 0,
      calls: 0,
      cost: Number((r.cost || 0).toFixed(4)),
    });
  }

  let inboundCalls = 0;
  let outboundCalls = 0;
  let totalCallDurationSec = 0;
  let voiceCost = 0;

  for (const c of callAgg) {
    const b = String(c._id);
    const callCount = (c.inboundCalls || 0) + (c.outboundCalls || 0);
    inboundCalls += c.inboundCalls || 0;
    outboundCalls += c.outboundCalls || 0;
    totalCallDurationSec += c.durationSec || 0;
    voiceCost += c.cost || 0;

    const existing = seriesMap.get(b) ?? {
      bucket: b,
      inboundSms: 0,
      outboundSms: 0,
      failedSms: 0,
      calls: 0,
      cost: 0,
    };
    existing.calls += callCount;
    existing.cost = Number((existing.cost + (c.cost || 0)).toFixed(4));
    seriesMap.set(b, existing);
  }

  const series = [...seriesMap.values()].sort((a, b) =>
    a.bucket.localeCompare(b.bucket)
  );

  // Product breakdown table
  const productRowsMap = new Map<
    string,
    {
      product: string;
      totalNumbers: number;
      usedNumbers: number;
      availableNumbers: number;
      idleNumbers: number;
      outbound30d: number;
      inbound30d: number;
      calls30d: number;
      fixedMrc: number;
      cost30d: number;
    }
  >();

  for (const n of inventory.rows) {
    const cur = productRowsMap.get(n.product) ?? {
      product: n.product,
      totalNumbers: 0,
      usedNumbers: 0,
      availableNumbers: 0,
      idleNumbers: 0,
      outbound30d: 0,
      inbound30d: 0,
      calls30d: 0,
      fixedMrc: 0,
      cost30d: 0,
    };
    cur.totalNumbers += 1;
    if (n.usageStatus === "used") cur.usedNumbers += 1;
    else if (n.usageStatus === "available") cur.availableNumbers += 1;
    else cur.idleNumbers += 1;
    cur.outbound30d += n.outboundCount30d;
    cur.inbound30d += n.inboundCount30d;
    cur.calls30d += n.callCount30d;
    cur.fixedMrc = Number((cur.fixedMrc + (n.monthlyCost ?? 1.0)).toFixed(2));
    cur.cost30d = Number((cur.cost30d + n.cost30d).toFixed(4));
    productRowsMap.set(n.product, cur);
  }

  const productBreakdown = [...productRowsMap.values()].sort(
    (a, b) => b.totalNumbers - a.totalNumbers
  );

  // Operational Alerts
  const alerts: Array<{
    id: string;
    severity: "warn" | "danger" | "info";
    title: string;
    description: string;
    href: string;
  }> = [];

  const nearFullCampaigns = campaigns.campaigns.filter(
    (c) => c.maxCapacity > 0 && c.availableCount <= 5 && c.assignedCount > 0
  );
  if (nearFullCampaigns.length > 0) {
    alerts.push({
      id: "campaign-capacity",
      severity: nearFullCampaigns.some((c) => c.availableCount === 0)
        ? "danger"
        : "warn",
      title: `${nearFullCampaigns.length} 10DLC campaign(s) near or at 49-number limit`,
      description: nearFullCampaigns
        .map((c) => `${c.campaignName} (${c.assignedCount}/${c.maxCapacity})`)
        .slice(0, 3)
        .join(", "),
      href: "/campaigns",
    });
  }

  if (inventory.summary.idle_30d > 0) {
    alerts.push({
      id: "idle-numbers",
      severity: "warn",
      title: `${inventory.summary.idle_30d} assigned phone number(s) have 0 SMS/Calls in 30+ days`,
      description:
        "Review idle numbers to mark them Available for reuse or safely release them to free 10DLC slots.",
      href: "/phone-numbers?usage=idle_30d",
    });
  }

  if (failedSms > 0) {
    alerts.push({
      id: "failed-sms",
      severity: "danger",
      title: `${failedSms} failed SMS delivery record(s) in selected window`,
      description:
        "Inspect carrier error codes and failed recipients in SMS Analytics.",
      href: "/sms-analytics?status=delivery_failed",
    });
  }

  if (autoRecharge && !autoRecharge.enabled) {
    alerts.push({
      id: "auto-recharge-off",
      severity: "danger",
      title: "Telnyx Auto-Recharge is currently disabled",
      description:
        "If prepaid balance hits $0.00, outbound SMS and voice calls will stop. Review Pricing & Billing Flow.",
      href: "/billing",
    });
  } else if (
    balance &&
    autoRecharge &&
    balance.balance <= autoRecharge.thresholdAmount + 5
  ) {
    alerts.push({
      id: "low-wallet-balance",
      severity: "warn",
      title: `Prepaid balance ($${balance.balance.toFixed(2)}) is near $${autoRecharge.thresholdAmount.toFixed(2)} auto-recharge trigger`,
      description: `Telnyx automatically charges +$${autoRecharge.rechargeAmount.toFixed(2)} below $${autoRecharge.thresholdAmount.toFixed(2)}. Open Pricing & Billing Flow for full ledger.`,
      href: "/billing",
    });
  }

  const unusedCnamCount = inventory.rows.filter(
    (n) =>
      (n.cnamListingEnabled || n.costBreakdown.cnamMrc > 0) &&
      n.callCount30d === 0
  ).length;
  if (unusedCnamCount > 0) {
    alerts.push({
      id: "wasted-cnam-mrc",
      severity: "info",
      title: `${unusedCnamCount} phone number(s) paying $0.40/mo CNAM Caller ID with 0 voice calls`,
      description: `Save ~$${(unusedCnamCount * 0.4).toFixed(2)}/mo in the Pricing & Cost Optimizer.`,
      href: "/billing#optimizer",
    });
  }

  return {
    range: {
      preset: window.preset,
      from: window.fromDate.toISOString(),
      to: window.toDate.toISOString(),
      grain: window.grain,
    },
    balance,
    autoRecharge,
    fixedMonthlyRecurringTotal: Number(
      (
        inventory.summary.estimatedMonthlyCost +
        campaigns.summary.totalMonthlyFee
      ).toFixed(2)
    ),
    numbersSummary: inventory.summary,
    campaignsSummary: campaigns.summary,
    smsSummary: {
      total: inboundSms + outboundSms,
      inbound: inboundSms,
      outbound: outboundSms,
      delivered: deliveredSms,
      failed: failedSms,
      deliveryRatePct:
        outboundSms > 0
          ? Number(((deliveredSms / outboundSms) * 100).toFixed(1))
          : 100,
      segments: smsSegments,
      cost: Number(smsCost.toFixed(4)),
    },
    callsSummary: {
      total: inboundCalls + outboundCalls,
      inbound: inboundCalls,
      outbound: outboundCalls,
      durationSec: totalCallDurationSec,
      cost: Number(voiceCost.toFixed(4)),
    },
    series,
    productBreakdown,
    alerts,
    syncStatus,
  };
}

export async function queryMessagesAndAnalytics(params: {
  preset?: string;
  from?: string;
  to?: string;
  direction?: string;
  status?: string;
  product?: string;
  phone?: string;
  campaignId?: string;
  profileId?: string;
  carrier?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}) {
  await connectToDatabase();
  const window = resolveDateWindow(params);
  const { numberMetaByDigits, profileMap, rules } =
    await buildNumberLookupMap();

  const match: Record<string, any> = {
    sentAt: { $gte: window.fromDate, $lte: window.toDate },
  };

  if (params.direction === "inbound" || params.direction === "outbound") {
    match.direction = params.direction;
  }
  if (params.status && params.status !== "all") {
    if (params.status === "failed_any") {
      match.deliveryStatus = {
        $in: [
          "delivery_failed",
          "sending_failed",
          "failed",
          "expired",
          "gw_timeout",
        ],
      };
    } else {
      match.deliveryStatus = params.status;
    }
  }
  if (params.profileId && params.profileId !== "all") {
    match.messagingProfileId = params.profileId;
  }
  if (params.carrier && params.carrier !== "all") {
    match.carrier = params.carrier;
  }
  if (params.phone?.trim()) {
    const pDigits = canonicalPhoneDigits(params.phone);
    if (pDigits) {
      match.$or = [
        { ownPhoneDigits: pDigits },
        { from: { $regex: pDigits.slice(-10) } },
        { to: { $regex: pDigits.slice(-10) } },
      ];
    }
  }

  // Filter by product or campaignId via matching ownPhoneDigits set
  if (
    (params.product && params.product !== "all") ||
    (params.campaignId && params.campaignId !== "all")
  ) {
    const allowedDigits: string[] = [];
    for (const [digits, meta] of numberMetaByDigits.entries()) {
      if (
        params.product &&
        params.product !== "all" &&
        meta.product !== params.product
      ) {
        continue;
      }
      if (
        params.campaignId &&
        params.campaignId !== "all" &&
        meta.campaignId !== params.campaignId
      ) {
        continue;
      }
      allowedDigits.push(digits);
    }
    match.ownPhoneDigits = { $in: allowedDigits };
  }

  if (params.q?.trim()) {
    const needle = params.q.trim();
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const rx = new RegExp(escaped, "i");
    match.$and = [
      ...(match.$and ?? []),
      {
        $or: [
          { messageUuid: rx },
          { from: rx },
          { to: rx },
          { text: rx },
          { carrier: rx },
          { errorDetail: rx },
          { errorCode: rx },
        ],
      },
    ];
  }

  const page = Math.max(1, Number(params.page) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(params.pageSize) || 30));

  const [
    totalMatching,
    docs,
    totalsAgg,
    seriesAgg,
    statusAgg,
    carrierAgg,
    topNumbersAgg,
    failedDocs,
  ] = await Promise.all([
    TelnyxMessageModel.countDocuments(match),
    TelnyxMessageModel.find(match)
      .sort({ sentAt: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean()
      .exec(),
    TelnyxMessageModel.aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          inbound: {
            $sum: { $cond: [{ $eq: ["$direction", "inbound"] }, 1, 0] },
          },
          outbound: {
            $sum: { $cond: [{ $eq: ["$direction", "outbound"] }, 1, 0] },
          },
          delivered: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$direction", "outbound"] },
                    {
                      $in: [
                        "$deliveryStatus",
                        ["delivered", "sent", "completed"],
                      ],
                    },
                  ],
                },
                1,
                0,
              ],
            },
          },
          failed: {
            $sum: {
              $cond: [
                {
                  $in: [
                    "$deliveryStatus",
                    [
                      "delivery_failed",
                      "sending_failed",
                      "failed",
                      "expired",
                      "gw_timeout",
                    ],
                  ],
                },
                1,
                0,
              ],
            },
          },
          segments: { $sum: "$parts" },
          cost: { $sum: "$cost" },
        },
      },
    ]).exec(),
    TelnyxMessageModel.aggregate([
      { $match: match },
      {
        $group: {
          _id: {
            $dateToString: {
              format:
                window.grain === "hour"
                  ? "%Y-%m-%dT%H:00:00Z"
                  : window.grain === "month"
                    ? "%Y-%m-01"
                    : "%Y-%m-%d",
              date: "$sentAt",
            },
          },
          inbound: {
            $sum: { $cond: [{ $eq: ["$direction", "inbound"] }, 1, 0] },
          },
          outbound: {
            $sum: { $cond: [{ $eq: ["$direction", "outbound"] }, 1, 0] },
          },
          failed: {
            $sum: {
              $cond: [
                {
                  $in: [
                    "$deliveryStatus",
                    [
                      "delivery_failed",
                      "sending_failed",
                      "failed",
                      "expired",
                      "gw_timeout",
                    ],
                  ],
                },
                1,
                0,
              ],
            },
          },
          cost: { $sum: "$cost" },
        },
      },
      { $sort: { _id: 1 } },
    ]).exec(),
    TelnyxMessageModel.aggregate([
      { $match: match },
      { $group: { _id: "$deliveryStatus", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]).exec(),
    TelnyxMessageModel.aggregate([
      { $match: { ...match, carrier: { $ne: null } } },
      { $group: { _id: "$carrier", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 12 },
    ]).exec(),
    TelnyxMessageModel.aggregate([
      { $match: { ...match, ownPhoneDigits: { $ne: null } } },
      {
        $group: {
          _id: "$ownPhoneDigits",
          outbound: {
            $sum: { $cond: [{ $eq: ["$direction", "outbound"] }, 1, 0] },
          },
          inbound: {
            $sum: { $cond: [{ $eq: ["$direction", "inbound"] }, 1, 0] },
          },
          failed: {
            $sum: {
              $cond: [
                {
                  $in: [
                    "$deliveryStatus",
                    ["delivery_failed", "sending_failed", "failed"],
                  ],
                },
                1,
                0,
              ],
            },
          },
          cost: { $sum: "$cost" },
        },
      },
      {
        $addFields: {
          total: { $add: ["$outbound", "$inbound"] },
        },
      },
      { $sort: { total: -1 } },
      { $limit: 10 },
    ]).exec(),
    TelnyxMessageModel.find({
      ...match,
      deliveryStatus: {
        $in: [
          "delivery_failed",
          "sending_failed",
          "failed",
          "expired",
          "gw_timeout",
        ],
      },
    })
      .sort({ sentAt: -1 })
      .limit(30)
      .lean()
      .exec(),
  ]);

  const mapDoc = (m: any): TelnyxMessageRow => {
    const meta = m.ownPhoneDigits
      ? numberMetaByDigits.get(m.ownPhoneDigits)
      : undefined;
    const prof = m.messagingProfileId
      ? profileMap.get(m.messagingProfileId)
      : undefined;
    const fallbackProd = prof
      ? classifyProduct(
          { webhookUrl: prof.webhookUrl, profileName: prof.name },
          rules
        )
      : "Unassigned";

    return {
      messageUuid: m.messageUuid,
      direction: m.direction,
      messageType: m.messageType ?? "SMS",
      from: m.from,
      to: m.to,
      ownPhoneNumber: m.ownPhoneNumber ?? meta?.phoneNumber ?? null,
      ownPhoneDigits: m.ownPhoneDigits,
      counterpartyPhone: m.counterpartyPhone,
      product: meta?.product ?? fallbackProd,
      campaignId: meta?.campaignId ?? prof?.tcrCampaignId ?? null,
      messagingProfileId: m.messagingProfileId,
      profileName: meta?.profileName ?? prof?.name ?? null,
      ownNumberTags: meta?.tags ?? [],
      ownNumberNote: meta?.purposeNote ?? null,
      assignedOwnerLabel: meta?.assignedOwnerLabel ?? null,
      text: m.text,
      textStatus: m.textStatus,
      deliveryStatus: m.deliveryStatus,
      carrier: m.carrier,
      parts: m.parts ?? 1,
      encoding: m.encoding ?? null,
      cost: Number((m.cost ?? 0).toFixed(4)),
      currency: m.currency ?? "USD",
      errorCode: m.errorCode ?? null,
      errorTitle: m.errorTitle ?? null,
      errorDetail: m.errorDetail ?? null,
      source: m.source ?? "mdr_sync",
      sentAt: new Date(m.sentAt).toISOString(),
      completedAt: m.completedAt ? new Date(m.completedAt).toISOString() : null,
    };
  };

  const t = totalsAgg[0] ?? {
    inbound: 0,
    outbound: 0,
    delivered: 0,
    failed: 0,
    segments: 0,
    cost: 0,
  };

  return {
    range: {
      preset: window.preset,
      from: window.fromDate.toISOString(),
      to: window.toDate.toISOString(),
      grain: window.grain,
    },
    totals: {
      total: (t.inbound || 0) + (t.outbound || 0),
      inbound: t.inbound || 0,
      outbound: t.outbound || 0,
      delivered: t.delivered || 0,
      failed: t.failed || 0,
      deliveryRatePct:
        t.outbound > 0
          ? Number(((t.delivered / t.outbound) * 100).toFixed(1))
          : 100,
      segments: t.segments || 0,
      cost: Number((t.cost || 0).toFixed(4)),
    },
    series: seriesAgg.map((s) => ({
      bucket: String(s._id),
      inbound: s.inbound || 0,
      outbound: s.outbound || 0,
      failed: s.failed || 0,
      cost: Number((s.cost || 0).toFixed(4)),
    })),
    byStatus: statusAgg.map((s) => ({
      status: String(s._id || "unknown"),
      count: s.count || 0,
    })),
    byCarrier: carrierAgg.map((c) => ({
      carrier: String(c._id),
      count: c.count || 0,
    })),
    topNumbers: topNumbersAgg.map((n) => {
      const digits = String(n._id);
      const meta = numberMetaByDigits.get(digits);
      return {
        phoneDigits: digits,
        phoneNumber: meta?.phoneNumber ?? `+${digits}`,
        product: meta?.product ?? "Unassigned",
        tags: meta?.tags ?? [],
        purposeNote: meta?.purposeNote ?? null,
        assignedOwnerLabel: meta?.assignedOwnerLabel ?? null,
        outbound: n.outbound || 0,
        inbound: n.inbound || 0,
        failed: n.failed || 0,
        total: n.total || 0,
        cost: Number((n.cost || 0).toFixed(4)),
      };
    }),
    failures: failedDocs.map(mapDoc),
    pagination: {
      page,
      pageSize,
      total: totalMatching,
      totalPages: Math.max(1, Math.ceil(totalMatching / pageSize)),
    },
    messages: docs.map(mapDoc),
  };
}

export async function inspectTelnyxMessage(messageId: string) {
  await connectToDatabase();
  const id = messageId.trim();
  if (!id) throw new Error("messageId is required");

  const [archived, live] = await Promise.all([
    TelnyxMessageModel.findOne({ messageUuid: id }).lean().exec(),
    telnyxClient.retrieveMessage(id).catch(() => null),
  ]);

  if (live?.data) {
    const d = live.data;
    const rawText =
      typeof d.text === "string"
        ? d.text
        : typeof d.original_text === "string"
          ? d.original_text
          : null;
    const err0 = Array.isArray(d.errors) ? d.errors[0] : null;
    const dir: "inbound" | "outbound" =
      String(d.direction ?? "").toLowerCase() === "inbound"
        ? "inbound"
        : "outbound";
    const fromVal =
      typeof d.from === "object" ? d.from?.phone_number : d.from;
    const toVal = Array.isArray(d.to)
      ? d.to[0]?.phone_number
      : typeof d.to === "object"
        ? d.to?.phone_number
        : d.to;
    const toStatus = Array.isArray(d.to) ? d.to[0]?.status : d.status;
    const costAmt = Number(d.cost?.amount ?? archived?.cost ?? 0);

    await TelnyxMessageModel.findOneAndUpdate(
      { messageUuid: id },
      {
        $set: {
          direction: dir,
          messageType: d.type ? String(d.type) : "SMS",
          from: toE164(fromVal) ?? (fromVal ? String(fromVal) : archived?.from ?? null),
          to: toE164(toVal) ?? (toVal ? String(toVal) : archived?.to ?? null),
          ...(rawText ? { text: rawText, textStatus: "available" } : {}),
          ...(toStatus ? { deliveryStatus: String(toStatus) } : {}),
          parts: Number(d.parts ?? archived?.parts ?? 1) || 1,
          encoding: d.encoding ? String(d.encoding) : archived?.encoding ?? null,
          cost: Number.isFinite(costAmt) ? Math.abs(costAmt) : 0,
          ...(err0?.code ? { errorCode: String(err0.code) } : {}),
          ...(err0?.title ? { errorTitle: String(err0.title) } : {}),
          ...(err0?.detail ? { errorDetail: String(err0.detail) } : {}),
          rawPayload: d,
          sentAt: d.sent_at
            ? new Date(d.sent_at)
            : d.received_at
              ? new Date(d.received_at)
              : archived?.sentAt ?? new Date(),
        },
        $setOnInsert: {
          messageUuid: id,
          source: "live_lookup",
        },
      },
      { upsert: true }
    ).exec();
  }

  const finalDoc = await TelnyxMessageModel.findOne({ messageUuid: id })
    .lean()
    .exec();

  if (!finalDoc && !live?.data) {
    throw new Error(
      "Message not found in local archive or Telnyx 10-day live window."
    );
  }

  return {
    messageUuid: id,
    liveAvailable: Boolean(live?.data),
    archived: finalDoc,
    payload: live?.data ?? finalDoc?.rawPayload ?? finalDoc,
    note: live?.data
      ? "Fetched live from Telnyx Messages API and saved to permanent archive."
      : "Telnyx live 10-day payload expired — showing archived record from MongoDB.",
  };
}

export async function sendTestSmsFromPortal(params: {
  from: string;
  to: string;
  text: string;
}) {
  await connectToDatabase();
  const fromE164 = toE164(params.from);
  const toE164Val = toE164(params.to);
  const text = params.text.trim();

  if (!fromE164 || !toE164Val) {
    throw new Error("Both From and To must be valid E.164 phone numbers.");
  }
  if (!text) {
    throw new Error("Message text cannot be empty.");
  }

  const digits = canonicalPhoneDigits(fromE164);
  const numDoc = await TelnyxNumberModel.findOne({ phoneDigits: digits })
    .lean()
    .exec();

  const res = await telnyxClient.sendMessage({
    from: fromE164,
    to: toE164Val,
    text,
    messagingProfileId: numDoc?.messagingProfileId,
  });

  const msgUuid = String(res?.id ?? `local-${Date.now()}`);
  const now = new Date();

  await TelnyxMessageModel.findOneAndUpdate(
    { messageUuid: msgUuid },
    {
      $set: {
        messageUuid: msgUuid,
        direction: "outbound",
        messageType: res?.type ? String(res.type) : "SMS",
        from: fromE164,
        to: toE164Val,
        ownPhoneNumber: fromE164,
        ownPhoneDigits: digits,
        counterpartyPhone: toE164Val,
        messagingProfileId:
          res?.messaging_profile_id ?? numDoc?.messagingProfileId ?? null,
        text,
        textStatus: "available",
        deliveryStatus: String(
          res?.to?.[0]?.status ?? "queued"
        ).toLowerCase(),
        parts: Number(res?.parts ?? 1) || 1,
        encoding: res?.encoding ? String(res.encoding) : null,
        cost: Number(res?.cost?.amount ?? 0) || 0,
        currency: res?.cost?.currency ? String(res.cost.currency) : "USD",
        rawPayload: res,
        source: "portal_test_sms",
        sentAt: now,
      },
    },
    { upsert: true }
  ).exec();

  await recomputeNumberActivityPointers([digits]);

  return {
    messageUuid: msgUuid,
    from: fromE164,
    to: toE164Val,
    status: res?.to?.[0]?.status ?? "queued",
    parts: res?.parts ?? 1,
  };
}

export async function queryIncomingSmsLogs(params: {
  preset?: string;
  from?: string;
  to?: string;
  phone?: string;
  sender?: string;
  product?: string;
  campaignId?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}) {
  await connectToDatabase();
  const baseResult = await queryMessagesAndAnalytics({
    ...params,
    direction: "inbound",
  });

  const window = resolveDateWindow(params);
  const [uniqueSenders, activeReceivers, hydratedCount, webhookEvents] =
    await Promise.all([
      TelnyxMessageModel.distinct("from", {
        direction: "inbound",
        sentAt: { $gte: window.fromDate, $lte: window.toDate },
      }),
      TelnyxMessageModel.distinct("ownPhoneDigits", {
        direction: "inbound",
        sentAt: { $gte: window.fromDate, $lte: window.toDate },
      }),
      TelnyxMessageModel.countDocuments({
        direction: "inbound",
        textStatus: "available",
        sentAt: { $gte: window.fromDate, $lte: window.toDate },
      }),
      TelnyxWebhookEventModel.find({
        occurredAt: { $gte: window.fromDate, $lte: window.toDate },
      })
        .sort({ occurredAt: -1 })
        .limit(50)
        .lean()
        .exec(),
    ]);

  let filteredMessages = baseResult.messages;
  if (params.sender?.trim()) {
    const sDigits = canonicalPhoneDigits(params.sender);
    filteredMessages = filteredMessages.filter((m) =>
      canonicalPhoneDigits(m.from).includes(sDigits)
    );
  }

  return {
    ...baseResult,
    messages: filteredMessages,
    inboundKpis: {
      totalInbound: baseResult.totals.inbound,
      uniqueSenders: uniqueSenders.filter(Boolean).length,
      activeReceivingNumbers: activeReceivers.filter(Boolean).length,
      withTextAvailable: hydratedCount,
      webhookEventsCount: webhookEvents.length,
    },
    webhookEvents: webhookEvents.map((w) => ({
      eventId: w.eventId,
      eventType: w.eventType,
      messageUuid: w.messageUuid,
      from: w.from,
      to: w.to,
      outcome: w.outcome,
      duplicateCount: w.duplicateCount,
      failureReason: w.failureReason,
      occurredAt: new Date(w.occurredAt).toISOString(),
    })),
  };
}

export async function queryVoiceCallsAndForwarding(params: {
  preset?: string;
  from?: string;
  to?: string;
  direction?: string;
  phone?: string;
  product?: string;
  recordType?: string;
  status?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}) {
  await connectToDatabase();
  const window = resolveDateWindow(params);
  const [inventory, lookup] = await Promise.all([
    listPhoneNumbersInventory(),
    buildNumberLookupMap(),
  ]);

  const match: Record<string, any> = {
    startedAt: { $gte: window.fromDate, $lte: window.toDate },
  };
  if (params.direction === "inbound" || params.direction === "outbound") {
    match.direction = params.direction;
  }
  if (params.recordType && params.recordType !== "all") {
    match.recordType = params.recordType;
  }
  if (params.status && params.status !== "all") {
    match.status = params.status;
  }
  if (params.phone?.trim()) {
    const pDigits = canonicalPhoneDigits(params.phone);
    if (pDigits) {
      match.$or = [
        { ownPhoneDigits: pDigits },
        { from: { $regex: pDigits.slice(-10) } },
        { to: { $regex: pDigits.slice(-10) } },
      ];
    }
  }
  if (params.product && params.product !== "all") {
    const allowed: string[] = [];
    for (const [digits, meta] of lookup.numberMetaByDigits.entries()) {
      if (meta.product === params.product) allowed.push(digits);
    }
    match.ownPhoneDigits = { $in: allowed };
  }
  if (params.q?.trim()) {
    const rx = new RegExp(
      params.q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      "i"
    );
    match.$or = [
      { callRecordId: rx },
      { from: rx },
      { to: rx },
      { status: rx },
    ];
  }

  const page = Math.max(1, Number(params.page) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(params.pageSize) || 30));

  const [total, docs, kpiAgg] = await Promise.all([
    TelnyxCallModel.countDocuments(match),
    TelnyxCallModel.find(match)
      .sort({ startedAt: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean()
      .exec(),
    TelnyxCallModel.aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          totalCalls: { $sum: 1 },
          inboundCalls: {
            $sum: { $cond: [{ $eq: ["$direction", "inbound"] }, 1, 0] },
          },
          outboundCalls: {
            $sum: { $cond: [{ $eq: ["$direction", "outbound"] }, 1, 0] },
          },
          answeredCalls: {
            $sum: { $cond: [{ $gt: ["$durationSec", 0] }, 1, 0] },
          },
          durationSec: { $sum: "$durationSec" },
          billedSec: { $sum: "$billedSec" },
          cost: { $sum: "$cost" },
        },
      },
    ]).exec(),
  ]);

  const k = kpiAgg[0] ?? {
    totalCalls: 0,
    inboundCalls: 0,
    outboundCalls: 0,
    answeredCalls: 0,
    durationSec: 0,
    billedSec: 0,
    cost: 0,
  };

  const calls: TelnyxCallRow[] = docs.map((c) => {
    const meta = c.ownPhoneDigits
      ? lookup.numberMetaByDigits.get(c.ownPhoneDigits)
      : undefined;
    return {
      callRecordId: c.callRecordId,
      recordType: c.recordType,
      direction: c.direction,
      from: c.from,
      to: c.to,
      ownPhoneNumber: c.ownPhoneNumber ?? meta?.phoneNumber ?? null,
      ownPhoneDigits: c.ownPhoneDigits,
      counterpartyPhone: c.counterpartyPhone,
      product: meta?.product ?? "Unassigned",
      ownNumberTags: meta?.tags ?? [],
      ownNumberNote: meta?.purposeNote ?? null,
      assignedOwnerLabel: meta?.assignedOwnerLabel ?? null,
      durationSec: c.durationSec,
      billedSec: c.billedSec,
      status: c.status,
      cost: Number((c.cost ?? 0).toFixed(4)),
      currency: c.currency ?? "USD",
      startedAt: new Date(c.startedAt).toISOString(),
      answeredAt: c.answeredAt ? new Date(c.answeredAt).toISOString() : null,
      finishedAt: c.finishedAt ? new Date(c.finishedAt).toISOString() : null,
    };
  });

  const forwardingDirectory = inventory.rows.map((r) => ({
    phoneDigits: r.phoneDigits,
    phoneNumber: r.phoneNumber,
    product: r.product,
    assignedOwnerLabel: r.assignedOwnerLabel,
    purposeNote: r.purposeNote,
    tags: getMergedDisplayTags(r.telnyxTags, r.customTags),
    voiceForwardingEnabled: r.voiceForwardingEnabled,
    voiceForwardsTo: r.voiceForwardsTo,
    voiceForwardingType: r.voiceForwardingType,
    connectionName: r.connectionName,
    callCount30d: r.callCount30d,
    lastVoiceAt: r.lastVoice?.at ?? null,
  }));

  return {
    range: {
      preset: window.preset,
      from: window.fromDate.toISOString(),
      to: window.toDate.toISOString(),
    },
    totals: {
      totalCalls: k.totalCalls || 0,
      inboundCalls: k.inboundCalls || 0,
      outboundCalls: k.outboundCalls || 0,
      answeredCalls: k.answeredCalls || 0,
      durationSec: k.durationSec || 0,
      billedSec: k.billedSec || 0,
      cost: Number((k.cost || 0).toFixed(4)),
      forwardingEnabledCount: inventory.summary.voiceForwarding,
    },
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
    calls,
    forwardingDirectory,
  };
}
