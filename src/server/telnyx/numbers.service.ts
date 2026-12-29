import "server-only";
import { connectToDatabase } from "@/lib/db/mongoose";
import { getMergedDisplayTags, normalizeTagValue } from "@/lib/number-tags";
import { canonicalPhoneDigits, toE164 } from "@/lib/utils";
import {
  DEFAULT_PRODUCT_RULES,
  PortalSettingsModel,
  TelnyxCallModel,
  TelnyxCampaignModel,
  TelnyxMessageModel,
  TelnyxNumberModel,
  TelnyxProfileModel,
} from "@/models";
import {
  buildFallbackNumberCostBreakdown,
  round2,
  round4,
} from "@/server/telnyx/billing-math";
import {
  classifyProduct,
  isNumberProtected,
  resolveActivityBucket,
  resolveNumberUsageStatus,
} from "@/server/telnyx/product-classifier";
import {
  ensureInitialSyncIfNeeded,
  getOrCreatePortalSettings,
  hydrateMessageBodies,
  recomputeNumberActivityPointers,
  runTelnyxSync,
} from "@/server/telnyx/sync.service";
import { telnyxClient } from "@/server/telnyx/telnyx-client";
import type {
  NumberReleaseSnapshot,
  ProductProjectSummary,
  ReleasedNumberRow,
  TelnyxCallRow,
  TelnyxMessageRow,
  TelnyxNumberRow,
} from "@/types/telnyx";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const TEN_DAYS_MS = 10.5 * 24 * 60 * 60 * 1000;

