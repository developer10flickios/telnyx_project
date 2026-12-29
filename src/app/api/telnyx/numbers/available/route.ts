import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
import { telnyxClient } from "@/server/telnyx/telnyx-client";

export async function GET(req: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;

  try {
    const sp = req.nextUrl.searchParams;
    const countryCode = sp.get("country") || "US";
    const areaCode = sp.get("areaCode") || undefined;
    const state = sp.get("state") || undefined;
    const phoneNumberType =
      sp.get("type") === "toll_free" ? "toll_free" : "local";
    const limit = Number(sp.get("limit") || 20);

    const numbers = await telnyxClient.searchAvailableNumbers({
      countryCode,
      areaCode,
      state,
      phoneNumberType,
      features: ["sms", "voice"],
      limit,
    });

    return NextResponse.json({ numbers });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to search available numbers" },
      { status: 400 }
    );
  }
}
