import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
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
    return NextResponse.json(out);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Live hydration failed" },
      { status: 500 }
    );
  }
}