export async function listPhoneNumbersInventory(): Promise<{
  summary: {
    total: number;
    used: number;
    available: number;
    idle_30d: number;
    protected: number;
    voiceForwarding: number;
    cnamEnabled: number;
    used_24h: number;
    used_7d: number;
    used_30d: number;
    idle_30d_plus: number;
    never: number;
    releasedCount: number;
    estimatedMonthlyCost: number;
    byProduct: Record<string, number>;
    byCampaign: Record<string, number>;
    byTag: Record<string, number>;
    untaggedCount: number;
    notedCount: number;
    unnotedCount: number;
    knownProducts: string[];
    productSummaries: ProductProjectSummary[];
  };
  rows: TelnyxNumberRow[];
  releasedRows: ReleasedNumberRow[];
}> {
  await connectToDatabase();
  await ensureInitialSyncIfNeeded();

  const thirtyDaysAgo = new Date(Date.now() - THIRTY_DAYS_MS);

  const [settings, numberDocs, campaigns, msgStats, callStats] =
    await Promise.all([
      getOrCreatePortalSettings(),
      TelnyxNumberModel.find({}).lean().exec(),
      TelnyxCampaignModel.find({})
        .select("campaignId campaignName")
        .lean()
        .exec(),
      TelnyxMessageModel.aggregate([
        { $match: { ownPhoneDigits: { $ne: null } } },
        {
          $group: {
            _id: "$ownPhoneDigits",
            outboundTotal: {
              $sum: { $cond: [{ $eq: ["$direction", "outbound"] }, 1, 0] },
            },
            inboundTotal: {
              $sum: { $cond: [{ $eq: ["$direction", "inbound"] }, 1, 0] },
            },
            outbound30d: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ["$direction", "outbound"] },
                      { $gte: ["$sentAt", thirtyDaysAgo] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            inbound30d: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ["$direction", "inbound"] },
                      { $gte: ["$sentAt", thirtyDaysAgo] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            cost30d: {
              $sum: {
                $cond: [{ $gte: ["$sentAt", thirtyDaysAgo] }, "$cost", 0],
              },
            },
          },
        },
      ]).exec(),
      TelnyxCallModel.aggregate([
        { $match: { ownPhoneDigits: { $ne: null } } },
        {
          $group: {
            _id: "$ownPhoneDigits",
            callsTotal: { $sum: 1 },
            calls30d: {
              $sum: {
                $cond: [{ $gte: ["$startedAt", thirtyDaysAgo] }, 1, 0],
              },
            },
            cost30d: {
              $sum: {
                $cond: [{ $gte: ["$startedAt", thirtyDaysAgo] }, "$cost", 0],
              },
            },
          },
        },
      ]).exec(),
    ]);

  const rules =
    Array.isArray(settings.productRules) && settings.productRules.length > 0
      ? settings.productRules
      : DEFAULT_PRODUCT_RULES;

  const campaignNameMap = new Map(
    campaigns.map((c) => [c.campaignId, c.campaignName])
  );
  const msgStatMap = new Map<
    string,
    {
      outboundTotal: number;
      inboundTotal: number;
      outbound30d: number;
      inbound30d: number;
      cost30d: number;
    }
  >();
  for (const m of msgStats) {
    msgStatMap.set(String(m._id), m);
  }
  const callStatMap = new Map<
    string,
    { callsTotal: number; calls30d: number; cost30d: number }
  >();
  for (const c of callStats) {
    callStatMap.set(String(c._id), c);
  }

  const rows: TelnyxNumberRow[] = [];
  const releasedRows: ReleasedNumberRow[] = [];

  const byProduct: Record<string, number> = {};
  const byCampaign: Record<string, number> = {};
  const byTag: Record<string, number> = {};
  const productAccumMap = new Map<
    string,
    {
      summary: ProductProjectSummary;
      tagCounts: Map<string, number>;
    }
  >();
  let used = 0;
  let available = 0;
  let idle_30d = 0;
  let protectedCount = 0;
  let voiceForwarding = 0;
  let cnamEnabled = 0;
  let used_24h = 0;
  let used_7d = 0;
  let used_30d = 0;
  let idle_30d_plus = 0;
  let never = 0;
  let untaggedCount = 0;
  let notedCount = 0;
  let unnotedCount = 0;
  let estimatedMonthlyCost = 0;

  for (const doc of numberDocs) {
    if (doc.lifecycleStatus === "released") {
      releasedRows.push({
        phoneDigits: doc.phoneDigits,
        phoneNumber: doc.phoneNumber,
        releasedAt: doc.releasedAt ? new Date(doc.releasedAt).toISOString() : null,
        releasedByEmail: doc.releasedByEmail ?? null,
        releaseReason: doc.releaseReason ?? null,
        snapshot: (doc.releaseSnapshot as NumberReleaseSnapshot) ?? null,
      });
      continue;
    }

    const autoProduct = classifyProduct(
      {
        webhookUrl: doc.webhookUrl,
        profileName: doc.profileName,
        connectionName: doc.connectionName,
        tags: [...(doc.telnyxTags ?? []), ...(doc.customTags ?? [])],
        customerReference: doc.customerReference,
      },
      rules
    );
    const product = doc.productOverride?.trim() || autoProduct;

    const activityBucket = resolveActivityBucket(doc.lastUsedAt);
    const usageStatus = resolveNumberUsageStatus({
      override: doc.usageStatusOverride,
      webhookUrl: doc.webhookUrl,
      messagingProfileId: doc.messagingProfileId,
      campaignId: doc.campaignId,
      connectionId: doc.connectionId,
      connectionName: doc.connectionName,
      voiceForwardingEnabled: doc.voiceForwardingEnabled,
      voiceForwardsTo: doc.voiceForwardsTo,
      productOverride: doc.productOverride,
      assignedOwnerLabel: doc.assignedOwnerLabel,
      purposeNote: doc.purposeNote,
      purchasedAt: doc.purchasedAt,
      lastUsedAt: doc.lastUsedAt,
    });

    const locked = isNumberProtected({
      doNotRelease: doc.doNotRelease,
      telnyxTags: doc.telnyxTags,
      customTags: doc.customTags,
    });

    if (usageStatus === "used") used += 1;
    else if (usageStatus === "available") available += 1;
    else idle_30d += 1;

    if (locked) protectedCount += 1;
    if (doc.voiceForwardingEnabled && doc.voiceForwardsTo) voiceForwarding += 1;
    if (doc.cnamListingEnabled) cnamEnabled += 1;

    if (activityBucket === "used_24h") used_24h += 1;
    else if (activityBucket === "used_7d") used_7d += 1;
    else if (activityBucket === "used_30d") used_30d += 1;
    else if (activityBucket === "idle_30d_plus") idle_30d_plus += 1;
    else never += 1;

    const fallbackCb = buildFallbackNumberCostBreakdown({
      monthlyCost: doc.monthlyCost,
      phoneNumberType: doc.phoneNumberType,
      messagingProfileId: doc.messagingProfileId,
      voiceForwardingEnabled: doc.voiceForwardingEnabled,
      voiceForwardsTo: doc.voiceForwardsTo,
      cnamListingEnabled: doc.cnamListingEnabled,
    });
    const costBreakdown = doc.costBreakdown ?? fallbackCb;
    const effectiveMonthlyMrc = round2(
      costBreakdown.totalMrc > 0
        ? costBreakdown.totalMrc
        : Number(doc.monthlyCost ?? 1.0)
    );

    byProduct[product] = (byProduct[product] || 0) + 1;
    if (doc.campaignId) {
      byCampaign[doc.campaignId] = (byCampaign[doc.campaignId] || 0) + 1;
    }
    estimatedMonthlyCost += effectiveMonthlyMrc;

    const ms = msgStatMap.get(doc.phoneDigits);
    const cs = callStatMap.get(doc.phoneDigits);
    const rowCost30d = Number(
      ((ms?.cost30d ?? 0) + (cs?.cost30d ?? 0)).toFixed(4)
    );
    const displayTags = getMergedDisplayTags(doc.telnyxTags, doc.customTags);
    const hasNote = Boolean(
      doc.purposeNote?.trim() || doc.assignedOwnerLabel?.trim()
    );

    if (displayTags.length === 0) {
      untaggedCount += 1;
    } else {
      for (const tg of displayTags) {
        byTag[tg] = (byTag[tg] || 0) + 1;
      }
    }
    if (hasNote) notedCount += 1;
    else unnotedCount += 1;

    let prodAcc = productAccumMap.get(product);
    if (!prodAcc) {
      prodAcc = {
        summary: {
          product,
          total: 0,
          used: 0,
          available: 0,
          idle_30d: 0,
          protectedCount: 0,
          monthlyMrc: 0,
          cost30d: 0,
          outbound30d: 0,
          inbound30d: 0,
          calls30d: 0,
          taggedCount: 0,
          notedCount: 0,
          topTags: [],
        },
        tagCounts: new Map<string, number>(),
      };
      productAccumMap.set(product, prodAcc);
    }
    prodAcc.summary.total += 1;
    if (usageStatus === "used") prodAcc.summary.used += 1;
    else if (usageStatus === "available") prodAcc.summary.available += 1;
    else prodAcc.summary.idle_30d += 1;
    if (locked) prodAcc.summary.protectedCount += 1;
    prodAcc.summary.monthlyMrc = round2(
      prodAcc.summary.monthlyMrc + effectiveMonthlyMrc
    );
    prodAcc.summary.cost30d = round4(prodAcc.summary.cost30d + rowCost30d);
    prodAcc.summary.outbound30d += ms?.outbound30d ?? 0;
    prodAcc.summary.inbound30d += ms?.inbound30d ?? 0;
    prodAcc.summary.calls30d += cs?.calls30d ?? 0;
    if (displayTags.length > 0) prodAcc.summary.taggedCount += 1;
    if (hasNote) prodAcc.summary.notedCount += 1;
    for (const tg of displayTags) {
      prodAcc.tagCounts.set(tg, (prodAcc.tagCounts.get(tg) ?? 0) + 1);
    }

    rows.push({
      phoneDigits: doc.phoneDigits,
      phoneNumber: doc.phoneNumber,
      telnyxPhoneId: doc.telnyxPhoneId ?? null,
      status: doc.status ?? null,
      phoneNumberType: doc.phoneNumberType ?? null,
      purchasedAt: doc.purchasedAt ? new Date(doc.purchasedAt).toISOString() : null,
      monthlyCost: effectiveMonthlyMrc,
      costBreakdown,
      messagingProfileId: doc.messagingProfileId ?? null,
      profileName: doc.profileName ?? null,
      profileEnabled: doc.profileEnabled ?? null,
      webhookUrl: doc.webhookUrl ?? null,
      webhookFailoverUrl: doc.webhookFailoverUrl ?? null,
      autoProduct,
      productOverride: doc.productOverride ?? null,
      product,
      usageStatus,
      usageStatusOverride: doc.usageStatusOverride ?? null,
      activityBucket,
      campaignId: doc.campaignId ?? null,
      campaignName: doc.campaignId
        ? campaignNameMap.get(doc.campaignId) ?? null
        : null,
      campaignAssignmentStatus: doc.campaignAssignmentStatus ?? null,
      tmobileStatus: doc.tmobileStatus ?? null,
      attStatus: doc.attStatus ?? null,
      voiceForwardingEnabled: Boolean(doc.voiceForwardingEnabled),
      voiceForwardsTo: doc.voiceForwardsTo ?? null,
      voiceForwardingType: doc.voiceForwardingType ?? null,
      cnamListingEnabled: Boolean(doc.cnamListingEnabled),
      cnamListingDetails: doc.cnamListingDetails ?? null,
      connectionId: doc.connectionId ?? null,
      connectionName: doc.connectionName ?? null,
      telnyxTags: doc.telnyxTags ?? [],
      customTags: doc.customTags ?? [],
      customerReference: doc.customerReference ?? null,
      purposeNote: doc.purposeNote ?? null,
      assignedOwnerLabel: doc.assignedOwnerLabel ?? null,
      doNotRelease: locked,
      lastUsedAt: doc.lastUsedAt ? new Date(doc.lastUsedAt).toISOString() : null,
      lastUsedChannel: doc.lastUsedChannel ?? null,
      lastInbound: doc.lastInbound ?? null,
      lastOutbound: doc.lastOutbound ?? null,
      lastVoice: doc.lastVoice ?? null,
      outboundCountTotal: ms?.outboundTotal ?? 0,
      inboundCountTotal: ms?.inboundTotal ?? 0,
      callCountTotal: cs?.callsTotal ?? 0,
      outboundCount30d: ms?.outbound30d ?? 0,
      inboundCount30d: ms?.inbound30d ?? 0,
      callCount30d: cs?.calls30d ?? 0,
      cost30d: rowCost30d,
      liveHydratedAt: doc.liveHydratedAt
        ? new Date(doc.liveHydratedAt).toISOString()
        : null,
    });
  }

  const productSummaries: ProductProjectSummary[] = [
    ...productAccumMap.values(),
  ]
    .map(({ summary: s, tagCounts }) => ({
      ...s,
      topTags: [...tagCounts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 4)
        .map(([tg]) => tg),
    }))
    .sort(
      (a, b) => b.total - a.total || a.product.localeCompare(b.product)
    );

  const knownProducts = [
    ...new Set(
      [
        ...rules.map((r) => r.productName.trim()),
        ...((settings.customProducts ?? []).map((p) => String(p).trim())),
        ...Object.keys(byProduct),
      ].filter(Boolean)
    ),
  ].sort((a, b) => a.localeCompare(b));

  releasedRows.sort((a, b) =>
    String(b.releasedAt ?? "").localeCompare(String(a.releasedAt ?? ""))
  );

  return {
    summary: {
      total: rows.length,
      used,
      available,
      idle_30d,
      protected: protectedCount,
      voiceForwarding,
      cnamEnabled,
      used_24h,
      used_7d,
      used_30d,
      idle_30d_plus,
      never,
      releasedCount: releasedRows.length,
      estimatedMonthlyCost: Number(estimatedMonthlyCost.toFixed(2)),
      byProduct,
      byCampaign,
      byTag,
      untaggedCount,
      notedCount,
      unnotedCount,
      knownProducts,
      productSummaries,
    },
    rows,
    releasedRows,
  };
}

