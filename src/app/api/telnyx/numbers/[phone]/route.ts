import { NextRequest, NextResponse } from "next/server";
import { recordAuditLog, requireAdmin, requireSession } from "@/lib/auth/guards";
import {
  getPhoneNumberFullDetails,
  updatePhoneNumberConfiguration,
} from "@/server/telnyx/numbers.service";

export const maxDuration = 60;

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ phone: string }> }
) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;

  try {
    const { phone } = await context.params;
    const decoded = decodeURIComponent(phone);
    const data = await getPhoneNumberFullDetails(decoded);

    await recordAuditLog({
      actor: guard.actor,
      category: "inspection",
      action: "telnyx.numbers.inspect_details",
      summary: `${guard.actor.email} viewed SMS & Call history for ${decoded}`,
      targetType: "phone_number",
      targetId: decoded,
      metadata: {
        messagesLoaded: data.messages.length,
        callsLoaded: data.calls.length,
      },
    });

    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to fetch number details" },
      { status: 400 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ phone: string }> }
) {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  try {
    const { phone } = await context.params;
    const decoded = decodeURIComponent(phone);
    const body = await req.json();

    const out = await updatePhoneNumberConfiguration(decoded, body);

    const flags: string[] = [];
    if (body?.usageStatusOverride !== undefined) {
      flags.push(`status=${body.usageStatusOverride || "auto"}`);
    }
    if (typeof body?.doNotRelease === "boolean") {
      flags.push(body.doNotRelease ? "locked" : "unlocked");
    }
    if (body?.voiceForwardingEnabled !== undefined) {
      flags.push(
        body.voiceForwardingEnabled
          ? `forward->${body.voiceForwardsTo}`
          : "forwarding_off"
      );
    }
    if (body?.cnamListingEnabled !== undefined) {
      flags.push(
        body.cnamListingEnabled
          ? `cnam_on(${body.cnamListingDetails || "enabled"})`
          : "cnam_off"
      );
    }
    if (body?.campaignId !== undefined) {
      flags.push(`campaign=${body.campaignId || "none"}`);
    }
    if (body?.messagingProfileId !== undefined) {
      flags.push(`profile=${body.messagingProfileId || "none"}`);
    }

    await recordAuditLog({
      actor: guard.actor,
      category: "numbers",
      action: "telnyx.numbers.update_config",
      summary: `${guard.actor.email} updated configuration for ${out.phoneNumber}${flags.length ? ` (${flags.join(", ")})` : ""}`,
      targetType: "phone_number",
      targetId: out.phoneNumber,
      metadata: body,
    });

    return NextResponse.json(out);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to update number settings" },
      { status: 400 }
    );
  }
}
