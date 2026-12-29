import "server-only";
import { connectToDatabase } from "@/lib/db/mongoose";
import { canonicalPhoneDigits, toE164 } from "@/lib/utils";
import {
  DEFAULT_PRODUCT_RULES,
  PortalSettingsModel,
  TelnyxCallModel,
  TelnyxCampaignModel,
  TelnyxMessageModel,
  TelnyxNumberModel,
  TelnyxProfileModel,
  TelnyxWebhookEventModel,
} from "@/models";
import { classifyProduct } from "@/server/telnyx/product-classifier";
import { telnyxClient } from "@/server/telnyx/telnyx-client";
import type {
  ProductClassificationRule,
  SmsTouchSnapshot,
  SyncStatusInfo,
  VoiceTouchSnapshot,
} from "@/types/telnyx";

const TEN_DAYS_MS = 10.5 * 24 * 60 * 60 * 1000;

let activeSyncPromise: Promise<SyncStatusInfo> | null = null;

export async function getOrCreatePortalSettings() {
  await connectToDatabase();
  let doc = await PortalSettingsModel.findOne({ key: "global" }).lean().exec();
  if (!doc) {
    const created = await PortalSettingsModel.create({
      key: "global",
      productRules: DEFAULT_PRODUCT_RULES,
    });
    doc = created.toObject();
  }
  return doc;
}

export async function getSyncStatus(): Promise<SyncStatusInfo> {
  await connectToDatabase();
  const [
    settings,
    liveNumbers,
    releasedNumbers,
    campaigns,
    profiles,
    messages,
    calls,
    webhookEvents,
  ] = await Promise.all([
    getOrCreatePortalSettings(),
    TelnyxNumberModel.countDocuments({ lifecycleStatus: "live" }),
    TelnyxNumberModel.countDocuments({ lifecycleStatus: "released" }),
    TelnyxCampaignModel.countDocuments({}),
    TelnyxProfileModel.countDocuments({}),
    TelnyxMessageModel.countDocuments({}),
    TelnyxCallModel.countDocuments({}),
    TelnyxWebhookEventModel.countDocuments({}),
  ]);

  return {
    lastFullSyncAt: settings.lastFullSyncAt
      ? new Date(settings.lastFullSyncAt).toISOString()
      : null,
    lastNumbersSyncAt: settings.lastNumbersSyncAt
      ? new Date(settings.lastNumbersSyncAt).toISOString()
      : null,
    lastCampaignsSyncAt: settings.lastCampaignsSyncAt
      ? new Date(settings.lastCampaignsSyncAt).toISOString()
      : null,
    lastMdrSyncAt: settings.lastMdrSyncAt
      ? new Date(settings.lastMdrSyncAt).toISOString()
      : null,
    lastCdrSyncAt: settings.lastCdrSyncAt
      ? new Date(settings.lastCdrSyncAt).toISOString()
      : null,
    lastBillingSyncAt: settings.lastBillingSyncAt
      ? new Date(settings.lastBillingSyncAt).toISOString()
      : null,
    syncInProgress: Boolean(activeSyncPromise || settings.syncInProgress),
    lastSyncError: settings.lastSyncError ?? null,
    counts: {
      liveNumbers,
      releasedNumbers,
      campaigns,
      profiles,
      messages,
      calls,
      webhookEvents,
    },
  };
}

