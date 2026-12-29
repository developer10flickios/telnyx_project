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
import type { TelnyxProfileRow } from "@/types/telnyx";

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
        .select("phoneNumber messagingProfileId")
        .lean()
        .exec(),
    ]);

    const rules =
      Array.isArray(settings.productRules) && settings.productRules.length > 0
        ? settings.productRules
        : DEFAULT_PRODUCT_RULES;

    const numbersByProfile = new Map<string, string[]>();
    for (const n of liveNumbers) {
      if (!n.messagingProfileId) continue;
      const arr = numbersByProfile.get(n.messagingProfileId) ?? [];
      arr.push(n.phoneNumber);
      numbersByProfile.set(n.messagingProfileId, arr);
    }

    const rows: TelnyxProfileRow[] = profiles.map((p) => {
      const linked = (numbersByProfile.get(p.profileId) ?? []).sort();
      return {
        profileId: p.profileId,
        name: p.name,
        enabled: Boolean(p.enabled),
        webhookUrl: p.webhookUrl ?? null,
        webhookFailoverUrl: p.webhookFailoverUrl ?? null,
        whitelistedDestinations: p.whitelistedDestinations ?? ["US"],
        tcrCampaignId: p.tcrCampaignId ?? null,
        autoProduct: classifyProduct(
          { webhookUrl: p.webhookUrl, profileName: p.name },
          rules
        ),
        linkedNumbersCount: linked.length,
        linkedNumbers: linked,
        updatedAt: p.updatedAt ? new Date(p.updatedAt).toISOString() : null,
      };
    });

    return NextResponse.json({ profiles: rows });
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
    const created = await telnyxClient.createMessagingProfile({
      name: String(body?.name ?? ""),
      webhookUrl: body?.webhookUrl ?? null,
      webhookFailoverUrl: body?.webhookFailoverUrl ?? null,
      tcrCampaignId: body?.tcrCampaignId ?? null,
    });

    await connectToDatabase();
    await TelnyxProfileModel.findOneAndUpdate(
      { profileId: String(created.id) },
      {
        $set: {
          profileId: String(created.id),
          name: String(created.name ?? body.name),
          enabled: created.enabled !== false,
          webhookUrl: created.webhook_url || null,
          webhookFailoverUrl: created.webhook_failover_url || null,
          tcrCampaignId: created.tcr_campaign_id || null,
        },
      },
      { upsert: true }
    ).exec();

    await recordAuditLog({
      actor: guard.actor,
      category: "profiles",
      action: "telnyx.profiles.create",
      summary: `${guard.actor.email} created Messaging Profile "${body?.name}" (${created.id})`,
      targetType: "messaging_profile",
      targetId: String(created.id),
      metadata: { name: body?.name },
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

    const updated = await telnyxClient.updateMessagingProfile(profileId, {
      name: body?.name,
      enabled: body?.enabled,
      webhookUrl: body?.webhookUrl,
      webhookFailoverUrl: body?.webhookFailoverUrl,
    });

    await connectToDatabase();
    await TelnyxProfileModel.updateOne(
      { profileId },
      {
        $set: {
          ...(body?.name !== undefined ? { name: body.name } : {}),
          ...(body?.enabled !== undefined ? { enabled: body.enabled } : {}),
          ...(body?.webhookUrl !== undefined
            ? { webhookUrl: body.webhookUrl || null }
            : {}),
          ...(body?.webhookFailoverUrl !== undefined
            ? { webhookFailoverUrl: body.webhookFailoverUrl || null }
            : {}),
        },
      }
    ).exec();

    await recordAuditLog({
      actor: guard.actor,
      category: "profiles",
      action: "telnyx.profiles.update",
      summary: `${guard.actor.email} updated Messaging Profile ${profileId}`,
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
