import { NextRequest, NextResponse } from "next/server";
import { recordAuditLog, requireSession } from "@/lib/auth/guards";
import { hydrateNumbersLiveBatch } from "@/server/telnyx/numbers.service";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;

  try {
    const body = await req.json();
    const phoneNumbers = Array.isArray(body?.phoneNumbers)
      ? body.phoneNumbers
      : [];
    const out = await hydrateNumbersLiveBatch({
      phoneNumbers,
      perNumberLimit: Number(body?.perNumberLimit) || 3,
    });

    await recordAuditLog({
      actor: guard.actor,
      category: "sync",
      action: "telnyx.numbers.hydrate_batch",
      summary: `${guard.actor.email} hydrated live Telnyx history for ${out.hydratedDigits.length} phone numbers`,
      targetType: "phone_number_batch",
      targetId: `${out.hydratedDigits.length} numbers`,
      metadata: { count: out.hydratedDigits.length },
    });

    return NextResponse.json(out);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Live hydration failed" },
      { status: 500 }
    );
  }
}