export async function hydrateNumbersLiveBatch(params: {
  phoneNumbers: string[];
  perNumberLimit?: number;
}): Promise<{ hydratedDigits: string[] }> {
  await connectToDatabase();
  const perNumberLimit = Math.min(25, Math.max(1, params.perNumberLimit ?? 3));

  const targets: Array<{ e164: string; digits: string }> = [];
  const seen = new Set<string>();
  for (const raw of params.phoneNumbers) {
    const e164 = toE164(raw);
    const digits = canonicalPhoneDigits(e164);
    if (!e164 || !digits || seen.has(digits)) continue;
    seen.add(digits);
    targets.push({ e164, digits });
    if (targets.length >= 20) break;
  }

  if (targets.length === 0) return { hydratedDigits: [] };

  const uuidsToHydrate: string[] = [];
  let cursor = 0;
  const workers = Array.from(
    { length: Math.min(4, targets.length) },
    async () => {
      while (cursor < targets.length) {
        const t = targets[cursor++];
        const [inMdrs, outMdrs, inCdrs, outCdrs] = await Promise.all([
          telnyxClient.searchMdrs({ cld: t.e164, pageSize: perNumberLimit }),
          telnyxClient.searchMdrs({ cli: t.e164, pageSize: perNumberLimit }),
          telnyxClient.searchVoiceCdrs({ cld: t.e164, pageSize: perNumberLimit }),
          telnyxClient.searchVoiceCdrs({ cli: t.e164, pageSize: perNumberLimit }),
        ]);

        const msgOps: any[] = [];
        for (const m of [...inMdrs, ...outMdrs]) {
          const sentAt = m.created_at ? new Date(m.created_at) : new Date();
          if (Number.isNaN(sentAt.getTime())) continue;
          const dir: "inbound" | "outbound" =
            canonicalPhoneDigits(m.cli) === t.digits ? "outbound" : "inbound";
          const counterparty =
            dir === "outbound" ? toE164(m.cld) ?? m.cld : toE164(m.cli) ?? m.cli;
          const ageMs = Date.now() - sentAt.getTime();
          if (ageMs <= TEN_DAYS_MS) uuidsToHydrate.push(m.uuid);

          msgOps.push({
            updateOne: {
              filter: { messageUuid: m.uuid },
              update: {
                $set: {
                  direction: dir,
                  messageType: m.message_type || "SMS",
                  from: toE164(m.cli) ?? m.cli,
                  to: toE164(m.cld) ?? m.cld,
                  ownPhoneNumber: t.e164,
                  ownPhoneDigits: t.digits,
                  counterpartyPhone: counterparty,
                  ...(m.profile_id ? { messagingProfileId: m.profile_id } : {}),
                  deliveryStatus: m.delivery_status || "unknown",
                  carrier: m.carrier,
                  parts: m.parts || 1,
                  cost: m.cost || 0,
                  currency: m.currency || "USD",
                  ...(m.errors ? { errorDetail: m.errors } : {}),
                  sentAt,
                  completedAt: m.completed_at ? new Date(m.completed_at) : null,
                },
                $setOnInsert: {
                  messageUuid: m.uuid,
                  text: null,
                  textStatus: ageMs > TEN_DAYS_MS ? "expired_10d" : "not_loaded",
                  source: "mdr_sync",
                },
              },
              upsert: true,
            },
          });
        }
        if (msgOps.length > 0) {
          await TelnyxMessageModel.bulkWrite(msgOps);
        }

        const callOps: any[] = [];
        for (const c of [...inCdrs, ...outCdrs]) {
          const startedAt = new Date(c.started_at);
          if (Number.isNaN(startedAt.getTime())) continue;
          const dir: "inbound" | "outbound" =
            canonicalPhoneDigits(c.cli) === t.digits ? "outbound" : "inbound";
          const counterparty =
            dir === "outbound" ? toE164(c.cld) ?? c.cld : toE164(c.cli) ?? c.cli;

          callOps.push({
            updateOne: {
              filter: { callRecordId: c.id },
              update: {
                $set: {
                  callRecordId: c.id,
                  recordType: c.record_type,
                  direction: dir,
                  from: toE164(c.cli) ?? c.cli,
                  to: toE164(c.cld) ?? c.cld,
                  ownPhoneNumber: t.e164,
                  ownPhoneDigits: t.digits,
                  counterpartyPhone: counterparty,
                  durationSec: c.duration_sec,
                  billedSec: c.billed_sec,
                  status: c.status,
                  cost: c.cost,
                  currency: c.currency,
                  startedAt,
                  answeredAt: c.answered_at ? new Date(c.answered_at) : null,
                  finishedAt: c.finished_at ? new Date(c.finished_at) : null,
                },
              },
              upsert: true,
            },
          });
        }
        if (callOps.length > 0) {
          await TelnyxCallModel.bulkWrite(callOps);
        }

        await TelnyxNumberModel.updateOne(
          { phoneDigits: t.digits },
          { $set: { liveHydratedAt: new Date() } }
        ).exec();
      }
    }
  );

  await Promise.all(workers);

  if (uuidsToHydrate.length > 0) {
    await hydrateMessageBodies(uuidsToHydrate, 5);
  }

  const hydratedDigits = targets.map((t) => t.digits);
  await recomputeNumberActivityPointers(hydratedDigits);
  return { hydratedDigits };
}

