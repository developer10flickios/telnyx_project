import { NextRequest, NextResponse } from "next/server";
import { recordAuditLog, requireAdmin, requireSession } from "@/lib/auth/guards";
import { getSyncStatus, runTelnyxSync } from "@/server/telnyx/sync.service";

export const maxDuration = 60;

export async function GET() {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;

  try {
    const status = await getSyncStatus();
    return NextResponse.json(status);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to fetch sync status" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  try {
    const body = await req.json().catch(() => ({}));
    const mode = body?.mode === "full" ? "full" : "quick";
    const status = await runTelnyxSync({ mode });

    await recordAuditLog({
      actor: guard.actor,
      category: "sync",
      action: `telnyx.sync.${mode}`,
      summary: `${guard.actor.email} ran ${mode === "full" ? "Full 30-Day Deep Sync" : "Quick Telnyx Sync"} (${status.counts.liveNumbers} numbers, ${status.counts.messages} SMS, ${status.counts.calls} calls)`,
      targetType: "sync",
      metadata: { counts: status.counts },
    });

    return NextResponse.json(status);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Telnyx sync failed" },
      { status: 500 }
    );
  }
}
