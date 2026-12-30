"use client";

import {
  ChevronDown,
  ChevronUp,
  CreditCard,
  HelpCircle,
  PieChart as PieChartIcon,
  Receipt,
  Wallet,
  Zap,
} from "lucide-react";
import { useState } from "react";
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/surface";
import {
  formatNumber,
  formatRelativeAge,
  formatUsd,
} from "@/lib/utils";
import type {
  BillingCostCategoryFilter,
  PricingUnitMode,
  TelnyxBillingOverviewResponse,
} from "@/types/telnyx";
import {
  COST_CATEGORY_OPTIONS,
  scaleByUnitMode,
  unitSuffix,
  type ScopedPricingMetrics,
} from "./pricing-filter-logic";

export function PricingOverviewTab({
  data,
  metrics,
  unitMode,
  costCategory,
  onSelectCostCategory,
  onDrillIntoMonth,
}: {
  data: TelnyxBillingOverviewResponse;
  metrics: ScopedPricingMetrics;
  unitMode: PricingUnitMode;
  costCategory: BillingCostCategoryFilter;
  onSelectCostCategory: (next: BillingCostCategoryFilter) => void;
  onDrillIntoMonth: (monthKey: string) => void;
}) {
  const [showHowItWorks, setShowHowItWorks] = useState(true);
  const m = data.selectedMonthSummary;
  const monthsCount = Math.max(1, m.monthsCount);

  const activeCatLabel =
    COST_CATEGORY_OPTIONS.find((c) => c.value === costCategory)?.shortLabel ??
    "All Costs";

  return (
    <div className="space-y-5">
      {/* MAIN CHARTS GRID: DONUT BREAKDOWN + HISTORICAL SPEND TREND */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* LEFT (5 COLS): WHERE YOUR MONEY GOES (PLAIN-ENGLISH DONUT + CLICKABLE BARS) */}
        <Card className="flex flex-col xl:col-span-5">
          <CardHeader className="flex flex-row items-start justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <PieChartIcon className="h-4 w-4 text-primary" />
                Where the Money Goes
              </CardTitle>
              <CardDescription>
                Plain-English split for {m.label}. Click any category below to
                isolate it across the hub.
              </CardDescription>
            </div>
            {costCategory !== "all" ? (
              <button
                type="button"
                onClick={() => onSelectCostCategory("all")}
                className="rounded-lg border border-border bg-muted/60 px-2.5 py-1 text-xs font-semibold text-foreground hover:bg-accent cursor-pointer"
              >
                Show All
              </button>
            ) : null}
          </CardHeader>

          <CardContent className="flex flex-1 flex-col justify-between gap-4">
            {metrics.donutSlices.length > 0 ? (
              <>
                <div className="relative h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={metrics.donutSlices}
                        dataKey="amount"
                        nameKey="label"
                        cx="50%"
                        cy="50%"
                        innerRadius={56}
                        outerRadius={82}
                        paddingAngle={2}
                      >
                        {metrics.donutSlices.map((s) => (
                          <Cell
                            key={s.id}
                            fill={s.color}
                            className="cursor-pointer outline-none"
                            onClick={() =>
                              onSelectCostCategory(
                                costCategory === s.categoryKey
                                  ? "all"
                                  : s.categoryKey
                              )
                            }
                          />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(value: any, name: any) => [
                          formatUsd(Number(value || 0)),
                          String(name),
                        ]}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  {/* Center total callout */}
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                      {activeCatLabel}
                    </span>
                    <span className="font-mono text-lg font-bold text-foreground">
                      {formatUsd(metrics.totalSpend)}
                    </span>
                  </div>
                </div>

                {/* Plain-English Breakdown List */}
                <div className="space-y-2">
                  {metrics.donutSlices.map((slice) => {
                    const isSelected = costCategory === slice.categoryKey;
                    const rateEq = scaleByUnitMode(
                      slice.amount / monthsCount,
                      unitMode
                    );
                    return (
                      <button
                        key={slice.id}
                        type="button"
                        onClick={() =>
                          onSelectCostCategory(
                            isSelected ? "all" : slice.categoryKey
                          )
                        }
                        className={`flex w-full items-center justify-between gap-3 rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                          isSelected
                            ? "border-primary bg-primary/[0.06]"
                            : "border-border/80 bg-card hover:bg-accent/50"
                        }`}
                      >
                        <div className="flex min-w-0 items-start gap-2.5">
                          <span
                            className="mt-1.5 h-3 w-3 shrink-0 rounded-full"
                            style={{ backgroundColor: slice.color }}
                          />
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-semibold text-foreground">
                              {slice.label}
                            </p>
                            <p className="truncate text-[11.5px] text-muted-foreground">
                              {slice.plainSubtitle}
                            </p>
                          </div>
                        </div>

                        <div className="shrink-0 text-right">
                          <p className="font-mono text-[13.5px] font-bold text-foreground">
                            {formatUsd(slice.amount)}
                          </p>
                          <p className="font-mono text-[11px] text-muted-foreground">
                            {slice.pct.toFixed(1)}% · {formatUsd(rateEq)}
                            {unitSuffix(unitMode)}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="flex h-60 items-center justify-center rounded-xl border border-dashed border-border text-sm text-muted-foreground">
                No charges recorded for the selected filter combination.
              </div>
            )}
          </CardContent>
        </Card>

        {/* RIGHT (7 COLS): MONTHLY & MULTI-YEAR SPEND COMPOSITION TREND */}
        <Card className="flex flex-col xl:col-span-7">
          <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle>
                Monthly Spend Trend vs Wallet Auto-Recharges
              </CardTitle>
              <CardDescription>
                {metrics.isScoped
                  ? `Showing ${activeCatLabel} trend (${metrics.filteredTrend.length} months). Click any bar to inspect that single month.`
                  : `Stacked monthly consumption (${metrics.filteredTrend.length} months cached) vs Prepaid Wallet Top-Up charges. Click any bar to drill into that month.`}
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="purple">
                Fixed: {formatUsd(metrics.fixedSpend)}
              </Badge>
              <Badge variant="info">
                Traffic: {formatUsd(metrics.meteredSpend)}
              </Badge>
              {!metrics.isScoped ? (
                <Badge variant="success">
                  Top-Ups: {formatUsd(m.paymentsAmount)}
                </Badge>
              ) : null}
            </div>
          </CardHeader>

          <CardContent className="flex flex-1 flex-col justify-between">
            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                {metrics.isScoped ? (
                  <ComposedChart
                    data={metrics.filteredTrend}
                    onClick={(state: any) => {
                      const clickedKey =
                        state?.activePayload?.[0]?.payload?.monthKey;
                      if (clickedKey) onDrillIntoMonth(clickedKey);
                    }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="currentColor"
                      className="text-border"
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11 }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11 }}
                      tickLine={false}
                      tickFormatter={(v) => `$${v}`}
                    />
                    <Tooltip
                      formatter={(value: any, name: any) => [
                        formatUsd(Number(value || 0)),
                        String(name),
                      ]}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar
                      dataKey="focusedSpend"
                      name={`${activeCatLabel} Spend`}
                      radius={[6, 6, 0, 0]}
                      className="cursor-pointer"
                    >
                      {metrics.filteredTrend.map((pt) => (
                        <Cell
                          key={pt.monthKey}
                          fill={pt.inSelectedPeriod ? "#2563eb" : "#94a3b8"}
                          fillOpacity={pt.inSelectedPeriod ? 0.95 : 0.45}
                        />
                      ))}
                    </Bar>
                  </ComposedChart>
                ) : (
                  <ComposedChart
                    data={metrics.filteredTrend}
                    onClick={(state: any) => {
                      const clickedKey =
                        state?.activePayload?.[0]?.payload?.monthKey;
                      if (clickedKey) onDrillIntoMonth(clickedKey);
                    }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="currentColor"
                      className="text-border"
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11 }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11 }}
                      tickLine={false}
                      tickFormatter={(v) => `$${v}`}
                    />
                    <Tooltip
                      formatter={(value: any, name: any) => [
                        formatUsd(Number(value || 0)),
                        String(name),
                      ]}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar
                      dataKey="didMrc"
                      name="Phone Numbers ($1-$2/mo)"
                      stackId="spend"
                      fill="#3b82f6"
                      className="cursor-pointer"
                    />
                    <Bar
                      dataKey="addonsMrc"
                      name="Add-ons (CNAM / CF / SMS)"
                      stackId="spend"
                      fill="#8b5cf6"
                      className="cursor-pointer"
                    />
                    <Bar
                      dataKey="campaign10DlcMrc"
                      name="10DLC Compliance ($10/mo)"
                      stackId="spend"
                      fill="#ec4899"
                      className="cursor-pointer"
                    />
                    <Bar
                      dataKey="otcAndOtherFixed"
                      name="New Setup Fees (OTC)"
                      stackId="spend"
                      fill="#f59e0b"
                      className="cursor-pointer"
                    />
                    <Bar
                      dataKey="smsUsageCost"
                      name="SMS Traffic + Carrier Fees"
                      stackId="spend"
                      fill="#0ea5e9"
                      className="cursor-pointer"
                    />
                    <Bar
                      dataKey="voiceUsageCost"
                      name="Voice Call Minutes"
                      stackId="spend"
                      fill="#14b8a6"
                      className="cursor-pointer"
                    />
                    <Line
                      type="monotone"
                      dataKey="paymentsAmount"
                      name="Wallet Auto-Recharges"
                      stroke="#10b981"
                      strokeWidth={2.5}
                      dot={{ r: 3.5 }}
                    />
                  </ComposedChart>
                )}
              </ResponsiveContainer>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/80 bg-muted/40 px-3.5 py-2 text-xs text-muted-foreground">
              <span>
                Tip: Click any bar to switch directly to that month’s detailed
                breakdown.
              </span>
              {data.lastBillingSyncAt ? (
                <span className="font-medium">
                  Ledger synced {formatRelativeAge(data.lastBillingSyncAt)}
                </span>
              ) : null}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* COLLAPSIBLE PLAIN-ENGLISH GUIDE: HOW TELNYX WALLET & BILLING WORKS */}
      <Card className="overflow-hidden border-primary/20">
        <button
          type="button"
          onClick={() => setShowHowItWorks((v) => !v)}
          className="flex w-full items-center justify-between gap-3 bg-primary/[0.03] px-5 py-3.5 text-left transition-colors hover:bg-primary/[0.06] cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <HelpCircle className="h-4 w-4 text-primary" />
            <div>
              <span className="text-sm font-bold text-foreground">
                How Telnyx Billing Works (Plain-English Wallet & Deduction Flow)
              </span>
              <span className="ml-2 hidden text-xs text-muted-foreground sm:inline">
                Why Wallet Top-Ups ({formatUsd(m.paymentsAmount)}) differ from
                Actual Consumed Cost ({formatUsd(m.totalConsumptionCost)})
              </span>
            </div>
          </div>
          {showHowItWorks ? (
            <ChevronUp className="h-4 w-4 text-muted-foreground" />
          ) : (
            <ChevronDown className="h-4 w-4 text-muted-foreground" />
          )}
        </button>

        {showHowItWorks ? (
          <CardContent className="grid grid-cols-1 gap-3.5 border-t border-border lg:grid-cols-4">
            {/* Step 1 */}
            <div className="rounded-xl border border-emerald-600/25 bg-emerald-500/[0.05] p-3.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                  <CreditCard className="h-3.5 w-3.5" />
                  1. Card Auto-Topup
                </span>
                <Badge
                  variant={data.autoRecharge?.enabled ? "success" : "danger"}
                >
                  {data.autoRecharge?.enabled ? "Auto ON" : "Manual"}
                </Badge>
              </div>
              <p className="mt-2 font-mono text-xl font-bold text-foreground">
                {formatUsd(m.paymentsAmount)}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Deposited across {m.paymentsCount} card charge
                {m.paymentsCount === 1 ? "" : "s"} in {m.label}.
              </p>
              {data.autoRecharge ? (
                <p className="mt-2 text-[11.5px] font-medium text-foreground/85">
                  When wallet drops below{" "}
                  <strong>{formatUsd(data.autoRecharge.thresholdAmount)}</strong>
                  , Telnyx adds{" "}
                  <strong>+{formatUsd(data.autoRecharge.rechargeAmount)}</strong>
                  .
                </p>
              ) : null}
            </div>

            {/* Step 2 */}
            <div className="rounded-xl border border-sky-600/25 bg-sky-500/[0.05] p-3.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sky-900 dark:text-sky-300">
                  <Wallet className="h-3.5 w-3.5" />
                  2. Prepaid Wallet
                </span>
                <Badge variant="info">{data.wallet?.currency || "USD"}</Badge>
              </div>
              <p className="mt-2 font-mono text-xl font-bold text-foreground">
                {data.wallet ? formatUsd(data.wallet.balance) : "—"}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Live balance sitting in your Telnyx wallet right now.
              </p>
              {data.wallet && data.autoRecharge?.enabled ? (
                <p className="mt-2 text-[11.5px] font-medium text-foreground/85">
                  <strong>
                    {formatUsd(
                      Math.max(
                        0,
                        data.wallet.balance - data.autoRecharge.thresholdAmount
                      )
                    )}
                  </strong>{" "}
                  runway left before next recharge triggers.
                </p>
              ) : null}
            </div>

            {/* Step 3 */}
            <div className="rounded-xl border border-violet-600/25 bg-violet-500/[0.05] p-3.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-violet-900 dark:text-violet-300">
                  <Receipt className="h-3.5 w-3.5" />
                  3. Monthly Fixed Rent
                </span>
                <Badge variant="purple">Recurring</Badge>
              </div>
              <p className="mt-2 font-mono text-xl font-bold text-foreground">
                {formatUsd(m.totalFixedCost)}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Deducted monthly for active numbers, 10DLC campaigns & add-ons.
              </p>
              <p className="mt-2 text-[11.5px] font-medium text-foreground/85">
                Numbers {formatUsd(m.didMrcTotal)} · 10DLC{" "}
                {formatUsd(m.campaign10DlcMrcTotal)} · Add-ons{" "}
                {formatUsd(m.addonsMrcTotal)}
              </p>
            </div>

            {/* Step 4 */}
            <div className="rounded-xl border border-amber-600/25 bg-amber-500/[0.06] p-3.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-950 dark:text-amber-300">
                  <Zap className="h-3.5 w-3.5" />
                  4. Real-Time Traffic
                </span>
                <Badge variant="warning">Pay-Per-Use</Badge>
              </div>
              <p className="mt-2 font-mono text-xl font-bold text-foreground">
                {formatUsd(m.totalMeteredCost)}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Deducted per SMS text ({formatNumber(m.smsParts)} segs) and per
                voice minute.
              </p>
              <p className="mt-2 text-[11.5px] font-medium text-foreground/85">
                SMS Base {formatUsd(m.smsBaseCost)} + Carrier Fees{" "}
                {formatUsd(m.smsCarrierFeeCost)}
              </p>
            </div>
          </CardContent>
        ) : null}
      </Card>
    </div>
  );
}