export async function getPhoneNumberFullDetails(phoneRaw: string): Promise<{
  row: TelnyxNumberRow | null;
  messages: TelnyxMessageRow[];
  calls: TelnyxCallRow[];
}> {
  const e164 = toE164(phoneRaw);
  const digits = canonicalPhoneDigits(e164);
  if (!e164 || !digits) {
    throw new Error("Invalid phone number");
  }

  await hydrateNumbersLiveBatch({
    phoneNumbers: [e164],
    perNumberLimit: 25,
  });

  const [inventory, msgs, calls] = await Promise.all([
    listPhoneNumbersInventory(),
    TelnyxMessageModel.find({ ownPhoneDigits: digits })
      .sort({ sentAt: -1 })
      .limit(100)
      .lean()
      .exec(),
    TelnyxCallModel.find({ ownPhoneDigits: digits })
      .sort({ startedAt: -1 })
      .limit(50)
      .lean()
      .exec(),
  ]);

  const row = inventory.rows.find((r) => r.phoneDigits === digits) ?? null;
  const product = row?.product ?? "Unassigned";

  return {
    row,
    messages: msgs.map((m) => ({
      messageUuid: m.messageUuid,
      direction: m.direction,
      messageType: m.messageType,
      from: m.from,
      to: m.to,
      ownPhoneNumber: m.ownPhoneNumber,
      ownPhoneDigits: m.ownPhoneDigits,
      counterpartyPhone: m.counterpartyPhone,
      product,
      campaignId: row?.campaignId ?? null,
      messagingProfileId: m.messagingProfileId,
      profileName: row?.profileName ?? null,
      text: m.text,
      textStatus: m.textStatus,
      deliveryStatus: m.deliveryStatus,
      carrier: m.carrier,
      parts: m.parts,
      encoding: m.encoding,
      cost: m.cost,
      currency: m.currency,
      errorCode: m.errorCode,
      errorTitle: m.errorTitle,
      errorDetail: m.errorDetail,
      source: m.source,
      sentAt: new Date(m.sentAt).toISOString(),
      completedAt: m.completedAt ? new Date(m.completedAt).toISOString() : null,
    })),
    calls: calls.map((c) => ({
      callRecordId: c.callRecordId,
      recordType: c.recordType,
      direction: c.direction,
      from: c.from,
      to: c.to,
      ownPhoneNumber: c.ownPhoneNumber,
      ownPhoneDigits: c.ownPhoneDigits,
      counterpartyPhone: c.counterpartyPhone,
      product,
      durationSec: c.durationSec,
      billedSec: c.billedSec,
      status: c.status,
      cost: c.cost,
      currency: c.currency,
      startedAt: new Date(c.startedAt).toISOString(),
      answeredAt: c.answeredAt ? new Date(c.answeredAt).toISOString() : null,
      finishedAt: c.finishedAt ? new Date(c.finishedAt).toISOString() : null,
    })),
  };
}

