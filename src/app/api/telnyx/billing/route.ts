import { NextRequest, NextResponse } from "next/server";
import {
  recordAuditLog,
  requireAdmin,
  requireSession,
} from "@/lib/auth/guards";
import {
  executeCostOptimizerAction,
  getBillingFlowOverview,
  syncBillingLedger,
} from "@/server/telnyx/billing.service";

export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;

  try {
    const sp = req.nextUrl.searchParams;
    const periodMode = sp.get("periodMode") ?? undefined;
    const month = sp.get("month") ?? undefined;
    const year = sp.get("year") ?? undefined;
    const fromMonth = sp.get("fromMonth") ?? undefined;
    const toMonth = sp.get("toMonth") ?? undefined;
    const data = await getBillingFlowOverview({
      periodMode,
      month,
      year,
      fromMonth,
      toMonth,
      viewerRole: guard.actor.role,
    });
    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to load Telnyx billing flow" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = String(body?.action ?? "").trim();

    if (action === "sync") {
      const guard = await requireSession();
      if (!guard.ok) return guard.response;

      const monthsBack = Math.min(
        24,
        Math.max(1, Number(body?.monthsBack) || 24)
      );
      await syncBillingLedger({
        monthsBack,
        forceRefreshAll: Boolean(body?.forceRefreshAll),
        targetMonths: Array.isArray(body?.targetMonths)
          ? body.targetMonths.map(String)
          : undefined,
      });

      await recordAuditLog({
        actor: guard.actor,
        category: "billing",
        action: "telnyx.billing.sync_ledger",
        summary: `${guard.actor.email} synced ${monthsBack}-month Telnyx billing ledger & usage reports`,
        targetType: "billing_ledger",
        targetId: body?.month ? String(body.month) : `${monthsBack}m`,
        metadata: {
          monthsBack,
          forceRefreshAll: Boolean(body?.forceRefreshAll),
        },
      });

      const data = await getBillingFlowOverview({
        periodMode: body?.periodMode ? String(body.periodMode) : undefined,
        month: body?.month ? String(body.month) : undefined,
        year: body?.year ? String(body.year) : undefined,
        fromMonth: body?.fromMonth ? String(body.fromMonth) : undefined,
        toMonth: body?.toMonth ? String(body.toMonth) : undefined,
        viewerRole: guard.actor.role,
      });
      return NextResponse.json(data);
    }

    if (
      action === "disable_cnam" ||
      action === "disable_call_forwarding"
    ) {
      const adminGuard = await requireAdmin();
      if (!adminGuard.ok) return adminGuard.response;

      const phoneNumbers = Array.isArray(body?.phoneNumbers)
        ? body.phoneNumbers.map(String)
        : [];
      const out = await executeCostOptimizerAction({
        action,
        phoneNumbers,
      });

      const label =
        action === "disable_cnam"
          ? "CNAM Caller ID ($0.40/mo)"
          : "Voice Call Forwarding ($0.20/mo)";

      await recordAuditLog({
        actor: adminGuard.actor,
        category: "billing",
        action: `telnyx.billing.${action}`,
        summary: `${adminGuard.actor.email} disabled unused ${label} on ${out.updatedCount} phone number(s) — saving ~$${out.estimatedMonthlySavings.toFixed(2)}/mo`,
        targetType: "cost_optimizer",
        targetId: phoneNumbers.slice(0, 3).join(", "),
        reason: body?.reason ? String(body.reason) : "Cost Optimizer cleanup",
        metadata: {
          action,
          requestedCount: phoneNumbers.length,
          updatedCount: out.updatedCount,
          estimatedMonthlySavings: out.estimatedMonthlySavings,
          results: out.results,
        },
      });

      return NextResponse.json(out);
    }

    return NextResponse.json(
      { error: `Unsupported billing action: ${action || "none"}` },
      { status: 400 }
    );
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Billing operation failed" },
      { status: 400 }
    );
  }
}
