import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/guards";
import { inspectTelnyxMessage } from "@/server/telnyx/analytics.service";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;

  try {
    const { id } = await context.params;
    const data = await inspectTelnyxMessage(decodeURIComponent(id));
    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Message lookup failed" },
      { status: 404 }
    );
  }
}