export async function updatePhoneNumberConfiguration(
  phoneRaw: string,
  payload: {
    purposeNote?: string | null;
    assignedOwnerLabel?: string | null;
    productOverride?: string | null;
    usageStatusOverride?: "used" | "available" | null;
    customTags?: string[];
    doNotRelease?: boolean;
    messagingProfileId?: string | null;
    campaignId?: string | null;
    voiceForwardingEnabled?: boolean;
    voiceForwardsTo?: string | null;
    cnamListingEnabled?: boolean;
    cnamListingDetails?: string | null;
  }
) {
  await connectToDatabase();
  const e164 = toE164(phoneRaw);
  const digits = canonicalPhoneDigits(e164);
  if (!e164 || !digits) throw new Error("Invalid phone number");

  const existing = await TelnyxNumberModel.findOne({ phoneDigits: digits })
    .lean()
    .exec();
  if (!existing) throw new Error(`Phone number ${e164} not found in inventory`);

  const clean = (v: string | null | undefined, max: number) => {
    if (v == null) return null;
    const t = String(v).trim();
    return t ? t.slice(0, max) : null;
  };

  const purposeNote =
    payload.purposeNote !== undefined
      ? clean(payload.purposeNote, 500)
      : existing.purposeNote;
  const assignedOwnerLabel =
    payload.assignedOwnerLabel !== undefined
      ? clean(payload.assignedOwnerLabel, 120)
      : existing.assignedOwnerLabel;
  const productOverride =
    payload.productOverride !== undefined
      ? clean(payload.productOverride, 80)
      : existing.productOverride;
  const usageStatusOverride =
    payload.usageStatusOverride !== undefined
      ? payload.usageStatusOverride
      : existing.usageStatusOverride;
  const customTags =
    payload.customTags !== undefined
      ? [
          ...new Set(
            payload.customTags
              .map((t) => normalizeTagValue(t))
              .filter(Boolean)
          ),
        ].slice(0, 15)
      : existing.customTags ?? [];
  const doNotRelease =
    typeof payload.doNotRelease === "boolean"
      ? payload.doNotRelease
      : existing.doNotRelease;

  const warnings: string[] = [];

  // 1. Update Messaging Profile on Telnyx if changed
  let nextProfileId = existing.messagingProfileId;
  let nextProfileName = existing.profileName;
  let nextWebhookUrl = existing.webhookUrl;
  if (
    payload.messagingProfileId !== undefined &&
    payload.messagingProfileId !== existing.messagingProfileId &&
    existing.telnyxPhoneId
  ) {
    nextProfileId = payload.messagingProfileId?.trim() || null;
    await telnyxClient.updatePhoneNumber(existing.telnyxPhoneId, {
      messaging_profile_id: nextProfileId || "",
    });
    if (nextProfileId) {
      const prof = await TelnyxProfileModel.findOne({
        profileId: nextProfileId,
      })
        .lean()
        .exec();
      nextProfileName = prof?.name ?? null;
      nextWebhookUrl = prof?.webhookUrl ?? null;
    } else {
      nextProfileName = null;
      nextWebhookUrl = null;
    }
  }

  // 2. Update Voice Call Forwarding / CNAM Listing on Telnyx if changed
  let nextVoiceEnabled = existing.voiceForwardingEnabled;
  let nextVoiceTo = existing.voiceForwardsTo;
  let nextCnamEnabled = Boolean(existing.cnamListingEnabled);
  let nextCnamDetails = existing.cnamListingDetails ?? null;

  const voiceForwardingChanged =
    payload.voiceForwardingEnabled !== undefined ||
    payload.voiceForwardsTo !== undefined;
  const cnamChanged =
    payload.cnamListingEnabled !== undefined ||
    payload.cnamListingDetails !== undefined;

  if ((voiceForwardingChanged || cnamChanged) && existing.telnyxPhoneId) {
    if (voiceForwardingChanged) {
      nextVoiceEnabled =
        payload.voiceForwardingEnabled ?? existing.voiceForwardingEnabled;
      nextVoiceTo =
        payload.voiceForwardsTo !== undefined
          ? toE164(payload.voiceForwardsTo) ?? clean(payload.voiceForwardsTo, 32)
          : existing.voiceForwardsTo;

      if (nextVoiceEnabled && !nextVoiceTo) {
        throw new Error(
          "Forward-to phone number is required to enable call forwarding"
        );
      }
    }
    if (cnamChanged) {
      nextCnamEnabled =
        payload.cnamListingEnabled ?? Boolean(existing.cnamListingEnabled);
      nextCnamDetails =
        payload.cnamListingDetails !== undefined
          ? clean(payload.cnamListingDetails, 15)
          : existing.cnamListingDetails ?? null;
    }

    await telnyxClient.updateVoiceSettings(existing.telnyxPhoneId, {
      ...(voiceForwardingChanged
        ? { enabled: nextVoiceEnabled, forwardsTo: nextVoiceTo }
        : {}),
      ...(cnamChanged
        ? {
            cnamListingEnabled: nextCnamEnabled,
            cnamListingDetails: nextCnamDetails,
          }
        : {}),
    });
  }

  // 3. Update 10DLC Campaign link on Telnyx if changed
  let nextCampaignId = existing.campaignId;
  if (
    payload.campaignId !== undefined &&
    payload.campaignId !== existing.campaignId
  ) {
    const requestedCamp = payload.campaignId?.trim() || null;
    if (!requestedCamp && existing.campaignId) {
      await telnyxClient.unassignPhoneNumberFromCampaign(e164);
      await TelnyxCampaignModel.updateOne(
        { campaignId: existing.campaignId },
        {
          $pull: { assignedNumbers: e164 },
        }
      ).exec();
      nextCampaignId = null;
    } else if (requestedCamp) {
      await telnyxClient.assignPhoneNumberToCampaign({
        phoneNumber: e164,
        campaignId: requestedCamp,
        messagingProfileId: nextProfileId,
      });
      await TelnyxCampaignModel.updateOne(
        { campaignId: requestedCamp },
        {
          $addToSet: { assignedNumbers: e164 },
        }
      ).exec();
      nextCampaignId = requestedCamp;
    }
  }

  // 4. Sync tags & customer_reference to Telnyx
  const syncedTags = customTags.filter(
    (t) => t.toLowerCase() !== "protected" && t.toLowerCase() !== "do-not-release"
  );
  if (doNotRelease) syncedTags.unshift("protected");
  const customerRef = [productOverride, assignedOwnerLabel, purposeNote]
    .filter(Boolean)
    .join(" | ")
    .slice(0, 120);

  const tagSync = await telnyxClient.updatePhoneNumbersJob({
    phoneNumbers: [e164],
    tags: syncedTags,
    customerReference: customerRef,
  });
  if (!tagSync.synced && tagSync.warning) {
    warnings.push(tagSync.warning);
  }

  const prevCb =
    existing.costBreakdown ??
    buildFallbackNumberCostBreakdown({
      monthlyCost: existing.monthlyCost,
      phoneNumberType: existing.phoneNumberType,
      messagingProfileId: existing.messagingProfileId,
      voiceForwardingEnabled: existing.voiceForwardingEnabled,
      voiceForwardsTo: existing.voiceForwardsTo,
      cnamListingEnabled: existing.cnamListingEnabled,
    });
  const nextCb = {
    ...prevCb,
    smsMrc: nextProfileId ? (prevCb.smsMrc > 0 ? prevCb.smsMrc : 0.1) : 0,
    callForwardingMrc:
      nextVoiceEnabled && nextVoiceTo
        ? prevCb.callForwardingMrc > 0
          ? prevCb.callForwardingMrc
          : 0.2
        : 0,
    cnamMrc: nextCnamEnabled
      ? prevCb.cnamMrc > 0
        ? prevCb.cnamMrc
        : 0.4
      : 0,
    totalMrc: 0,
  };
  nextCb.totalMrc = round4(
    nextCb.baseDidMrc +
      nextCb.smsMrc +
      nextCb.callForwardingMrc +
      nextCb.cnamMrc +
      nextCb.otherMrc
  );

  await TelnyxNumberModel.updateOne(
    { phoneDigits: digits },
    {
      $set: {
        purposeNote,
        assignedOwnerLabel,
        productOverride,
        usageStatusOverride,
        customTags,
        ...(payload.customTags !== undefined ? { telnyxTags: syncedTags } : {}),
        doNotRelease,
        messagingProfileId: nextProfileId,
        profileName: nextProfileName,
        webhookUrl: nextWebhookUrl,
        campaignId: nextCampaignId,
        voiceForwardingEnabled: nextVoiceEnabled,
        voiceForwardsTo: nextVoiceTo,
        cnamListingEnabled: nextCnamEnabled,
        cnamListingDetails: nextCnamDetails,
        costBreakdown: nextCb,
        monthlyCost: round2(nextCb.totalMrc),
        customerReference: customerRef || existing.customerReference,
      },
    }
  ).exec();

  if (productOverride) {
    await PortalSettingsModel.updateOne(
      { key: "global" },
      { $addToSet: { customProducts: productOverride } },
      { upsert: true }
    ).exec();
  }

  return {
    phoneNumber: e164,
    telnyxSynced: tagSync.synced,
    warnings,
  };
}

