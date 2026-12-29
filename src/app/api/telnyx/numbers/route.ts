import { NextRequest, NextResponse } from "next/server";
import { recordAuditLog, requireAdmin, requireSession } from "@/lib/auth/guards";
import {
  listPhoneNumbersInventory,
  purchaseNewNumbers,
} from "@/server/telnyx/numbers.service";

export async function GET() {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;

  try {
    const data = await listPhoneNumbersInventory();
    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to load Telnyx phone numbers" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  try {
    const body = await req.json();
    const out = await purchaseNewNumbers({
      phoneNumbers: Array.isArray(body?.phoneNumbers) ? body.phoneNumbers : [],
      messagingProfileId: body?.messagingProfileId ?? null,
      campaignId: body?.campaignId ?? null,
      voiceForwardsTo: body?.voiceForwardsTo ?? null,
      assignedOwnerLabel: body?.assignedOwnerLabel ?? null,
      purposeNote: body?.purposeNote ?? null,
      productOverride: body?.productOverride ?? null,
    });

    await recordAuditLog({
      actor: guard.actor,
      category: "numbers",
      action: "telnyx.numbers.purchase",
      summary: `${guard.actor.email} purchased ${out.phoneNumbers.length} Telnyx number(s): ${out.phoneNumbers.join(", ")}`,
      targetType: "phone_number",
      targetId: out.phoneNumbers.join(", "),
      metadata: {
        phoneNumbers: out.phoneNumbers,
        orderId: out.order?.id ?? null,
      },
    });

    return NextResponse.json(out);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to purchase phone number(s)" },
      { status: 400 }
    );
  }
}
