import { NextRequest, NextResponse } from "next/server";
import { recordAuditLog, requireSession } from "@/lib/auth/guards";
import { inspectTelnyxMessage } from "@/server/telnyx/analytics.service";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;

  try {
    const { id } = await context.params;
    const decoded = decodeURIComponent(id);
    const data = await inspectTelnyxMessage(decoded);

    await recordAuditLog({
      actor: guard.actor,
      category: "inspection",
      action: "telnyx.messages.inspect",
      summary: `${guard.actor.email} inspected message UUID ${decoded}`,
      targetType: "message",
      targetId: decoded,
      metadata: {
        liveAvailable: data.liveAvailable,
        direction: data.archived?.direction ?? null,
        from: data.archived?.from ?? null,
        to: data.archived?.to ?? null,
      },
    });

    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Message lookup failed" },
      { status: 404 }
    );
  }
}
