import { NextRequest, NextResponse } from "next/server";
import { recordAuditLog, requireAdmin, requireSession } from "@/lib/auth/guards";
import {
  queryMessagesAndAnalytics,
  sendTestSmsFromPortal,
} from "@/server/telnyx/analytics.service";

export async function GET(req: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;

  try {
    const sp = req.nextUrl.searchParams;
    const data = await queryMessagesAndAnalytics({
      preset: sp.get("preset") ?? undefined,
      from: sp.get("from") ?? undefined,
      to: sp.get("to") ?? undefined,
      direction: sp.get("direction") ?? undefined,
      status: sp.get("status") ?? undefined,
      product: sp.get("product") ?? undefined,
      phone: sp.get("phone") ?? undefined,
      campaignId: sp.get("campaignId") ?? undefined,
      profileId: sp.get("profileId") ?? undefined,
      carrier: sp.get("carrier") ?? undefined,
      q: sp.get("q") ?? undefined,
      page: Number(sp.get("page") || 1),
      pageSize: Number(sp.get("pageSize") || 30),
    });
    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to load SMS analytics" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  try {
    const body = await req.json();
    const out = await sendTestSmsFromPortal({
      from: String(body?.from ?? ""),
      to: String(body?.to ?? ""),
      text: String(body?.text ?? ""),
    });

    await recordAuditLog({
      actor: guard.actor,
      category: "sms",
      action: "telnyx.messages.send_test_sms",
      summary: `${guard.actor.email} sent test SMS from ${out.from} to ${out.to}`,
      targetType: "message",
      targetId: out.messageUuid,
      metadata: { from: out.from, to: out.to, parts: out.parts },
    });

    return NextResponse.json(out);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to send SMS" },
      { status: 400 }
    );
  }
}
