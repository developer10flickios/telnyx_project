import { NextRequest, NextResponse } from "next/server";
import { recordAuditLog, requireAdmin } from "@/lib/auth/guards";
import { releasePhoneNumbersSafe } from "@/server/telnyx/numbers.service";

export async function POST(req: NextRequest) {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  try {
    const body = await req.json();
    const phoneNumbers = Array.isArray(body?.phoneNumbers)
      ? body.phoneNumbers
      : [];
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
    const confirmToken =
      typeof body?.confirmToken === "string" ? body.confirmToken.trim() : "";

    if (confirmToken !== "RELEASE") {
      return NextResponse.json(
        { error: "Confirmation token must be RELEASE" },
        { status: 400 }
      );
    }
    if (reason.length < 3) {
      return NextResponse.json(
        { error: "Please provide an audit reason (min 3 characters)." },
        { status: 400 }
      );
    }

    const out = await releasePhoneNumbersSafe({
      phoneNumbers,
      reason,
      actorEmail: guard.actor.email,
    });

    await recordAuditLog({
      actor: guard.actor,
      category: "numbers",
      action: "telnyx.numbers.release",
      summary: `${guard.actor.email} released ${phoneNumbers.length} Telnyx number(s): ${phoneNumbers.join(", ")} (Reason: ${reason})`,
      targetType: "phone_number",
      targetId: phoneNumbers.join(", "),
      reason,
      metadata: { results: out.results },
    });

    return NextResponse.json(out);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to release phone numbers" },
      { status: 400 }
    );
  }
}
