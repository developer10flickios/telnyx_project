import "server-only";
import { connectToDatabase } from "@/lib/db/mongoose";
import { canonicalPhoneDigits, toE164 } from "@/lib/utils";
import {
  DEFAULT_PRODUCT_RULES,
  TelnyxCampaignModel,
  TelnyxNumberModel,
} from "@/models";
import { classifyProduct } from "@/server/telnyx/product-classifier";
import {
  ensureInitialSyncIfNeeded,
  getOrCreatePortalSettings,
} from "@/server/telnyx/sync.service";
import { telnyxClient } from "@/server/telnyx/telnyx-client";
import type { TelnyxCampaignRow } from "@/types/telnyx";

export async function listCampaignsOverview(): Promise<{
  summary: {
    totalCampaigns: number;
    activeCampaigns: number;
    orderableCampaigns: number;
    fullOrBlockedCampaigns: number;
    totalMaxSlots: number;
    totalUsedSlots: number;
    totalAvailableSlots: number;
    totalMonthlyFee: number;
  };
  campaigns: TelnyxCampaignRow[];
}> {
  await connectToDatabase();
  await ensureInitialSyncIfNeeded();

  const [settings, campaignDocs, liveNumbers] = await Promise.all([
    getOrCreatePortalSettings(),
    TelnyxCampaignModel.find({}).sort({ updatedAt: -1 }).lean().exec(),
    TelnyxNumberModel.find({ lifecycleStatus: "live" }).lean().exec(),
  ]);

  const rules =
    Array.isArray(settings.productRules) && settings.productRules.length > 0
      ? settings.productRules
      : DEFAULT_PRODUCT_RULES;

  const numbersByCampaign = new Map<string, string[]>();
  const productBreakdownByCampaign = new Map<string, Record<string, number>>();

  for (const num of liveNumbers) {
    if (!num.campaignId) continue;
    const list = numbersByCampaign.get(num.campaignId) ?? [];
    list.push(num.phoneNumber);
    numbersByCampaign.set(num.campaignId, list);

    const prod =
      num.productOverride?.trim() ||
      classifyProduct(
        {
          webhookUrl: num.webhookUrl,
          profileName: num.profileName,
          connectionName: num.connectionName,
          tags: [...(num.telnyxTags ?? []), ...(num.customTags ?? [])],
          customerReference: num.customerReference,
        },
        rules
      );
    const bMap = productBreakdownByCampaign.get(num.campaignId) ?? {};
    bMap[prod] = (bMap[prod] || 0) + 1;
    productBreakdownByCampaign.set(num.campaignId, bMap);
  }

  let activeCampaigns = 0;
  let orderableCampaigns = 0;
  let totalMaxSlots = 0;
  let totalUsedSlots = 0;
  let totalAvailableSlots = 0;
  let totalMonthlyFee = 0;

  const campaigns: TelnyxCampaignRow[] = campaignDocs.map((c) => {
    const mergedNumbers = [
      ...new Set([
        ...(c.assignedNumbers ?? []),
        ...(numbersByCampaign.get(c.campaignId) ?? []),
      ]),
    ].sort();

    const maxCapacity = Number(c.maxCapacity || 49);
    const assignedCount = Math.max(
      Number(c.assignedCount || 0),
      mergedNumbers.length
    );
    const availableCount = Math.max(0, maxCapacity - assignedCount);
    const statusUpper = String(c.status || "ACTIVE").toUpperCase();
    const isActive =
      statusUpper === "ACTIVE" ||
      statusUpper === "MNO_PROVISIONED" ||
      statusUpper === "TCR_ACCEPTED" ||
      statusUpper === "APPROVED";
    const canOrderNow = isActive && availableCount > 0;

    const effectiveFee =
      typeof c.monthlyFee === "number" && Number.isFinite(c.monthlyFee)
        ? c.monthlyFee
        : isActive
          ? 10.0
          : 0;

    if (isActive) {
      activeCampaigns += 1;
      totalMonthlyFee += effectiveFee;
    }
    if (canOrderNow) orderableCampaigns += 1;
    totalMaxSlots += maxCapacity;
    totalUsedSlots += assignedCount;
    totalAvailableSlots += availableCount;

    return {
      campaignId: c.campaignId,
      tcrCampaignId: c.tcrCampaignId ?? null,
      campaignName: c.campaignName,
      brandId: c.brandId ?? null,
      brandName: c.brandName ?? null,
      usecase: c.usecase ?? null,
      status: statusUpper,
      tmobileStatus: c.tmobileStatus ?? null,
      attStatus: c.attStatus ?? null,
      maxCapacity,
      assignedCount,
      availableCount,
      canOrderNow,
      assignedNumbers: mergedNumbers,
      productBreakdown: productBreakdownByCampaign.get(c.campaignId) ?? {},
      monthlyFee: effectiveFee,
      billedDate: c.billedDate ? new Date(c.billedDate).toISOString() : null,
      nextRenewalDate: c.nextRenewalDate ?? null,
      autoRenewal: c.autoRenewal !== false,
      source: c.source ?? "telnyx_live",
      businessDetails: c.businessDetails ?? null,
      registeredBy: c.registeredBy ?? null,
      notes: c.notes ?? null,
      createdAt: c.telnyxCreatedAt
        ? new Date(c.telnyxCreatedAt).toISOString()
        : c.createdAt
          ? new Date(c.createdAt).toISOString()
          : null,
    };
  });

  campaigns.sort((a, b) => b.assignedCount - a.assignedCount);

  return {
    summary: {
      totalCampaigns: campaigns.length,
      activeCampaigns,
      orderableCampaigns,
      fullOrBlockedCampaigns: Math.max(0, campaigns.length - orderableCampaigns),
      totalMaxSlots,
      totalUsedSlots,
      totalAvailableSlots,
      totalMonthlyFee: Number(totalMonthlyFee.toFixed(2)),
    },
    campaigns,
  };
}

