import { NextRequest, NextResponse } from "next/server";
import { recordAuditLog, requireAdmin, requireSession } from "@/lib/auth/guards";
import {
  listCampaignsOverview,
  registerOrUpdateCampaign,
} from "@/server/telnyx/campaigns.service";

export async function GET() {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;

  try {
    const data = await listCampaignsOverview();
    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to load 10DLC campaigns" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  try {
    const body = await req.json();
    const out = await registerOrUpdateCampaign({
      campaignId: String(body?.campaignId ?? ""),
      campaignName: String(body?.campaignName ?? ""),
      maxCapacity: body?.maxCapacity ? Number(body.maxCapacity) : undefined,
      companyName: body?.companyName ?? null,
      ein: body?.ein ?? null,
      address: body?.address ?? null,
      registeredBy: body?.registeredBy || guard.actor.email,
      notes: body?.notes ?? null,
    });

    await recordAuditLog({
      actor: guard.actor,
      category: "campaigns",
      action: "telnyx.campaigns.register_or_update",
      summary: `${guard.actor.email} registered/updated 10DLC campaign "${body?.campaignName}" (${body?.campaignId})`,
      targetType: "campaign",
      targetId: String(body?.campaignId ?? ""),
      metadata: { campaignName: body?.campaignName },
    });

    return NextResponse.json({ campaign: out });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to save 10DLC campaign" },
      { status: 400 }
    );
  }
}