export async function hydrateMessageBodies(
  uuids: string[],
  concurrency = 5
): Promise<void> {
  const uniqueIds = [...new Set(uuids.map((u) => u.trim()).filter(Boolean))];
  if (uniqueIds.length === 0) return;

  await connectToDatabase();
  const candidates = await TelnyxMessageModel.find({
    messageUuid: { $in: uniqueIds },
    textStatus: "not_loaded",
  })
    .select("messageUuid sentAt")
    .lean()
    .exec();

  if (candidates.length === 0) return;

  let cursor = 0;
  const now = Date.now();
  const workers = Array.from(
    { length: Math.min(concurrency, candidates.length) },
    async () => {
      while (cursor < candidates.length) {
        const item = candidates[cursor++];
        const sentMs = item.sentAt ? new Date(item.sentAt).getTime() : 0;
        if (sentMs > 0 && now - sentMs > TEN_DAYS_MS) {
          await TelnyxMessageModel.updateOne(
            { messageUuid: item.messageUuid },
            { $set: { textStatus: "expired_10d" } }
          ).exec();
          continue;
        }

        try {
          const live = await telnyxClient.retrieveMessage(item.messageUuid);
          if (!live?.data) {
            await TelnyxMessageModel.updateOne(
              { messageUuid: item.messageUuid },
              { $set: { textStatus: "expired_10d" } }
            ).exec();
            continue;
          }

          const d = live.data;
          const rawText =
            typeof d.text === "string"
              ? d.text
              : typeof d.original_text === "string"
                ? d.original_text
                : null;
          const mediaCount = Array.isArray(d.media) ? d.media.length : 0;
          const resolvedText =
            rawText && rawText.trim() !== ""
              ? rawText
              : mediaCount > 0
                ? `[MMS attachment: ${mediaCount} file(s)]`
                : null;

          const err0 = Array.isArray(d.errors) ? d.errors[0] : null;

          await TelnyxMessageModel.updateOne(
            { messageUuid: item.messageUuid },
            {
              $set: {
                text: resolvedText,
                textStatus: resolvedText
                  ? "available"
                  : rawText === ""
                    ? "redacted"
                    : "expired_10d",
                encoding: d.encoding ? String(d.encoding) : null,
                ...(err0?.code ? { errorCode: String(err0.code) } : {}),
                ...(err0?.title ? { errorTitle: String(err0.title) } : {}),
                ...(err0?.detail ? { errorDetail: String(err0.detail) } : {}),
                rawPayload: d,
              },
            }
          ).exec();
        } catch {
          // Leave not_loaded so a future sync can retry
        }
      }
    }
  );

  await Promise.all(workers);
}

