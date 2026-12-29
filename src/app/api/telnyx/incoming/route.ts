import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
import { queryIncomingSmsLogs } from "@/server/telnyx/analytics.service";

export async function GET(req: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;

  try {
    const sp = req.nextUrl.searchParams;
    const data = await queryIncomingSmsLogs({
      preset: sp.get("preset") ?? undefined,
      from: sp.get("from") ?? undefined,
      to: sp.get("to") ?? undefined,
      phone: sp.get("phone") ?? undefined,
      sender: sp.get("sender") ?? undefined,
      product: sp.get("product") ?? undefined,
      campaignId: sp.get("campaignId") ?? undefined,
      q: sp.get("q") ?? undefined,
      page: Number(sp.get("page") || 1),
      pageSize: Number(sp.get("pageSize") || 30),
    });
    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to load incoming SMS logs" },
      { status: 500 }
    );
  }
}