export interface BulkMarkNumbersInput {
  phoneNumbers: string[];
  productOverride?: string | null;
  clearProductOverride?: boolean;
  assignedOwnerLabel?: string | null;
  clearAssignedOwner?: boolean;
  purposeNote?: string | null;
  clearPurposeNote?: boolean;
  addTags?: string[];
  removeTags?: string[];
  usageStatusOverride?: "used" | "available" | "auto";
  doNotRelease?: boolean;
}

export async function bulkUpdateNumbersGovernance(
  params: BulkMarkNumbersInput
): Promise<{
  updatedCount: number;
  phoneNumbers: string[];
  warnings: string[];
}> {
  await connectToDatabase();

  const targets: Array<{ e164: string; digits: string }> = [];
  const seen = new Set<string>();
  for (const raw of params.phoneNumbers ?? []) {
    const e164 = toE164(raw);
    const digits = canonicalPhoneDigits(e164);
    if (!e164 || !digits || seen.has(digits)) continue;
    seen.add(digits);
    targets.push({ e164, digits });
  }

  if (targets.length === 0) {
    throw new Error("Select at least one valid phone number to mark.");
  }

  const clean = (v: string | null | undefined, max: number) => {
    if (v == null) return null;
    const t = String(v).trim();
    return t ? t.slice(0, max) : null;
  };

  const docs = await TelnyxNumberModel.find({
    phoneDigits: { $in: targets.map((t) => t.digits) },
  })
    .lean()
    .exec();

  if (docs.length === 0) {
    throw new Error("No matching phone numbers found in synced inventory.");
  }

  const addTagsNorm = [
    ...new Set((params.addTags ?? []).map((t) => normalizeTagValue(t)).filter(Boolean)),
  ];
  const removeTagsLower = new Set(
    (params.removeTags ?? [])
      .map((t) => normalizeTagValue(t).toLowerCase())
      .filter(Boolean)
  );

  const dbOps: any[] = [];
  const telnyxBatchGroups = new Map<
    string,
    { tags: string[]; customerReference: string; phoneNumbers: string[] }
  >();
  const updatedPhones: string[] = [];

  const nextSharedProductOverride = params.clearProductOverride
    ? null
    : params.productOverride !== undefined
      ? clean(params.productOverride, 80)
      : undefined;

  for (const doc of docs) {
    const productOverride =
      nextSharedProductOverride !== undefined
        ? nextSharedProductOverride
        : doc.productOverride ?? null;

    const assignedOwnerLabel = params.clearAssignedOwner
      ? null
      : params.assignedOwnerLabel !== undefined
        ? clean(params.assignedOwnerLabel, 120)
        : doc.assignedOwnerLabel ?? null;

    const purposeNote = params.clearPurposeNote
      ? null
      : params.purposeNote !== undefined
        ? clean(params.purposeNote, 500)
        : doc.purposeNote ?? null;

    const usageStatusOverride =
      params.usageStatusOverride === "auto"
        ? null
        : params.usageStatusOverride === "used" ||
            params.usageStatusOverride === "available"
          ? params.usageStatusOverride
          : doc.usageStatusOverride ?? null;

    const doNotRelease =
      typeof params.doNotRelease === "boolean"
        ? params.doNotRelease
        : Boolean(doc.doNotRelease);

    const baseTags = getMergedDisplayTags(doc.telnyxTags, doc.customTags).filter(
      (t) => !removeTagsLower.has(t.toLowerCase())
    );
    const seenLower = new Set(baseTags.map((t) => t.toLowerCase()));
    for (const tg of addTagsNorm) {
      if (!seenLower.has(tg.toLowerCase())) {
        seenLower.add(tg.toLowerCase());
        baseTags.push(tg);
      }
    }
    const customTags = baseTags.slice(0, 15);
    const syncedTags = [...customTags];
    if (doNotRelease) syncedTags.unshift("protected");

    const customerRef = [productOverride, assignedOwnerLabel, purposeNote]
      .filter(Boolean)
      .join(" | ")
      .slice(0, 120);

    dbOps.push({
      updateOne: {
        filter: { phoneDigits: doc.phoneDigits },
        update: {
          $set: {
            productOverride,
            assignedOwnerLabel,
            purposeNote,
            usageStatusOverride,
            doNotRelease,
            customTags,
            telnyxTags: syncedTags,
            customerReference: customerRef || doc.customerReference || null,
          },
        },
      },
    });

    updatedPhones.push(doc.phoneNumber);
    const groupKey = JSON.stringify({ syncedTags, customerRef });
    const grp = telnyxBatchGroups.get(groupKey) ?? {
      tags: syncedTags,
      customerReference: customerRef,
      phoneNumbers: [],
    };
    grp.phoneNumbers.push(doc.phoneNumber);
    telnyxBatchGroups.set(groupKey, grp);
  }

  await TelnyxNumberModel.bulkWrite(dbOps);

  if (nextSharedProductOverride) {
    await PortalSettingsModel.updateOne(
      { key: "global" },
      { $addToSet: { customProducts: nextSharedProductOverride } },
      { upsert: true }
    ).exec();
  }

  // Best-effort sync to Telnyx in chunks of 25 with concurrency 3
  const warnings: string[] = [];
  const jobs: Array<{
    phoneNumbers: string[];
    tags: string[];
    customerReference: string;
  }> = [];
  for (const grp of telnyxBatchGroups.values()) {
    for (let i = 0; i < grp.phoneNumbers.length; i += 25) {
      jobs.push({
        phoneNumbers: grp.phoneNumbers.slice(i, i + 25),
        tags: grp.tags,
        customerReference: grp.customerReference,
      });
    }
  }

  let jobIdx = 0;
  const workers = Array.from(
    { length: Math.min(3, jobs.length) },
    async () => {
      while (jobIdx < jobs.length) {
        const j = jobs[jobIdx++];
        const res = await telnyxClient.updatePhoneNumbersJob(j);
        if (!res.synced && res.warning && warnings.length < 3) {
          warnings.push(res.warning);
        }
      }
    }
  );
  await Promise.all(workers);

  return {
    updatedCount: updatedPhones.length,
    phoneNumbers: updatedPhones,
    warnings,
  };
}

