import { NextRequest, NextResponse } from "next/server";
import { recordAuditLog, requireAdmin } from "@/lib/auth/guards";
import { telnyxClient } from "@/server/telnyx/telnyx-client";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ invoiceId: string }> }
) {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  try {
    const { invoiceId } = await context.params;
    const cleanId = decodeURIComponent(invoiceId).trim();
    if (!cleanId) {
      return NextResponse.json(
        { error: "Invoice ID is required" },
        { status: 400 }
      );
    }

    const link = await telnyxClient.getInvoiceDownloadLink(cleanId);

    await recordAuditLog({
      actor: guard.actor,
      category: "billing",
      action: "telnyx.billing.download_invoice",
      summary: `${guard.actor.email} downloaded official Telnyx PDF invoice (${link.periodStart ?? cleanId})`,
      targetType: "telnyx_invoice",
      targetId: cleanId,
      metadata: {
        invoiceId: link.invoiceId,
        periodStart: link.periodStart,
        periodEnd: link.periodEnd,
      },
    });

    return NextResponse.json(link);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to generate invoice download link" },
      { status: 400 }
    );
  }
}
