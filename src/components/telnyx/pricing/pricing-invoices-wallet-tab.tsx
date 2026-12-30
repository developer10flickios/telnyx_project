"use client";

import {
  CreditCard,
  ExternalLink,
  FileText,
  Layers,
  Lock,
  Wallet,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/surface";
import { formatUsd } from "@/lib/utils";
import type { TelnyxBillingOverviewResponse } from "@/types/telnyx";

export function PricingInvoicesWalletTab({
  data,
  isAdmin,
  downloadingInvId,
  onDownloadInvoice,
  onInspectMonth,
}: {
  data: TelnyxBillingOverviewResponse;
  isAdmin: boolean;
  downloadingInvId: string | null;
  onDownloadInvoice: (invoiceId: string) => void;
  onInspectMonth: (monthKey: string) => void;
}) {
  const [invSearch, setInvSearch] = useState("");
  const [scopeToPeriod, setScopeToPeriod] = useState(false);

  const m = data.selectedMonthSummary;

  const filteredInvoices = useMemo(() => {
    const needle = invSearch.trim().toLowerCase();
    return data.invoices.filter((inv) => {
      if (scopeToPeriod && !inv.inSelectedPeriod) return false;
      if (!needle) return true;
      return [inv.monthKey, inv.periodStart, inv.periodEnd, inv.invoiceId]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [data.invoices, invSearch, scopeToPeriod]);

  const runwayBeforeTopup =
    data.wallet && data.autoRecharge?.enabled
      ? Math.max(0, data.wallet.balance - data.autoRecharge.thresholdAmount)
      : null;

  return (
    <div className="space-y-5">
      {/* WALLET & AUTO-RECHARGE RECONCILIATION CARDS */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card>
          <CardContent className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sky-900 dark:text-sky-300">
                <Wallet className="h-3.5 w-3.5" />
                Live Prepaid Wallet
              </span>
              <Badge variant="info">{data.wallet?.currency || "USD"}</Badge>
            </div>
            <p className="font-mono text-2xl font-bold text-foreground">
              {data.wallet ? formatUsd(data.wallet.balance) : "—"}
            </p>
            <p className="text-xs text-muted-foreground">
              Available Credit:{" "}
              <strong className="text-foreground">
                {data.wallet ? formatUsd(data.wallet.availableCredit) : "—"}
              </strong>{" "}
              · Pending: {formatUsd(data.wallet?.pending ?? 0)}
            </p>
            {runwayBeforeTopup !== null ? (
              <p className="rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-xs text-foreground/85">
                <strong>{formatUsd(runwayBeforeTopup)}</strong> burn left before
                next +{formatUsd(data.autoRecharge?.rechargeAmount ?? 0)} top-up
              </p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                <CreditCard className="h-3.5 w-3.5" />
                Auto-Recharge Rule
              </span>
              <Badge
                variant={data.autoRecharge?.enabled ? "success" : "danger"}
              >
                {data.autoRecharge?.enabled ? "Enabled" : "Disabled"}
              </Badge>
            </div>
            <p className="font-mono text-2xl font-bold text-foreground">
              {data.autoRecharge
                ? `+${formatUsd(data.autoRecharge.rechargeAmount)}`
                : "—"}
            </p>
            <p className="text-xs text-muted-foreground">
              Triggers automatically whenever wallet drops below{" "}
              <strong className="text-foreground">
                {formatUsd(data.autoRecharge?.thresholdAmount ?? 0)}
              </strong>
              .
            </p>
            <p className="rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-xs text-foreground/85">
              {m.label}: {m.paymentsCount} top-up charge
              {m.paymentsCount === 1 ? "" : "s"} totaling{" "}
              <strong>{formatUsd(m.paymentsAmount)}</strong>
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-violet-900 dark:text-violet-300">
                <Layers className="h-3.5 w-3.5" />
                Deposits vs Actual Bill ({m.label})
              </span>
              <Badge
                variant={m.netWalletDelta >= 0 ? "success" : "secondary"}
              >
                {m.netWalletDelta >= 0 ? "Net Wallet +" : "Wallet Drawdown"}
              </Badge>
            </div>
            <p className="font-mono text-2xl font-bold text-foreground">
              {m.netWalletDelta >= 0 ? "+" : ""}
              {formatUsd(m.netWalletDelta)}
            </p>
            <p className="text-xs text-muted-foreground">
              Top-Ups Paid (<strong>{formatUsd(m.paymentsAmount)}</strong>)
              minus Actual Consumed Bill (
              <strong>{formatUsd(m.totalConsumptionCost)}</strong>).
            </p>
            {data.billingGroups.length > 0 ? (
              <p className="truncate rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-xs text-foreground/85">
                Billing Groups:{" "}
                {data.billingGroups.map((g) => g.name).join(", ")}
              </p>
            ) : (
              <p className="rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground">
                Positive delta stays in your wallet for next cycle.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* OFFICIAL TELNYX MONTHLY PDF INVOICES TABLE */}
      <Card className="overflow-hidden">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>
              Official Telnyx Monthly PDF Invoices (/v2/invoices)
            </CardTitle>
            <CardDescription>
              Monthly financial statements issued by Telnyx.{" "}
              {isAdmin
                ? "Click Download PDF to open the signed official invoice document."
                : "Official PDF downloads are restricted to Admin accounts."}
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-border bg-card p-1">
              <button
                type="button"
                onClick={() => setScopeToPeriod(false)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  !scopeToPeriod
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                All ({data.invoices.length})
              </button>
              <button
                type="button"
                onClick={() => setScopeToPeriod(true)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  scopeToPeriod
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Selected Period
              </button>
            </div>

            <Input
              value={invSearch}
              onChange={(e) => setInvSearch(e.target.value)}
              placeholder="Filter YYYY-MM or Invoice UUID…"
              className="h-9 w-full sm:w-64"
            />
          </div>
        </CardHeader>

        <div className="overflow-x-auto">
          <table className="min-w-[940px] w-full text-left text-sm">
            <thead className="border-b border-border bg-muted/70 text-xs font-semibold uppercase tracking-wider text-foreground/80">
              <tr>
                <th className="px-4 py-2.5">Billing Period</th>
                <th className="px-4 py-2.5">Invoice UUID</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Fixed Rent + OTC</th>
                <th className="px-4 py-2.5 text-right">SMS + Voice Traffic</th>
                <th className="px-4 py-2.5 text-right">Total Spend</th>
                <th className="px-4 py-2.5 text-right">Top-Up Payments</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredInvoices.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-4 py-8 text-center text-sm text-muted-foreground"
                  >
                    No invoices match the selected filter.
                  </td>
                </tr>
              ) : (
                filteredInvoices.map((inv) => (
                  <tr
                    key={inv.invoiceId}
                    className={`hover:bg-accent/35 ${
                      inv.inSelectedPeriod ? "bg-primary/[0.02]" : ""
                    }`}
                  >
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2 font-semibold text-foreground">
                        <span>
                          {inv.periodStart} → {inv.periodEnd}
                        </span>
                        {inv.inSelectedPeriod ? (
                          <Badge variant="default">In Period</Badge>
                        ) : null}
                      </div>
                      <div className="font-mono text-xs text-muted-foreground">
                        Cycle {inv.monthKey}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs">
                      {inv.invoiceId}
                    </td>
                    <td className="px-4 py-3.5">
                      <Badge variant={inv.paid ? "success" : "warning"}>
                        {inv.paid ? "PAID" : "OPEN"}
                      </Badge>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono">
                      {inv.fixedCostTotal !== null
                        ? formatUsd(inv.fixedCostTotal)
                        : "—"}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono">
                      {inv.meteredCostTotal !== null
                        ? formatUsd(inv.meteredCostTotal)
                        : "—"}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono font-bold">
                      {inv.estimatedTotalSpend !== null
                        ? formatUsd(inv.estimatedTotalSpend)
                        : "—"}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                      {inv.paymentsTotal !== null
                        ? formatUsd(inv.paymentsTotal)
                        : "—"}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        {inv.fixedCostTotal !== null ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => onInspectMonth(inv.monthKey)}
                          >
                            Inspect Month
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={
                            !isAdmin || downloadingInvId === inv.invoiceId
                          }
                          title={
                            isAdmin
                              ? "Download official signed Telnyx PDF invoice"
                              : "Admin role required to download official PDF invoices"
                          }
                          onClick={() => onDownloadInvoice(inv.invoiceId)}
                        >
                          {isAdmin ? (
                            <FileText className="h-3.5 w-3.5" />
                          ) : (
                            <Lock className="h-3.5 w-3.5" />
                          )}
                          {downloadingInvId === inv.invoiceId
                            ? "Opening…"
                            : "Download PDF"}
                          {isAdmin ? (
                            <ExternalLink className="h-3 w-3 opacity-60" />
                          ) : null}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
