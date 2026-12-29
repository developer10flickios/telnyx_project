import { NextRequest, NextResponse } from "next/server";
import { recordAuditLog, requireAdmin, requireSession } from "@/lib/auth/guards";
import { connectToDatabase } from "@/lib/db/mongoose";
import {
  DEFAULT_PRODUCT_RULES,
  TelnyxNumberModel,
  TelnyxProfileModel,
} from "@/models";
import { classifyProduct } from "@/server/telnyx/product-classifier";
import {
  ensureInitialSyncIfNeeded,
  getOrCreatePortalSettings,
} from "@/server/telnyx/sync.service";
import { telnyxClient } from "@/server/telnyx/telnyx-client";
import type { TelnyxProfileRow, TelnyxProfilesSummary } from "@/types/telnyx";

export async function GET() {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;

  try {
    await connectToDatabase();
    await ensureInitialSyncIfNeeded();

    const [settings, profiles, liveNumbers] = await Promise.all([
      getOrCreatePortalSettings(),
      TelnyxProfileModel.find({}).sort({ name: 1 }).lean().exec(),
      TelnyxNumberModel.find({ lifecycleStatus: "live" })
        .select(
          "phoneNumber messagingProfileId productOverride webhookUrl profileName connectionName telnyxTags customTags customerReference"
        )
        .lean()
        .exec(),
    ]);

    const rules =
      Array.isArray(settings.productRules) && settings.productRules.length > 0
        ? settings.productRules
        : DEFAULT_PRODUCT_RULES;

    const numbersByProfile = new Map<string, string[]>();
    const productsByProfile = new Map<string, Record<string, number>>();
    let unlinkedLiveNumbers = 0;

    for (const n of liveNumbers) {
      if (!n.messagingProfileId) {
        unlinkedLiveNumbers += 1;
        continue;
      }
      const arr = numbersByProfile.get(n.messagingProfileId) ?? [];
      arr.push(n.phoneNumber);
      numbersByProfile.set(n.messagingProfileId, arr);

      const effectiveProduct =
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

      const prodMap = productsByProfile.get(n.messagingProfileId) ?? {};
      prodMap[effectiveProduct] = (prodMap[effectiveProduct] ?? 0) + 1;
      productsByProfile.set(n.messagingProfileId, prodMap);
    }

    let enabledProfiles = 0;
    let withWebhookCount = 0;
    let withFailoverCount = 0;
    let totalLinkedNumbers = 0;

    const rows: TelnyxProfileRow[] = profiles.map((p) => {
      const linked = (numbersByProfile.get(p.profileId) ?? []).sort();
      const enabled = Boolean(p.enabled);
      const webhookUrl = p.webhookUrl ?? null;
      const webhookFailoverUrl = p.webhookFailoverUrl ?? null;

      if (enabled) enabledProfiles += 1;
      if (webhookUrl?.trim()) withWebhookCount += 1;
      if (webhookFailoverUrl?.trim()) withFailoverCount += 1;
      totalLinkedNumbers += linked.length;

      return {
        profileId: p.profileId,
        name: p.name,
        enabled,
        webhookUrl,
        webhookFailoverUrl,
        whitelistedDestinations:
          Array.isArray(p.whitelistedDestinations) &&
          p.whitelistedDestinations.length > 0
            ? p.whitelistedDestinations
            : ["US"],
        tcrCampaignId: p.tcrCampaignId ?? null,
        autoProduct: classifyProduct(
          { webhookUrl, profileName: p.name },
          rules
        ),
        linkedNumbersCount: linked.length,
        linkedNumbers: linked,
        productBreakdown: productsByProfile.get(p.profileId) ?? {},
        updatedAt: p.updatedAt ? new Date(p.updatedAt).toISOString() : null,
      };
    });

    const summary: TelnyxProfilesSummary = {
      totalProfiles: rows.length,
      enabledProfiles,
      disabledProfiles: rows.length - enabledProfiles,
      withWebhookCount,
      withFailoverCount,
      totalLinkedNumbers,
      unlinkedLiveNumbers,
    };

    return NextResponse.json({ summary, profiles: rows });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to load messaging profiles" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  try {
    const body = await req.json();
    const name = String(body?.name ?? "").trim();
    if (!name) throw new Error("Profile name is required");

    const destinations = Array.isArray(body?.whitelistedDestinations)
      ? body.whitelistedDestinations
          .map((d: unknown) => String(d).trim().toUpperCase())
          .filter(Boolean)
      : undefined;

    const created = await telnyxClient.createMessagingProfile({
      name,
      webhookUrl: body?.webhookUrl ?? null,
      webhookFailoverUrl: body?.webhookFailoverUrl ?? null,
      whitelistedDestinations: destinations,
      tcrCampaignId: body?.tcrCampaignId ?? null,
    });

    await connectToDatabase();
    await TelnyxProfileModel.findOneAndUpdate(
      { profileId: String(created.id) },
      {
        $set: {
          profileId: String(created.id),
          name: String(created.name ?? name),
          enabled: created.enabled !== false,
          webhookUrl: created.webhook_url || null,
          webhookFailoverUrl: created.webhook_failover_url || null,
          whitelistedDestinations: Array.isArray(
            created.whitelisted_destinations
          )
            ? created.whitelisted_destinations.map(String)
            : destinations ?? ["US", "CA"],
          tcrCampaignId: created.tcr_campaign_id || null,
        },
      },
      { upsert: true }
    ).exec();

    await recordAuditLog({
      actor: guard.actor,
      category: "profiles",
      action: "telnyx.profiles.create",
      summary: `${guard.actor.email} created Messaging Profile "${name}" (${created.id})`,
      targetType: "messaging_profile",
      targetId: String(created.id),
      metadata: { name, webhookUrl: body?.webhookUrl ?? null },
    });

    return NextResponse.json({ profile: created });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to create messaging profile" },
      { status: 400 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  try {
    const body = await req.json();
    const profileId = String(body?.profileId ?? "").trim();
    if (!profileId) throw new Error("profileId is required");

    const destinations = Array.isArray(body?.whitelistedDestinations)
      ? body.whitelistedDestinations
          .map((d: unknown) => String(d).trim().toUpperCase())
          .filter(Boolean)
      : undefined;

    const updated = await telnyxClient.updateMessagingProfile(profileId, {
      name: body?.name,
      enabled: body?.enabled,
      webhookUrl: body?.webhookUrl,
      webhookFailoverUrl: body?.webhookFailoverUrl,
      whitelistedDestinations: destinations,
      tcrCampaignId: body?.tcrCampaignId,
    });

    await connectToDatabase();
    const nextName =
      body?.name !== undefined ? String(body.name).trim() : undefined;
    const nextEnabled =
      body?.enabled !== undefined ? Boolean(body.enabled) : undefined;
    const nextWebhookUrl =
      body?.webhookUrl !== undefined
        ? String(body.webhookUrl ?? "").trim() || null
        : undefined;
    const nextFailoverUrl =
      body?.webhookFailoverUrl !== undefined
        ? String(body.webhookFailoverUrl ?? "").trim() || null
        : undefined;
    const nextTcrCampaignId =
      body?.tcrCampaignId !== undefined
        ? String(body.tcrCampaignId ?? "").trim() || null
        : undefined;

    await TelnyxProfileModel.updateOne(
      { profileId },
      {
        $set: {
          ...(nextName !== undefined ? { name: nextName } : {}),
          ...(nextEnabled !== undefined ? { enabled: nextEnabled } : {}),
          ...(nextWebhookUrl !== undefined
            ? { webhookUrl: nextWebhookUrl }
            : {}),
          ...(nextFailoverUrl !== undefined
            ? { webhookFailoverUrl: nextFailoverUrl }
            : {}),
          ...(destinations && destinations.length > 0
            ? { whitelistedDestinations: destinations }
            : {}),
          ...(nextTcrCampaignId !== undefined
            ? { tcrCampaignId: nextTcrCampaignId }
            : {}),
        },
      }
    ).exec();

    const numberPatch: Record<string, unknown> = {};
    if (nextName !== undefined) numberPatch.profileName = nextName;
    if (nextEnabled !== undefined) numberPatch.profileEnabled = nextEnabled;
    if (nextWebhookUrl !== undefined) numberPatch.webhookUrl = nextWebhookUrl;
    if (nextFailoverUrl !== undefined) {
      numberPatch.webhookFailoverUrl = nextFailoverUrl;
    }
    if (Object.keys(numberPatch).length > 0) {
      await TelnyxNumberModel.updateMany(
        { messagingProfileId: profileId },
        { $set: numberPatch }
      ).exec();
    }

    await recordAuditLog({
      actor: guard.actor,
      category: "profiles",
      action: "telnyx.profiles.update",
      summary: `${guard.actor.email} updated Messaging Profile ${nextName ? `"${nextName}" (${profileId})` : profileId}`,
      targetType: "messaging_profile",
      targetId: profileId,
      metadata: body,
    });

    return NextResponse.json({ profile: updated });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to update messaging profile" },
      { status: 400 }
    );
  }
}