export async function runTelnyxSync(options?: {
  mode?: "quick" | "full";
}): Promise<SyncStatusInfo> {
  if (activeSyncPromise) {
    return activeSyncPromise;
  }

  const mode = options?.mode ?? "quick";
  const maxMdrPages = mode === "full" ? 15 : 4;
  const maxCdrPages = mode === "full" ? 6 : 2;

  activeSyncPromise = (async () => {
    await connectToDatabase();
    const settings = await getOrCreatePortalSettings();
    const rules: ProductClassificationRule[] =
      Array.isArray(settings.productRules) && settings.productRules.length > 0
        ? settings.productRules
        : DEFAULT_PRODUCT_RULES;

    await PortalSettingsModel.updateOne(
      { key: "global" },
      { $set: { syncInProgress: true, lastSyncError: null } }
    ).exec();

    try {
      // 1. Fetch Profiles, Numbers, Voice Settings, Brands & Campaign Assignments in parallel, then Campaigns per Brand
      const [
        rawProfiles,
        rawNumbers,
        rawVoice,
        rawBrands,
        rawAssignments,
      ] = await Promise.all([
        telnyxClient.listAllMessagingProfiles(),
        telnyxClient.listAllPhoneNumbers(),
        telnyxClient.listAllVoiceSettings(),
        telnyxClient.list10DlcBrands(),
        telnyxClient.listAllPhoneNumberCampaignAssignments(),
      ]);
      const rawCampaigns = await telnyxClient.list10DlcCampaigns(
        rawBrands.map((b) => b.brandId)
      );

      // 2. Upsert Messaging Profiles
      const profileMap = new Map<string, (typeof rawProfiles)[number]>();
      if (rawProfiles.length > 0) {
        await TelnyxProfileModel.bulkWrite(
          rawProfiles.map((p) => {
            profileMap.set(p.id, p);
            return {
              updateOne: {
                filter: { profileId: p.id },
                update: {
                  $set: {
                    profileId: p.id,
                    name: p.name,
                    enabled: p.enabled,
                    webhookUrl: p.webhook_url,
                    webhookFailoverUrl: p.webhook_failover_url,
                    whitelistedDestinations: p.whitelisted_destinations,
                    tcrCampaignId: p.tcr_campaign_id,
                  },
                },
                upsert: true,
              },
            };
          })
        );
      }

      // 3. Build Brand & Campaign maps
      const brandMap = new Map(rawBrands.map((b) => [b.brandId, b]));
      const assignmentByDigits = new Map<
        string,
        {
          campaignId: string;
          assignmentStatus: string | null;
          tmobileStatus: string | null;
          attStatus: string | null;
        }
      >();
      const numbersByCampaignId = new Map<string, Set<string>>();

      for (const a of rawAssignments) {
        const digits = canonicalPhoneDigits(a.phoneNumber);
        const e164 = toE164(a.phoneNumber) ?? a.phoneNumber;
        if (!digits) continue;
        assignmentByDigits.set(digits, {
          campaignId: a.campaignId,
          assignmentStatus: a.assignmentStatus,
          tmobileStatus: a.tmobileStatus,
          attStatus: a.attStatus,
        });
        let set = numbersByCampaignId.get(a.campaignId);
        if (!set) {
          set = new Set<string>();
          numbersByCampaignId.set(a.campaignId, set);
        }
        set.add(e164);
      }

      // Also discover any campaign IDs referenced on profiles or assignments that weren't in /10dlc/campaign
      const existingCampaignDocs = await TelnyxCampaignModel.find({})
        .lean()
        .exec();
      const existingCampaignById = new Map(
        existingCampaignDocs.map((c) => [c.campaignId, c])
      );

      const tcrToCampaignId = new Map<string, string>();
      for (const c of rawCampaigns) {
        if (c.tcrCampaignId) {
          tcrToCampaignId.set(c.tcrCampaignId, c.campaignId);
        }
      }

      const allCampaignIds = new Set<string>([
        ...rawCampaigns.map((c) => c.campaignId),
        ...numbersByCampaignId.keys(),
        ...existingCampaignDocs.map((c) => c.campaignId),
      ]);
      for (const p of rawProfiles) {
        const rawTcr = p.tcr_campaign_id?.trim();
        if (rawTcr) {
          allCampaignIds.add(tcrToCampaignId.get(rawTcr) ?? rawTcr);
        }
      }

      const rawCampaignById = new Map(
        rawCampaigns.map((c) => [c.campaignId, c])
      );

      if (allCampaignIds.size > 0) {
        const campaignOps: any[] = [];
        for (const cid of allCampaignIds) {
          const live = rawCampaignById.get(cid);
          const local = existingCampaignById.get(cid);
          const brand = live?.brandId ? brandMap.get(live.brandId) : undefined;
          const assignedSet = numbersByCampaignId.get(cid);
          const assignedNumbers = assignedSet
            ? [...assignedSet].sort()
            : local?.assignedNumbers ?? [];
          const assignedCount = assignedSet
            ? assignedSet.size
            : local?.assignedCount ?? 0;

          const brandTitle = brand?.displayName || brand?.companyName || null;
          const campaignName =
            local?.campaignName && local.source !== "telnyx_live"
              ? local.campaignName
              : brandTitle
                ? `${brandTitle}${live?.usecase ? ` — ${live.usecase}` : ""}`
                : live?.description?.trim()
                  ? live.description.trim().slice(0, 72)
                  : local?.campaignName || `Campaign ${cid.slice(0, 10)}`;

          const source =
            live && local?.source === "local_registered"
              ? "merged"
              : live
                ? local?.source === "merged"
                  ? "merged"
                  : "telnyx_live"
                : "local_registered";

          campaignOps.push({
            updateOne: {
              filter: { campaignId: cid },
              update: {
                $set: {
                  campaignId: cid,
                  tcrCampaignId:
                    live?.tcrCampaignId ?? local?.tcrCampaignId ?? null,
                  campaignName,
                  brandId: live?.brandId ?? local?.brandId ?? null,
                  brandName:
                    brand?.displayName ??
                    brand?.companyName ??
                    local?.brandName ??
                    null,
                  usecase: live?.usecase ?? local?.usecase ?? null,
                  status: live?.status ?? local?.status ?? "ACTIVE",
                  tmobileStatus:
                    live?.tmobileStatus ?? local?.tmobileStatus ?? null,
                  attStatus: live?.attStatus ?? local?.attStatus ?? null,
                  assignedCount,
                  assignedNumbers,
                  monthlyFee: live?.monthlyFee ?? local?.monthlyFee ?? 10.0,
                  billedDate: live?.billedDate
                    ? new Date(live.billedDate)
                    : local?.billedDate ?? null,
                  nextRenewalDate:
                    live?.nextRenewalDate ?? local?.nextRenewalDate ?? null,
                  autoRenewal:
                    live?.autoRenewal ?? local?.autoRenewal ?? true,
                  source,
                  ...(brand && !local?.businessDetails
                    ? {
                        businessDetails: {
                          companyName:
                            brand.companyName ?? brand.displayName ?? null,
                          ein: brand.ein ?? null,
                          address: null,
                        },
                      }
                    : {}),
                  ...(live?.createDate
                    ? { telnyxCreatedAt: new Date(live.createDate) }
                    : {}),
                },
                $setOnInsert: {
                  maxCapacity: 49,
                },
              },
              upsert: true,
            },
          });
        }
        await TelnyxCampaignModel.bulkWrite(campaignOps);
      }

      // 4. Sync Owned Phone Numbers + Voice Forwarding Settings
      const voiceByPhoneId = new Map(
        rawVoice.filter((v) => v.id).map((v) => [v.id, v])
      );
      const voiceByDigits = new Map(
        rawVoice
          .filter((v) => v.phone_number)
          .map((v) => [canonicalPhoneDigits(v.phone_number), v])
      );

      const liveDigitsSet = new Set<string>();
      const e164ByDigits = new Map<string, string>();
      const profileIdByDigits = new Map<string, string | null>();

      if (rawNumbers.length > 0) {
        const numberOps: any[] = [];
        for (const n of rawNumbers) {
          const digits = canonicalPhoneDigits(n.phone_number);
          const e164 = toE164(n.phone_number) ?? n.phone_number;
          if (!digits) continue;
          liveDigitsSet.add(digits);
          e164ByDigits.set(digits, e164);
          profileIdByDigits.set(digits, n.messaging_profile_id);

          const prof = n.messaging_profile_id
            ? profileMap.get(n.messaging_profile_id)
            : undefined;
          const voice =
            (n.id ? voiceByPhoneId.get(n.id) : undefined) ||
            voiceByDigits.get(digits);
          const camp = assignmentByDigits.get(digits);

          const webhookUrl = prof?.webhook_url ?? null;
          const profileName = prof?.name ?? n.messaging_profile_name ?? null;
          const autoProduct = classifyProduct(
            {
              webhookUrl,
              profileName,
              connectionName: n.connection_name ?? null,
              tags: n.tags,
              customerReference:
                n.customer_reference ?? voice?.customer_reference ?? null,
            },
            rules
          );

          const purchasedDate = n.purchased_at
            ? new Date(n.purchased_at)
            : n.created_at
              ? new Date(n.created_at)
              : null;

          const hasProtectedTag = n.tags.some((t) => {
            const lower = t.toLowerCase();
            return lower === "protected" || lower === "do-not-release";
          });

          numberOps.push({
            updateOne: {
              filter: { phoneDigits: digits },
              update: {
                $set: {
                  phoneDigits: digits,
                  phoneNumber: e164,
                  telnyxPhoneId: n.id || null,
                  status: n.status,
                  phoneNumberType: n.phone_number_type,
                  purchasedAt:
                    purchasedDate && !Number.isNaN(purchasedDate.getTime())
                      ? purchasedDate
                      : null,
                  monthlyCost: n.monthly_cost ?? 1.0,
                  messagingProfileId: n.messaging_profile_id,
                  profileName,
                  profileEnabled: prof?.enabled ?? null,
                  webhookUrl,
                  webhookFailoverUrl: prof?.webhook_failover_url ?? null,
                  autoProduct,
                  campaignId:
                    camp?.campaignId ??
                    (prof?.tcr_campaign_id?.trim()
                      ? tcrToCampaignId.get(prof.tcr_campaign_id.trim()) ??
                        prof.tcr_campaign_id.trim()
                      : null),
                  campaignAssignmentStatus: camp?.assignmentStatus ?? null,
                  tmobileStatus: camp?.tmobileStatus ?? null,
                  attStatus: camp?.attStatus ?? null,
                  voiceForwardingEnabled: Boolean(
                    voice?.call_forwarding_enabled && voice?.forwards_to
                  ),
                  voiceForwardsTo: voice?.forwards_to ?? null,
                  voiceForwardingType: voice?.forwarding_type ?? null,
                  cnamListingEnabled: Boolean(voice?.cnam_listing_enabled),
                  cnamListingDetails: voice?.cnam_listing_details ?? null,
                  connectionId: n.connection_id ?? voice?.connection_id ?? null,
                  connectionName: n.connection_name ?? null,
                  telnyxTags: n.tags,
                  customerReference:
                    n.customer_reference ?? voice?.customer_reference ?? null,
                  lifecycleStatus: "live",
                  ...(hasProtectedTag ? { doNotRelease: true } : {}),
                },
                $setOnInsert: {
                  customTags: [],
                   ...(hasProtectedTag ? {} : { doNotRelease: false }),
                },
              },
              upsert: true,
            },
          });
        }
        await TelnyxNumberModel.bulkWrite(numberOps);

        // Mark any previously "live" number that disappeared from Telnyx account as "released"
        await TelnyxNumberModel.updateMany(
          {
            lifecycleStatus: "live",
            phoneDigits: { $nin: [...liveDigitsSet] },
          },
          {
            $set: {
              lifecycleStatus: "released",
              releasedAt: new Date(),
              releaseReason: "Released directly in Telnyx Mission Control",
            },
          }
        ).exec();
      }

      const now = new Date();
      await PortalSettingsModel.updateOne(
        { key: "global" },
        {
          $set: {
            lastNumbersSyncAt: now,
            lastCampaignsSyncAt: now,
          },
        }
      ).exec();

      // 5. Sync Account-Wide Messaging Detail Records (MDRs)
      const allNumbersDocs = await TelnyxNumberModel.find({})
        .select("phoneDigits phoneNumber messagingProfileId")
        .lean()
        .exec();
      const knownDigitsSet = new Set(allNumbersDocs.map((d) => d.phoneDigits));
      for (const d of allNumbersDocs) {
        if (!e164ByDigits.has(d.phoneDigits)) {
          e164ByDigits.set(d.phoneDigits, d.phoneNumber);
        }
        if (!profileIdByDigits.has(d.phoneDigits)) {
          profileIdByDigits.set(d.phoneDigits, d.messagingProfileId);
        }
      }

      const recentTextHydrationUuids: string[] = [];
      for (let p = 1; p <= maxMdrPages; p++) {
        const mdrs = await telnyxClient.searchMdrs({
          pageSize: 50,
          pageNumber: p,
        });
        if (mdrs.length === 0) break;

        const msgOps: any[] = [];
        for (const m of mdrs) {
          const sentAt = m.created_at ? new Date(m.created_at) : new Date();
          if (Number.isNaN(sentAt.getTime())) continue;

          const cliDigits = canonicalPhoneDigits(m.cli);
          const cldDigits = canonicalPhoneDigits(m.cld);

          let ownDigits: string | null = null;
          if (m.direction === "outbound") {
            ownDigits = knownDigitsSet.has(cliDigits)
              ? cliDigits
              : knownDigitsSet.has(cldDigits)
                ? cldDigits
                : cliDigits || null;
          } else {
            ownDigits = knownDigitsSet.has(cldDigits)
              ? cldDigits
              : knownDigitsSet.has(cliDigits)
                ? cliDigits
                : cldDigits || null;
          }

          const ownPhone = ownDigits
            ? e164ByDigits.get(ownDigits) ?? `+${ownDigits}`
            : null;
          const counterparty =
            m.direction === "outbound"
              ? toE164(m.cld) ?? m.cld
              : toE164(m.cli) ?? m.cli;

          const ageMs = Date.now() - sentAt.getTime();
          if (ageMs <= TEN_DAYS_MS && recentTextHydrationUuids.length < 40) {
            recentTextHydrationUuids.push(m.uuid);
          }

          msgOps.push({
            updateOne: {
              filter: { messageUuid: m.uuid },
              update: {
                $set: {
                  direction: m.direction,
                  messageType: m.message_type || "SMS",
                  from: toE164(m.cli) ?? m.cli,
                  to: toE164(m.cld) ?? m.cld,
                  ownPhoneNumber: ownPhone,
                  ownPhoneDigits: ownDigits,
                  counterpartyPhone: counterparty,
                  messagingProfileId:
                    m.profile_id ??
                    (ownDigits ? profileIdByDigits.get(ownDigits) ?? null : null),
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
        if (mdrs.length < 50) break;
      }

      // Hydrate recent SMS message bodies (<10 days) in parallel
      if (recentTextHydrationUuids.length > 0) {
        await hydrateMessageBodies(recentTextHydrationUuids, 5);
      }

      // 6. Sync Account-Wide Voice Call Detail Records (CDRs)
      for (let p = 1; p <= maxCdrPages; p++) {
        const cdrs = await telnyxClient.searchVoiceCdrs({
          pageSize: 100,
          pageNumber: p,
        });
        if (cdrs.length === 0) break;

        const callOps: any[] = [];
        for (const c of cdrs) {
          const startedAt = new Date(c.started_at);
          if (Number.isNaN(startedAt.getTime())) continue;

          const cliDigits = canonicalPhoneDigits(c.cli);
          const cldDigits = canonicalPhoneDigits(c.cld);
          const cfDigits = canonicalPhoneDigits(c.cf_number);
          let ownDigits: string | null = null;
          let effectiveDir: "inbound" | "outbound" = c.direction;

          if (cfDigits && knownDigitsSet.has(cfDigits)) {
            ownDigits = cfDigits;
            effectiveDir = "inbound";
          } else if (
            knownDigitsSet.has(cldDigits) &&
            !knownDigitsSet.has(cliDigits)
          ) {
            ownDigits = cldDigits;
            effectiveDir = "inbound";
          } else if (
            knownDigitsSet.has(cliDigits) &&
            !knownDigitsSet.has(cldDigits)
          ) {
            ownDigits = cliDigits;
            effectiveDir = "outbound";
          } else {
            ownDigits =
              c.direction === "outbound"
                ? cliDigits || cldDigits || null
                : cldDigits || cliDigits || null;
          }

          const ownPhone = ownDigits
            ? e164ByDigits.get(ownDigits) ?? `+${ownDigits}`
            : null;
          const counterparty =
            effectiveDir === "outbound"
              ? toE164(c.cld) ?? c.cld
              : toE164(c.cli) ?? c.cli;

          callOps.push({
            updateOne: {
              filter: { callRecordId: c.id },
              update: {
                $set: {
                  callRecordId: c.id,
                  recordType: c.record_type,
                  direction: effectiveDir,
                  from: toE164(c.cli) ?? c.cli,
                  to: toE164(c.cld) ?? c.cld,
                  ownPhoneNumber: ownPhone,
                  ownPhoneDigits: ownDigits,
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
        if (cdrs.length < 50) break;
      }

      // 7. Roll up latest inbound/outbound SMS & voice touches onto TelnyxNumberModel
      await recomputeNumberActivityPointers();

      // 8. Refresh Billing Ledger (current + recent months on quick sync, full 12 months on deep sync)
      try {
        const { syncBillingLedger } = await import("./billing.service");
        await syncBillingLedger({
          monthsBack: mode === "full" ? 12 : 2,
          forceRefreshAll: mode === "full",
        });
      } catch (billingErr) {
        console.warn("[runTelnyxSync] billing ledger refresh warning:", billingErr);
      }

      const completedAt = new Date();
      await PortalSettingsModel.updateOne(
        { key: "global" },
        {
          $set: {
            lastFullSyncAt: completedAt,
            lastMdrSyncAt: completedAt,
            lastCdrSyncAt: completedAt,
            syncInProgress: false,
            lastSyncError: null,
          },
        }
      ).exec();
    } catch (err: any) {
      await PortalSettingsModel.updateOne(
        { key: "global" },
        {
          $set: {
            syncInProgress: false,
            lastSyncError: err?.message || "Sync failed",
          },
        }
      ).exec();
      throw err;
    } finally {
      activeSyncPromise = null;
    }

    return getSyncStatus();
  })();

  return activeSyncPromise;
}

export async function recomputeNumberActivityPointers(
  filterPhoneDigits?: string[]
) {
  await connectToDatabase();

  const matchDigits =
    filterPhoneDigits && filterPhoneDigits.length > 0
      ? { ownPhoneDigits: { $in: filterPhoneDigits } }
      : { ownPhoneDigits: { $ne: null } };

  const [latestMsgs, latestCalls] = await Promise.all([
    TelnyxMessageModel.aggregate([
      { $match: matchDigits },
      { $sort: { sentAt: -1 } },
      {
        $group: {
          _id: {
            digits: "$ownPhoneDigits",
            direction: "$direction",
          },
          doc: { $first: "$$ROOT" },
        },
      },
    ]).exec(),
    TelnyxCallModel.aggregate([
      { $match: matchDigits },
      { $sort: { startedAt: -1 } },
      {
        $group: {
          _id: "$ownPhoneDigits",
          doc: { $first: "$$ROOT" },
        },
      },
    ]).exec(),
  ]);

  const inboundByDigits = new Map<string, SmsTouchSnapshot>();
  const outboundByDigits = new Map<string, SmsTouchSnapshot>();
  for (const row of latestMsgs) {
    const digits = String(row?._id?.digits ?? "");
    const dir = row?._id?.direction as "inbound" | "outbound";
    const d = row?.doc;
    if (!digits || !d?.sentAt) continue;
    const snap: SmsTouchSnapshot = {
      at: new Date(d.sentAt).toISOString(),
      direction: dir,
      from: d.from ?? null,
      to: d.to ?? null,
      text: d.text ?? null,
      textStatus: d.textStatus ?? null,
      messageUuid: d.messageUuid ?? null,
      status: d.deliveryStatus ?? null,
      carrier: d.carrier ?? null,
      cost: d.cost ?? null,
    };
    if (dir === "inbound") inboundByDigits.set(digits, snap);
    else outboundByDigits.set(digits, snap);
  }

  const voiceByDigits = new Map<string, VoiceTouchSnapshot>();
  for (const row of latestCalls) {
    const digits = String(row?._id ?? "");
    const d = row?.doc;
    if (!digits || !d?.startedAt) continue;
    voiceByDigits.set(digits, {
      at: new Date(d.startedAt).toISOString(),
      direction: d.direction ?? null,
      from: d.from ?? null,
      to: d.to ?? null,
      durationSec: d.durationSec ?? null,
      status: d.status ?? null,
      recordType: d.recordType ?? null,
      cost: d.cost ?? null,
    });
  }

  const targetQuery =
    filterPhoneDigits && filterPhoneDigits.length > 0
      ? { phoneDigits: { $in: filterPhoneDigits } }
      : {};
  const numbers = await TelnyxNumberModel.find(targetQuery).lean().exec();

  const ops: any[] = [];
  for (const num of numbers) {
    const nextIn = inboundByDigits.get(num.phoneDigits) ?? num.lastInbound ?? null;
    const nextOut =
      outboundByDigits.get(num.phoneDigits) ?? num.lastOutbound ?? null;
    const nextVoice =
      voiceByDigits.get(num.phoneDigits) ?? num.lastVoice ?? null;

    const candidates: Array<{
      ms: number;
      channel: "inbound_sms" | "outbound_sms" | "voice_call";
    }> = [];
    if (nextIn?.at) {
      const ms = new Date(nextIn.at).getTime();
      if (ms > 0) candidates.push({ ms, channel: "inbound_sms" });
    }
    if (nextOut?.at) {
      const ms = new Date(nextOut.at).getTime();
      if (ms > 0) candidates.push({ ms, channel: "outbound_sms" });
    }
    if (nextVoice?.at) {
      const ms = new Date(nextVoice.at).getTime();
      if (ms > 0) candidates.push({ ms, channel: "voice_call" });
    }
    candidates.sort((a, b) => b.ms - a.ms);
    const top = candidates[0] ?? null;

    ops.push({
      updateOne: {
        filter: { phoneDigits: num.phoneDigits },
        update: {
          $set: {
            lastInbound: nextIn,
            lastOutbound: nextOut,
            lastVoice: nextVoice,
            lastUsedAt: top ? new Date(top.ms) : null,
            lastUsedChannel: top ? top.channel : null,
          },
        },
      },
    });
  }

  if (ops.length > 0) {
    await TelnyxNumberModel.bulkWrite(ops);
  }
}

export async function ensureInitialSyncIfNeeded(): Promise<void> {
  await connectToDatabase();
  const count = await TelnyxNumberModel.estimatedDocumentCount();
  if (count === 0) {
    try {
      await runTelnyxSync({ mode: "quick" });
    } catch (err) {
      console.warn("[ensureInitialSyncIfNeeded] initial sync warning:", err);
    }
  }
}
