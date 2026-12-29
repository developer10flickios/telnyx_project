import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
import { queryVoiceCallsAndForwarding } from "@/server/telnyx/analytics.service";

export async function GET(req: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;

  try {
    const sp = req.nextUrl.searchParams;
    const data = await queryVoiceCallsAndForwarding({
      preset: sp.get("preset") ?? undefined,
      from: sp.get("from") ?? undefined,
      to: sp.get("to") ?? undefined,
      direction: sp.get("direction") ?? undefined,
      phone: sp.get("phone") ?? undefined,
      product: sp.get("product") ?? undefined,
      recordType: sp.get("recordType") ?? undefined,
      status: sp.get("status") ?? undefined,
      q: sp.get("q") ?? undefined,
      page: Number(sp.get("page") || 1),
      pageSize: Number(sp.get("pageSize") || 30),
    });
    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to load voice call logs" },
      { status: 500 }
    );
  }
}
