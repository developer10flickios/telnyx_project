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

    await recordAuditLog({
      actor: guard.actor,
      action: "telnyx.numbers.update_config",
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