export async function purchaseNewNumbers(params: {
  phoneNumbers: string[];
  messagingProfileId?: string | null;
  campaignId?: string | null;
  voiceForwardsTo?: string | null;
  assignedOwnerLabel?: string | null;
  purposeNote?: string | null;
  productOverride?: string | null;
}) {
  await connectToDatabase();
  const normalized = params.phoneNumbers
    .map((p) => toE164(p))
    .filter((p): p is string => Boolean(p));

  if (normalized.length === 0) {
    throw new Error("Select at least one valid phone number to purchase.");
  }

  const customerRef = [
    params.productOverride,
    params.assignedOwnerLabel,
    params.purposeNote,
  ]
    .filter(Boolean)
    .join(" | ")
    .slice(0, 120);

  const order = await telnyxClient.createNumberOrder({
    phoneNumbers: normalized,
    messagingProfileId: params.messagingProfileId,
    customerReference: customerRef || undefined,
  });

  // Pre-seed governance metadata on TelnyxNumberModel and run quick sync
  for (const e164 of normalized) {
    const digits = canonicalPhoneDigits(e164);
    await TelnyxNumberModel.updateOne(
      { phoneDigits: digits },
      {
        $set: {
          phoneDigits: digits,
          phoneNumber: e164,
          status: "purchase_pending",
          messagingProfileId: params.messagingProfileId ?? null,
          campaignId: params.campaignId ?? null,
          assignedOwnerLabel: params.assignedOwnerLabel?.trim() || null,
          purposeNote: params.purposeNote?.trim() || null,
          productOverride: params.productOverride?.trim() || null,
          voiceForwardingEnabled: Boolean(params.voiceForwardsTo?.trim()),
          voiceForwardsTo: toE164(params.voiceForwardsTo) ?? null,
          lifecycleStatus: "live",
          purchasedAt: new Date(),
        },
        $setOnInsert: {
          customTags: [],
          doNotRelease: false,
        },
      },
      { upsert: true }
    ).exec();
  }

  // Attempt immediate sync & optional campaign/voice configuration if provisioned immediately
  try {
    await runTelnyxSync({ mode: "quick" });
    for (const e164 of normalized) {
      const digits = canonicalPhoneDigits(e164);
      const doc = await TelnyxNumberModel.findOne({ phoneDigits: digits })
        .lean()
        .exec();
      if (params.campaignId?.trim()) {
        try {
          await telnyxClient.assignPhoneNumberToCampaign({
            phoneNumber: e164,
            campaignId: params.campaignId.trim(),
            messagingProfileId: params.messagingProfileId,
          });
        } catch {
          // Provisioning may still be pending; admin can link once active
        }
      }
      if (params.voiceForwardsTo?.trim() && doc?.telnyxPhoneId) {
        try {
          await telnyxClient.updateVoiceSettings(doc.telnyxPhoneId, {
            enabled: true,
            forwardsTo: toE164(params.voiceForwardsTo),
          });
        } catch {
          // Voice setting will apply after order completes
        }
      }
    }
  } catch {
    // Non-fatal post-order sync
  }

  return { order, phoneNumbers: normalized };
}

