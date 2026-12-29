import { NextRequest, NextResponse } from "next/server";
import { recordAuditLog, requireAdmin } from "@/lib/auth/guards";
import { linkOrUnlinkNumberOnCampaign } from "@/server/telnyx/campaigns.service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ campaignId: string }> }
) {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  try {
    const { campaignId } = await context.params;
    const body = await req.json();
    const action = body?.action === "unassign" ? "unassign" : "assign";
    const phoneNumber = String(body?.phoneNumber ?? "");

    const out = await linkOrUnlinkNumberOnCampaign({
      campaignId: decodeURIComponent(campaignId),
      phoneNumber,
      action,
    });

    await recordAuditLog({
      actor: guard.actor,
      category: "campaigns",
      action: `telnyx.campaigns.${action}_number`,
      summary: `${guard.actor.email} ${action === "assign" ? "assigned" : "unassigned"} ${out.phoneNumber} ${action === "assign" ? "to" : "from"} campaign ${decodeURIComponent(campaignId)}`,
      targetType: "campaign",
      targetId: decodeURIComponent(campaignId),
      metadata: { phoneNumber: out.phoneNumber },
    });

    return NextResponse.json(out);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to update campaign assignment" },
      { status: 400 }
    );
  }
}
