import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
import { getOverviewDashboard } from "@/server/telnyx/analytics.service";

export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;

  try {
    const sp = req.nextUrl.searchParams;
    const data = await getOverviewDashboard({
      preset: sp.get("preset") ?? undefined,
      from: sp.get("from") ?? undefined,
      to: sp.get("to") ?? undefined,
    });
    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to load overview dashboard" },
      { status: 500 }
    );
  }
}