export async function releasePhoneNumbersSafe(params: {
  phoneNumbers: string[];
  reason: string;
  actorEmail: string;
}) {
  await connectToDatabase();
  const targets = [
    ...new Set(
      params.phoneNumbers
        .map((p) => toE164(p))
        .filter((p): p is string => Boolean(p))
    ),
  ].slice(0, 25);

  if (targets.length === 0) {
    throw new Error("At least one valid phone number is required.");
  }

  const results: Array<{
    phoneNumber: string;
    success: boolean;
    error?: string;
    warnings: string[];
  }> = [];

  for (const e164 of targets) {
    const digits = canonicalPhoneDigits(e164);
    const doc = await TelnyxNumberModel.findOne({ phoneDigits: digits })
      .lean()
      .exec();
    const warnings: string[] = [];

    if (!doc) {
      results.push({
        phoneNumber: e164,
        success: false,
        error: "Phone number not found in synced inventory",
        warnings,
      });
      continue;
    }

    if (
      isNumberProtected({
        doNotRelease: doc.doNotRelease,
        telnyxTags: doc.telnyxTags,
        customTags: doc.customTags,
      })
    ) {
      results.push({
        phoneNumber: e164,
        success: false,
        error:
          "Number is locked as Protected (Do Not Release). Unlock it first.",
        warnings,
      });
      continue;
    }

    if (!doc.telnyxPhoneId) {
      results.push({
        phoneNumber: e164,
        success: false,
        error: "Missing Telnyx phone ID — run Sync first.",
        warnings,
      });
      continue;
    }

    try {
      // 1. Unassign from 10DLC campaign first
      if (doc.campaignId) {
        try {
          await telnyxClient.unassignPhoneNumberFromCampaign(e164);
          await TelnyxCampaignModel.updateOne(
            { campaignId: doc.campaignId },
            { $pull: { assignedNumbers: e164 } }
          ).exec();
        } catch (campErr: any) {
          warnings.push(
            `Campaign unassign warning: ${campErr?.message || "unknown"}`
          );
        }
      }

      // 2. Release number on Telnyx
      await telnyxClient.releasePhoneNumber(doc.telnyxPhoneId);

      // 3. Archive snapshot in Released History
      const snapshot: NumberReleaseSnapshot = {
        product: doc.productOverride || doc.autoProduct || null,
        webhookUrl: doc.webhookUrl ?? null,
        messagingProfileId: doc.messagingProfileId ?? null,
        profileName: doc.profileName ?? null,
        campaignId: doc.campaignId ?? null,
        voiceForwardingEnabled: Boolean(doc.voiceForwardingEnabled),
        voiceForwardsTo: doc.voiceForwardsTo ?? null,
        connectionName: doc.connectionName ?? null,
        purposeNote: doc.purposeNote ?? null,
        assignedOwnerLabel: doc.assignedOwnerLabel ?? null,
        tags: [...new Set([...(doc.telnyxTags ?? []), ...(doc.customTags ?? [])])],
        lastUsedAt: doc.lastUsedAt
          ? new Date(doc.lastUsedAt).toISOString()
          : null,
        lastInbound: doc.lastInbound ?? null,
        lastOutbound: doc.lastOutbound ?? null,
        lastVoice: doc.lastVoice ?? null,
      };

      await TelnyxNumberModel.updateOne(
        { phoneDigits: digits },
        {
          $set: {
            lifecycleStatus: "released",
            releasedAt: new Date(),
            releasedByEmail: params.actorEmail,
            releaseReason: params.reason.trim(),
            releaseSnapshot: snapshot,
          },
        }
      ).exec();

      results.push({
        phoneNumber: e164,
        success: true,
        warnings,
      });
    } catch (err: any) {
      results.push({
        phoneNumber: e164,
        success: false,
        error: err?.message || "Failed to release number on Telnyx",
        warnings,
      });
    }
  }

  return { results };
}
