"use client";

import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  Receipt,
  TrendingDown,
  Wallet,
  Zap,
} from "lucide-react";
import { Badge, Card } from "@/components/ui/surface";
import {
  formatDurationSec,
  formatNumber,
  formatUsd,
} from "@/lib/utils";
import type {
  PricingUnitMode,
  TelnyxBillingOverviewResponse,
} from "@/types/telnyx";
import {
  scaleByUnitMode,
  unitSuffix,
  type ScopedPricingMetrics,
} from "./pricing-filter-logic";

export function PricingHeroKpis({
  data,
  metrics,
  unitMode,
  onOpenOptimizer,
  onOpenWallet,
}: {
  data: TelnyxBillingOverviewResponse;
  metrics: ScopedPricingMetrics;
  unitMode: PricingUnitMode;
  onOpenOptimizer: () => void;
  onOpenWallet: () => void;
}) {
  const m = data.selectedMonthSummary;
  const cmp = !metrics.isScoped ? m.comparison : null;

  const fixedSharePct =
    metrics.totalSpend > 0
      ? Math.round((metrics.fixedSpend / metrics.totalSpend) * 100)
      : 0;
  const meteredSharePct =
    metrics.totalSpend > 0
      ? Math.round((metrics.meteredSpend / metrics.totalSpend) * 100)
      : 0;

  const primaryProjection =
    unitMode === "yearly" ? metrics.annualizedRunRate : metrics.monthlyRunRate;
  const secondaryProjection =
    unitMode === "yearly" ? metrics.monthlyRunRate : metrics.annualizedRunRate;

  const primarySavings = scaleByUnitMode(
    metrics.scopedOptimizer.totalPotentialMonthlySavings,
    unitMode
  );
  const secondarySavings =
    unitMode === "yearly"
      ? metrics.scopedOptimizer.totalPotentialMonthlySavings
      : metrics.scopedOptimizer.totalPotentialAnnualSavings;

  const totalOptimizableCount =
    metrics.scopedOptimizer.unusedCnam.count +
    metrics.scopedOptimizer.unusedCallForwarding.count +
    metrics.scopedOptimizer.idleUnlockedNumbers.count;

  return (
    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
      {/* CARD 1: ACTUAL CONSUMED TELNYX BILL */}
      <Card className="relative flex flex-col justify-between border-primary/30 bg-primary/[0.03] p-4">
        <div>
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-primary">
                Actual Cost Consumed
              </p>
              <p className="mt-0.5 text-[11.5px] font-medium text-muted-foreground">
                {m.label}
              </p>
            </div>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
              <Wallet className="h-4 w-4" />
            </div>
          </div>

          <p className="mt-2.5 font-mono text-2xl font-bold tracking-tight text-foreground">
            {formatUsd(metrics.totalSpend)}
          </p>

          {m.monthsCount > 1 ? (
            <p className="mt-0.5 text-xs font-semibold text-foreground/85">
              Avg {formatUsd(metrics.monthlyAverageSpend)}/mo across{" "}
              {m.monthsCount} months
            </p>
          ) : (
            <p className="mt-0.5 text-xs font-medium text-muted-foreground">
              Real usage + line rent (not wallet deposit)
            </p>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-1.5 border-t border-border/80 pt-2.5 text-xs">
          {cmp && cmp.deltaPct !== null ? (
            <span
              className={`inline-flex items-center gap-0.5 font-semibold ${
                cmp.deltaAmount > 0
                  ? "text-amber-700 dark:text-amber-300"
                  : "text-emerald-700 dark:text-emerald-300"
              }`}
            >
              {cmp.deltaAmount > 0 ? (
                <ArrowUpRight className="h-3.5 w-3.5" />
              ) : (
                <ArrowDownRight className="h-3.5 w-3.5" />
              )}
              {cmp.deltaAmount > 0 ? "+" : ""}
              {cmp.deltaPct.toFixed(1)}% vs {cmp.prevLabel}
            </span>
          ) : metrics.isScoped ? (
            <Badge variant="default">Filtered View</Badge>
          ) : (
            <span className="text-muted-foreground">Current billing scope</span>
          )}

          {!metrics.isScoped ? (
            <button
              type="button"
              onClick={onOpenWallet}
              className="font-mono text-[11.5px] font-semibold text-primary underline-offset-2 hover:underline cursor-pointer"
            >
              Top-ups: {formatUsd(m.paymentsAmount)}
            </button>
          ) : null}
        </div>
      </Card>

      {/* CARD 2: FIXED MONTHLY RENT (MRC + OTC) */}
      <Card className="flex flex-col justify-between p-4">
        <div>
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Fixed Line & Plan Rent
              </p>
              <p className="mt-0.5 text-[11.5px] font-medium text-muted-foreground">
                Numbers, 10DLC & Paid Add-ons
              </p>
            </div>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-500/14 text-violet-700 dark:text-violet-300">
              <Receipt className="h-4 w-4" />
            </div>
          </div>

          <div className="mt-2.5 flex items-baseline gap-2">
            <p className="font-mono text-2xl font-bold tracking-tight text-foreground">
              {formatUsd(metrics.fixedSpend)}
            </p>
            <Badge variant="purple">{fixedSharePct}% of bill</Badge>
          </div>

          {/* Mini progress bar */}
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-violet-600 transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(4, fixedSharePct))}%` }}
            />
          </div>
        </div>

        <p className="mt-3 border-t border-border/80 pt-2.5 text-[11.5px] font-medium text-muted-foreground">
          Numbers {formatUsd(metrics.didSpend)} · 10DLC{" "}
          {formatUsd(metrics.dlcSpend)} · Add-ons{" "}
          {formatUsd(metrics.addonsSpend)}
        </p>
      </Card>

      {/* CARD 3: PAY-AS-YOU-GO TRAFFIC USAGE */}
      <Card className="flex flex-col justify-between p-4">
        <div>
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Pay-As-You-Go Traffic
              </p>
              <p className="mt-0.5 text-[11.5px] font-medium text-muted-foreground">
                SMS Segments + Voice Minutes
              </p>
            </div>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/14 text-sky-700 dark:text-sky-300">
              <Zap className="h-4 w-4" />
            </div>
          </div>

          <div className="mt-2.5 flex items-baseline gap-2">
            <p className="font-mono text-2xl font-bold tracking-tight text-foreground">
              {formatUsd(metrics.meteredSpend)}
            </p>
            <Badge variant="info">{meteredSharePct}% of bill</Badge>
          </div>

          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-sky-500 transition-all duration-300"
              style={{
                width: `${Math.min(100, Math.max(metrics.meteredSpend > 0 ? 4 : 0, meteredSharePct))}%`,
              }}
            />
          </div>
        </div>

        <p className="mt-3 border-t border-border/80 pt-2.5 text-[11.5px] font-medium text-muted-foreground">
          SMS {formatUsd(metrics.smsUsageSpend)} ({formatNumber(metrics.smsParts)}{" "}
          segs) · Voice {formatUsd(metrics.voiceUsageSpend)} (
          {formatDurationSec(metrics.voiceBilledSec)})
        </p>
      </Card>

      {/* CARD 4: RUN-RATE PROJECTION (/YR OR /MO) */}
      <Card className="flex flex-col justify-between p-4">
        <div>
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                {unitMode === "yearly"
                  ? "Projected Yearly Cost"
                  : "Projected Monthly Pace"}
              </p>
              <p className="mt-0.5 text-[11.5px] font-medium text-muted-foreground">
                Based on live inventory + traffic pace
              </p>
            </div>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/16 text-amber-800 dark:text-amber-300">
              <CalendarClock className="h-4 w-4" />
            </div>
          </div>

          <p className="mt-2.5 font-mono text-2xl font-bold tracking-tight text-foreground">
            {formatUsd(primaryProjection)}
            <span className="ml-1 font-sans text-sm font-semibold text-muted-foreground">
              {unitSuffix(unitMode)}
            </span>
          </p>

          <p className="mt-0.5 text-xs font-semibold text-foreground/80">
            Equivalent to {formatUsd(secondaryProjection)}
            {unitMode === "yearly" ? "/mo" : "/yr"}
          </p>
        </div>

        <p className="mt-3 border-t border-border/80 pt-2.5 text-[11.5px] font-medium text-muted-foreground">
          Wallet balance:{" "}
          <strong className="text-foreground">
            {data.wallet ? formatUsd(data.wallet.balance) : "—"}
          </strong>{" "}
          ({data.autoRecharge?.enabled ? "Auto-Topup ON" : "Manual Topup"})
        </p>
      </Card>

      {/* CARD 5: ACTIONABLE WASTED-SPEND SAVINGS */}
      <Card
        onClick={onOpenOptimizer}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onOpenOptimizer();
          }
        }}
        className="flex flex-col justify-between border-emerald-600/30 bg-emerald-500/[0.04] p-4 transition-colors hover:border-emerald-600/60 hover:bg-emerald-500/[0.08] cursor-pointer"
      >
        <div>
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                Recoverable Savings
              </p>
              <p className="mt-0.5 text-[11.5px] font-medium text-muted-foreground">
                Unused add-ons & idle 30d+ numbers
              </p>
            </div>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/16 text-emerald-700 dark:text-emerald-300">
              <TrendingDown className="h-4 w-4" />
            </div>
          </div>

          <p className="mt-2.5 font-mono text-2xl font-bold tracking-tight text-emerald-800 dark:text-emerald-300">
            {formatUsd(primarySavings)}
            <span className="ml-1 font-sans text-sm font-semibold">
              {unitSuffix(unitMode)}
            </span>
          </p>

          <p className="mt-0.5 text-xs font-semibold text-foreground/80">
            Save {formatUsd(secondarySavings)}
            {unitMode === "yearly" ? "/mo" : "/yr"} ({totalOptimizableCount}{" "}
            flagged items)
          </p>
        </div>

        <div className="mt-3 flex items-center justify-between border-t border-emerald-600/20 pt-2.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
          <span>Open Cost Savings Optimizer</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </div>
      </Card>
    </div>
  );
}
