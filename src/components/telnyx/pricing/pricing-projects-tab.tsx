"use client";

import {
  ArrowRight,
  FolderKanban,
  LayoutGrid,
  Phone,
  Table2,
} from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/surface";
import {
  formatDurationSec,
  formatNumber,
  formatUsd,
} from "@/lib/utils";
import type {
  BillingCostCategoryFilter,
  PricingUnitMode,
  ProductCostAttributionRow,
} from "@/types/telnyx";
import {
  COST_CATEGORY_OPTIONS,
  getProductCategorySpend,
  scaleByUnitMode,
  unitSuffix,
} from "./pricing-filter-logic";

export function PricingProjectsTab({
  periodLabel,
  monthsCount,
  products,
  unitMode,
  costCategory,
  activeProjectFilter,
  onFilterToProject,
  onInspectProjectNumbers,
}: {
  periodLabel: string;
  monthsCount: number;
  products: ProductCostAttributionRow[];
  unitMode: PricingUnitMode;
  costCategory: BillingCostCategoryFilter;
  activeProjectFilter: string;
  onFilterToProject: (product: string) => void;
  onInspectProjectNumbers: (product: string) => void;
}) {
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");

  const safeMonths = Math.max(1, monthsCount);
  const totals = products.reduce(
    (acc, r) => ({
      numbers: acc.numbers + r.numberCount,
      usedNumbers: acc.usedNumbers + r.usedNumbers,
      idleNumbers: acc.idleNumbers + r.idleOrAvailableNumbers,
      baseDidMrc: acc.baseDidMrc + r.baseDidMrc,
      addonsMrc: acc.addonsMrc + r.addonsMrc,
      dlcShare: acc.dlcShare + r.campaign10DlcShare,
      otc: acc.otc + r.otcCost,
      fixedTotal: acc.fixedTotal + r.fixedTotal,
      smsUsage: acc.smsUsage + r.smsUsageCost,
      voiceUsage: acc.voiceUsage + r.voiceUsageCost,
      meteredTotal: acc.meteredTotal + r.meteredTotal,
      totalSpend: acc.totalSpend + r.totalSpend,
      scopedSpend: acc.scopedSpend + getProductCategorySpend(r, costCategory),
    }),
    {
      numbers: 0,
      usedNumbers: 0,
      idleNumbers: 0,
      baseDidMrc: 0,
      addonsMrc: 0,
      dlcShare: 0,
      otc: 0,
      fixedTotal: 0,
      smsUsage: 0,
      voiceUsage: 0,
      meteredTotal: 0,
      totalSpend: 0,
      scopedSpend: 0,
    }
  );

  const catLabel =
    COST_CATEGORY_OPTIONS.find((c) => c.value === costCategory)?.shortLabel ??
    "Total Spend";

  return (
    <div className="space-y-4">
      {/* Section Header + Visual Cards vs Accounting Table Switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-bold text-foreground">
            Spend Breakdown by Convoia Project — {periodLabel}
          </h2>
          <p className="text-xs font-medium text-muted-foreground">
            Shows how much each Convoia product spends on phone numbers, 10DLC
            compliance share, paid add-ons, and SMS/Voice traffic.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Badge variant="default">
            {catLabel}: {formatUsd(totals.scopedSpend)}
          </Badge>
          <div className="inline-flex rounded-xl border border-border bg-card p-1">
            <button
              type="button"
              onClick={() => setViewMode("cards")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                viewMode === "cards"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Visual Cards
            </button>
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                viewMode === "table"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Table2 className="h-3.5 w-3.5" />
              Accounting Table
            </button>
          </div>
        </div>
      </div>

      {/* VIEW 1: EASY-TO-UNDERSTAND VISUAL PROJECT CARDS */}
      {viewMode === "cards" ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {products.map((row) => {
            const focusedCost = getProductCategorySpend(row, costCategory);
            const rateProjection = scaleByUnitMode(
              focusedCost / safeMonths,
              unitMode
            );
            const fixedPct =
              row.totalSpend > 0
                ? Math.round((row.fixedTotal / row.totalSpend) * 100)
                : 0;
            const usagePct = Math.max(0, 100 - fixedPct);
            const isPinned = activeProjectFilter === row.product;

            return (
              <Card
                key={row.product}
                className={`flex flex-col justify-between transition-colors ${
                  isPinned
                    ? "border-primary ring-1 ring-primary/30"
                    : "hover:border-primary/40"
                }`}
              >
                <CardContent className="space-y-4">
                  {/* Top Row: Project Name + Share Badge */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <FolderKanban className="h-4 w-4 shrink-0 text-primary" />
                        <h3 className="truncate text-base font-bold text-foreground">
                          {row.product}
                        </h3>
                      </div>
                      <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Phone className="h-3 w-3" />
                        <span>
                          <strong className="text-foreground">
                            {row.numberCount}
                          </strong>{" "}
                          numbers ({row.usedNumbers} active ·{" "}
                          {row.idleOrAvailableNumbers} idle/spare)
                        </span>
                      </p>
                    </div>
                    <Badge variant="outline" className="font-mono">
                      {row.sharePct.toFixed(1)}% share
                    </Badge>
                  </div>

                  {/* Primary Spend + /mo or /yr pace */}
                  <div className="rounded-xl border border-border/80 bg-muted/35 p-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                          {catLabel} ({periodLabel})
                        </p>
                        <p className="mt-0.5 font-mono text-2xl font-bold text-foreground">
                          {formatUsd(focusedCost)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[11px] font-semibold text-muted-foreground">
                          {unitMode === "yearly" ? "Yearly Pace" : "Monthly Avg"}
                        </p>
                        <p className="font-mono text-sm font-bold text-primary">
                          {formatUsd(rateProjection)}
                          {unitSuffix(unitMode)}
                        </p>
                      </div>
                    </div>

                    {/* Visual Fixed vs Usage Split Bar */}
                    <div className="mt-3">
                      <div className="mb-1 flex justify-between text-[11px] font-medium text-muted-foreground">
                        <span>
                          Fixed Rent: {formatUsd(row.fixedTotal)} ({fixedPct}%)
                        </span>
                        <span>
                          Traffic: {formatUsd(row.meteredTotal)} ({usagePct}%)
                        </span>
                      </div>
                      <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="bg-violet-600"
                          style={{ width: `${fixedPct}%` }}
                          title={`Fixed Rent: ${formatUsd(row.fixedTotal)}`}
                        />
                        <div
                          className="bg-sky-500"
                          style={{ width: `${usagePct}%` }}
                          title={`Traffic Usage: ${formatUsd(row.meteredTotal)}`}
                        />
                      </div>
                    </div>
                  </div>

                  {/* 4 Plain-English Mini Buckets */}
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-lg border border-border/70 px-2.5 py-2">
                      <span className="text-muted-foreground">
                        Numbers Rent
                      </span>
                      <p className="mt-0.5 font-mono font-bold text-foreground">
                        {formatUsd(row.baseDidMrc)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border/70 px-2.5 py-2">
                      <span className="text-muted-foreground">
                        10DLC + Add-ons
                      </span>
                      <p className="mt-0.5 font-mono font-bold text-foreground">
                        {formatUsd(row.campaign10DlcShare + row.addonsMrc)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border/70 px-2.5 py-2">
                      <span className="text-muted-foreground">
                        SMS ({formatNumber(row.smsParts)} segs)
                      </span>
                      <p className="mt-0.5 font-mono font-bold text-foreground">
                        {formatUsd(row.smsUsageCost)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border/70 px-2.5 py-2">
                      <span className="text-muted-foreground">
                        Voice ({formatDurationSec(row.voiceBilledSec)})
                      </span>
                      <p className="mt-0.5 font-mono font-bold text-foreground">
                        {formatUsd(row.voiceUsageCost)}
                      </p>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2 pt-1">
                    <Button
                      size="sm"
                      variant={isPinned ? "secondary" : "outline"}
                      className="flex-1"
                      onClick={() =>
                        onFilterToProject(isPinned ? "all" : row.product)
                      }
                    >
                      {isPinned ? "Clear Filter" : "Filter Hub"}
                    </Button>
                    <Button
                      size="sm"
                      className="flex-1"
                      onClick={() => onInspectProjectNumbers(row.product)}
                    >
                      Numbers ({row.numberCount})
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : (
        /* VIEW 2: DETAILED ACCOUNTING MATRIX TABLE */
        <Card className="overflow-hidden">
          <CardHeader>
            <CardTitle>
              Project Cost Attribution Matrix — {periodLabel}
            </CardTitle>
            <CardDescription>
              Click any project row to inspect all itemized phone numbers under
              that project.
            </CardDescription>
          </CardHeader>

          <div className="overflow-x-auto">
            <table className="min-w-[1160px] w-full text-left text-sm">
              <thead className="border-b border-border bg-muted/70 text-xs font-semibold uppercase tracking-wider text-foreground/80">
                <tr>
                  <th className="px-4 py-3">Convoia Project</th>
                  <th className="px-3 py-3 text-right">Numbers</th>
                  <th className="px-3 py-3 text-right">Numbers Rent</th>
                  <th className="px-3 py-3 text-right">
                    Paid Add-ons (CNAM/CF/SMS)
                  </th>
                  <th className="px-3 py-3 text-right">10DLC Share</th>
                  <th className="px-3 py-3 text-right">Setup OTC</th>
                  <th className="px-3 py-3 text-right">
                    SMS Traffic (Base+Carrier)
                  </th>
                  <th className="px-3 py-3 text-right">Voice Minutes</th>
                  <th className="px-4 py-3 text-right">Period Spend</th>
                  <th className="px-3 py-3 text-right">
                    Pace ({unitSuffix(unitMode)})
                  </th>
                  <th className="px-3 py-3 text-right">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {products.map((row) => {
                  const pace = scaleByUnitMode(
                    row.totalSpend / safeMonths,
                    unitMode
                  );
                  return (
                    <tr
                      key={row.product}
                      onClick={() => onInspectProjectNumbers(row.product)}
                      className="cursor-pointer transition-colors hover:bg-primary/[0.04]"
                    >
                      <td className="px-4 py-3.5">
                        <div className="font-semibold text-foreground">
                          {row.product}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {row.usedNumbers} active ·{" "}
                          {row.idleOrAvailableNumbers} idle/spare
                        </div>
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono font-semibold">
                        {row.numberCount}
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono">
                        {formatUsd(row.baseDidMrc)}
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono">
                        <div>{formatUsd(row.addonsMrc)}</div>
                        {row.addonsMrc > 0 ? (
                          <div className="text-[11px] text-muted-foreground">
                            {[
                              row.cnamMrc > 0
                                ? `CNAM ${formatUsd(row.cnamMrc)}`
                                : null,
                              row.callForwardingMrc > 0
                                ? `CF ${formatUsd(row.callForwardingMrc)}`
                                : null,
                              row.smsMrc > 0
                                ? `SMS ${formatUsd(row.smsMrc)}`
                                : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono text-violet-700 dark:text-violet-300">
                        {formatUsd(row.campaign10DlcShare)}
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono">
                        {row.otcCost > 0 ? formatUsd(row.otcCost) : "—"}
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono">
                        <div>{formatUsd(row.smsUsageCost)}</div>
                        {row.smsParts > 0 ? (
                          <div className="text-[11px] text-muted-foreground">
                            {formatNumber(row.smsParts)} segs (
                            {formatUsd(row.smsCarrierFeeCost)} carrier)
                          </div>
                        ) : null}
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono">
                        <div>{formatUsd(row.voiceUsageCost)}</div>
                        {row.voiceBilledSec > 0 ? (
                          <div className="text-[11px] text-muted-foreground">
                            {formatDurationSec(row.voiceBilledSec)}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-bold text-foreground">
                        {formatUsd(row.totalSpend)}
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono font-semibold text-primary">
                        {formatUsd(pace)}
                        {unitSuffix(unitMode)}
                      </td>
                      <td className="px-3 py-3.5 text-right">
                        <Badge variant="outline">
                          {row.sharePct.toFixed(1)}%
                        </Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t-2 border-border bg-muted/50 font-mono text-xs font-bold">
                <tr>
                  <td className="px-4 py-3 font-sans text-sm">
                    Total ({periodLabel})
                  </td>
                  <td className="px-3 py-3 text-right">{totals.numbers}</td>
                  <td className="px-3 py-3 text-right">
                    {formatUsd(totals.baseDidMrc)}
                  </td>
                  <td className="px-3 py-3 text-right">
                    {formatUsd(totals.addonsMrc)}
                  </td>
                  <td className="px-3 py-3 text-right">
                    {formatUsd(totals.dlcShare)}
                  </td>
                  <td className="px-3 py-3 text-right">
                    {formatUsd(totals.otc)}
                  </td>
                  <td className="px-3 py-3 text-right">
                    {formatUsd(totals.smsUsage)}
                  </td>
                  <td className="px-3 py-3 text-right">
                    {formatUsd(totals.voiceUsage)}
                  </td>
                  <td className="px-4 py-3 text-right text-sm">
                    {formatUsd(totals.totalSpend)}
                  </td>
                  <td className="px-3 py-3 text-right text-primary">
                    {formatUsd(
                      scaleByUnitMode(totals.totalSpend / safeMonths, unitMode)
                    )}
                    {unitSuffix(unitMode)}
                  </td>
                  <td className="px-3 py-3 text-right">100%</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