export async function registerOrUpdateCampaign(params: {
  campaignId: string;
  campaignName: string;
  maxCapacity?: number;
  companyName?: string | null;
  ein?: string | null;
  address?: string | null;
  registeredBy?: string | null;
  notes?: string | null;
}) {
  await connectToDatabase();
  const campaignId = params.campaignId.trim();
  const campaignName = params.campaignName.trim();
  if (!campaignId || !campaignName) {
    throw new Error("Campaign ID and Campaign Name are required.");
  }

  let liveAssignments: string[] = [];
  try {
    const assignments =
      await telnyxClient.listAllPhoneNumberCampaignAssignments(campaignId);
    liveAssignments = [
      ...new Set(
        assignments
          .map((a) => toE164(a.phoneNumber) ?? a.phoneNumber)
          .filter(Boolean)
      ),
    ];
  } catch {
    // Non-fatal if campaign has zero assignments or is newly registered
  }

  const existing = await TelnyxCampaignModel.findOne({ campaignId })
    .lean()
    .exec();

  const updated = await TelnyxCampaignModel.findOneAndUpdate(
    { campaignId },
    {
      $set: {
        campaignId,
        campaignName,
        maxCapacity: params.maxCapacity ?? existing?.maxCapacity ?? 49,
        ...(liveAssignments.length > 0
          ? {
              assignedNumbers: liveAssignments,
              assignedCount: liveAssignments.length,
            }
          : {}),
        source: existing ? "merged" : "local_registered",
        businessDetails: {
          companyName:
            params.companyName?.trim() ||
            existing?.businessDetails?.companyName ||
            null,
          ein: params.ein?.trim() || existing?.businessDetails?.ein || null,
          address:
            params.address?.trim() ||
            existing?.businessDetails?.address ||
            null,
        },
        registeredBy:
          params.registeredBy?.trim() || existing?.registeredBy || null,
        notes: params.notes?.trim() || existing?.notes || null,
      },
      $setOnInsert: {
        status: "ACTIVE",
        ...(liveAssignments.length === 0
          ? { assignedCount: 0, assignedNumbers: [] }
          : {}),
      },
    },
    { upsert: true, new: true }
  )
    .lean()
    .exec();

  return updated;
}

export async function linkOrUnlinkNumberOnCampaign(params: {
  campaignId: string;
  phoneNumber: string;
  action: "assign" | "unassign";
}) {
  await connectToDatabase();
  const e164 = toE164(params.phoneNumber);
  const digits = canonicalPhoneDigits(e164);
  const campaignId = params.campaignId.trim();
  if (!e164 || !digits || !campaignId) {
    throw new Error("Valid campaignId and phoneNumber are required.");
  }

  const numDoc = await TelnyxNumberModel.findOne({ phoneDigits: digits })
    .lean()
    .exec();

  if (params.action === "assign") {
    await telnyxClient.assignPhoneNumberToCampaign({
      phoneNumber: e164,
      campaignId,
      messagingProfileId: numDoc?.messagingProfileId,
    });
    await Promise.all([
      TelnyxNumberModel.updateOne(
        { phoneDigits: digits },
        {
          $set: {
            campaignId,
            campaignAssignmentStatus: "PENDING",
          },
        }
      ),
      TelnyxCampaignModel.updateOne(
        { campaignId },
        { $addToSet: { assignedNumbers: e164 } }
      ),
    ]);
  } else {
    await telnyxClient.unassignPhoneNumberFromCampaign(e164);
    await Promise.all([
      TelnyxNumberModel.updateOne(
        { phoneDigits: digits },
        {
          $set: {
            campaignId: null,
            campaignAssignmentStatus: null,
          },
        }
      ),
      TelnyxCampaignModel.updateOne(
        { campaignId },
        { $pull: { assignedNumbers: e164 } }
      ),
    ]);
  }

  return { success: true, campaignId, phoneNumber: e164, action: params.action };
}
