import { NextRequest, NextResponse } from "next/server";
import { recordAuditLog, requireAdmin, requireSession } from "@/lib/auth/guards";
import { connectToDatabase } from "@/lib/db/mongoose";
import {
  AuditLogModel,
  DEFAULT_PRODUCT_RULES,
  PortalSettingsModel,
} from "@/models";
import {
  getOrCreatePortalSettings,
  getSyncStatus,
} from "@/server/telnyx/sync.service";
import { telnyxClient } from "@/server/telnyx/telnyx-client";

export async function GET() {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;

  try {
    await connectToDatabase();
    const [settings, syncStatus, balance, auditLogs] = await Promise.all([
      getOrCreatePortalSettings(),
      getSyncStatus(),
      telnyxClient.getBalance(),
      AuditLogModel.find({}).sort({ createdAt: -1 }).limit(100).lean().exec(),
    ]);

    return NextResponse.json({
      telnyxConnected: Boolean(balance !== null),
      balance,
      productRules:
        Array.isArray(settings.productRules) && settings.productRules.length > 0
          ? settings.productRules
          : DEFAULT_PRODUCT_RULES,
      syncStatus,
      auditLogs: auditLogs.map((a) => ({
        id: String(a._id),
        actorEmail: a.actorEmail,
        action: a.action,
        targetType: a.targetType,
        targetId: a.targetId,
        reason: a.reason,
        metadata: a.metadata,
        createdAt: new Date(a.createdAt).toISOString(),
      })),
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to load settings" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  try {
    await connectToDatabase();
    const body = await req.json();
    const rules = Array.isArray(body?.productRules)
      ? body.productRules
      : DEFAULT_PRODUCT_RULES;

    await PortalSettingsModel.findOneAndUpdate(
      { key: "global" },
      { $set: { productRules: rules } },
      { upsert: true }
    ).exec();

    await recordAuditLog({
      actor: guard.actor,
      category: "settings",
      action: "portal.settings.update_product_rules",
      summary: `${guard.actor.email} updated Product Auto-Classification rules (${rules.length} rules)`,
      targetType: "settings",
      targetId: "global",
      metadata: { ruleCount: rules.length },
    });

    return NextResponse.json({ success: true, productRules: rules });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to save settings" },
      { status: 400 }
    );
  }
}
