"use client";

import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  FolderKanban,
  Layers,
  RotateCcw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { Select } from "@/components/ui/form-controls";
import { Badge, Card } from "@/components/ui/surface";
import { cn, formatUsd } from "@/lib/utils";
import type {
  BillingAvailableYear,
  BillingCostCategoryFilter,
  BillingNumberHealthFilter,
  BillingPeriodMode,
  PricingUnitMode,
  ProductCostAttributionRow,
} from "@/types/telnyx";
import {
  COST_CATEGORY_OPTIONS,
  countActiveScopeFilters,
  DEFAULT_PRICING_FILTERS,
  NUMBER_HEALTH_OPTIONS,
  PERIOD_MODE_OPTIONS,
  type PricingHubFilterState,
  type PricingSortOrder,
} from "./pricing-filter-logic";

export interface PricingFilterBarProps {
  periodMode: BillingPeriodMode;
  onPeriodModeChange: (next: BillingPeriodMode) => void;
  selectedMonth: string;
  onSelectedMonthChange: (monthKey: string) => void;
  selectedYear: string;
  onSelectedYearChange: (year: string) => void;
  fromMonth: string;
  toMonth: string;
  onCustomRangeChange: (from: string, to: string) => void;
  unitMode: PricingUnitMode;
  onUnitModeChange: (next: PricingUnitMode) => void;
  availableMonths: Array<{
    monthKey: string;
    label: string;
    isCurrentMonth: boolean;
    totalConsumptionCost: number;
  }>;
  availableYears: BillingAvailableYear[];
  products: ProductCostAttributionRow[];
  availableTags: string[];
  availableProfiles: string[];
  filters: PricingHubFilterState;
  onFiltersChange: (next: PricingHubFilterState) => void;
  isFetching?: boolean;
}

export function PricingFilterBar({
  periodMode,
  onPeriodModeChange,
  selectedMonth,
  onSelectedMonthChange,
  selectedYear,
  onSelectedYearChange,
  fromMonth,
  toMonth,
  onCustomRangeChange,
  unitMode,
  onUnitModeChange,
  availableMonths,
  availableYears,
  products,
  availableTags,
  availableProfiles,
  filters,
  onFiltersChange,
  isFetching,
}: PricingFilterBarProps) {
  const activeScopeCount = countActiveScopeFilters(filters);
  const currentMonthIdx = availableMonths.findIndex(
    (m) => m.monthKey === selectedMonth
  );
  const canStepOlder =
    currentMonthIdx >= 0 && currentMonthIdx + 1 < availableMonths.length;
  const canStepNewer = currentMonthIdx > 0;

  const updateFilter = <K extends keyof PricingHubFilterState>(
    key: K,
    val: PricingHubFilterState[K]
  ) => {
    onFiltersChange({ ...filters, [key]: val });
  };

  const resetScopeFilters = () => {
    onFiltersChange(DEFAULT_PRICING_FILTERS);
  };

  const totalNumbersCount = products.reduce((s, p) => s + p.numberCount, 0);

  return (
    <Card className="overflow-hidden border-border">
      {/* ROW 1: Period Mode (Monthly / Quarterly / 6M / Yearly / Custom) + Rate Unit Toggle (/mo vs /yr) */}
      <div className="flex flex-col gap-3 border-b border-border bg-muted/35 px-4 py-3.5 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
            <Calendar className="h-3.5 w-3.5 text-primary" />
            Period
          </span>

          {/* Segmented Period Selector */}
          <div
            role="tablist"
            aria-label="Billing time period mode"
            className="inline-flex flex-wrap rounded-xl border border-border bg-card p-1 shadow-2xs"
          >
            {PERIOD_MODE_OPTIONS.map((opt) => {
              const active = periodMode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onPeriodModeChange(opt.value)}
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-[13px] font-semibold transition-colors duration-150 cursor-pointer",
                    active
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground"
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Contextual Sub-Picker */}
          {periodMode === "monthly" && availableMonths.length > 0 ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={!canStepOlder}
                onClick={() =>
                  canStepOlder &&
                  onSelectedMonthChange(
                    availableMonths[currentMonthIdx + 1].monthKey
                  )
                }
                aria-label="Previous billing month"
                title="Previous month"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-input bg-card text-foreground transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <Select
                value={selectedMonth}
                onChange={(e) => onSelectedMonthChange(e.target.value)}
                aria-label="Select billing month"
                className="h-9 w-56 font-semibold"
              >
                {availableMonths.map((mo) => (
                  <option key={mo.monthKey} value={mo.monthKey}>
                    {mo.label} — {formatUsd(mo.totalConsumptionCost)}
                  </option>
                ))}
              </Select>
              <button
                type="button"
                disabled={!canStepNewer}
                onClick={() =>
                  canStepNewer &&
                  onSelectedMonthChange(
                    availableMonths[currentMonthIdx - 1].monthKey
                  )
                }
                aria-label="Next billing month"
                title="Next month"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-input bg-card text-foreground transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          ) : null}

          {(periodMode === "quarterly" || periodMode === "semiannual") &&
          availableMonths.length > 0 ? (
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                Ending:
              </span>
              <Select
                value={selectedMonth}
                onChange={(e) => onSelectedMonthChange(e.target.value)}
                aria-label="Select ending month for multi-month window"
                className="h-9 w-52 font-semibold"
              >
                {availableMonths.map((mo) => (
                  <option key={mo.monthKey} value={mo.monthKey}>
                    {mo.label}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}

          {periodMode === "yearly" && availableYears.length > 0 ? (
            <Select
              value={selectedYear}
              onChange={(e) => onSelectedYearChange(e.target.value)}
              aria-label="Select billing year"
              className="h-9 w-64 font-semibold"
            >
              {availableYears.map((yr) => (
                <option key={yr.year} value={yr.year}>
                  {yr.label} — {formatUsd(yr.totalConsumptionCost)}
                </option>
              ))}
            </Select>
          ) : null}

          {periodMode === "custom" && availableMonths.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <Select
                value={fromMonth}
                onChange={(e) => onCustomRangeChange(e.target.value, toMonth)}
                aria-label="Custom range start month"
                className="h-9 w-40 font-semibold"
              >
                {[...availableMonths].reverse().map((mo) => (
                  <option key={mo.monthKey} value={mo.monthKey}>
                    From {mo.label}
                  </option>
                ))}
              </Select>
              <span className="text-xs font-semibold text-muted-foreground">
                to
              </span>
              <Select
                value={toMonth}
                onChange={(e) => onCustomRangeChange(fromMonth, e.target.value)}
                aria-label="Custom range end month"
                className="h-9 w-44 font-semibold"
              >
                {availableMonths.map((mo) => (
                  <option key={mo.monthKey} value={mo.monthKey}>
                    To {mo.label}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}

          {isFetching ? (
            <Badge variant="info" className="animate-pulse">
              Updating…
            </Badge>
          ) : null}
        </div>

        {/* Pricing Unit Display Toggle (/mo vs /yr) */}
        <div className="flex items-center justify-between gap-2.5 sm:justify-end">
          <span className="text-xs font-semibold text-muted-foreground">
            Show Rates & Projections:
          </span>
          <div
            role="group"
            aria-label="Pricing unit display mode"
            className="inline-flex rounded-xl border border-border bg-card p-1 shadow-2xs"
          >
            <button
              type="button"
              onClick={() => onUnitModeChange("monthly")}
              className={cn(
                "rounded-lg px-3 py-1.5 text-xs font-bold transition-colors duration-150 cursor-pointer",
                unitMode === "monthly"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              )}
            >
              Monthly (/mo)
            </button>
            <button
              type="button"
              onClick={() => onUnitModeChange("yearly")}
              className={cn(
                "rounded-lg px-3 py-1.5 text-xs font-bold transition-colors duration-150 cursor-pointer",
                unitMode === "yearly"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              )}
            >
              Yearly (/yr ×12)
            </button>
          </div>
        </div>
      </div>

      {/* ROW 2: Convoia Project Quick-Switch Pills */}
      {products.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-4 py-2.5">
          <span className="inline-flex items-center gap-1.5 pr-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
            <FolderKanban className="h-3.5 w-3.5 text-primary" />
            Project
          </span>
          <button
            type="button"
            onClick={() => updateFilter("projectFilter", "all")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12.5px] font-semibold transition-colors cursor-pointer",
              filters.projectFilter === "all"
                ? "bg-primary text-primary-foreground shadow-xs"
                : "text-muted-foreground hover:bg-accent hover:text-foreground"
            )}
          >
            <Layers className="h-3.5 w-3.5 opacity-80" />
            <span>All Projects ({totalNumbersCount})</span>
          </button>

          {products.map((p) => {
            const active = filters.projectFilter === p.product;
            return (
              <button
                key={p.product}
                type="button"
                onClick={() =>
                  updateFilter("projectFilter", active ? "all" : p.product)
                }
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12.5px] font-semibold transition-colors cursor-pointer",
                  active
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground"
                )}
              >
                <span>{p.product}</span>
                <span
                  className={cn(
                    "rounded-md px-1.5 py-0.5 font-mono text-[11px]",
                    active
                      ? "bg-primary-foreground/20 text-primary-foreground"
                      : "bg-muted text-muted-foreground"
                  )}
                >
                  {formatUsd(p.totalSpend)}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* ROW 3: Smart Dimension Filters (Cost Type, Number Health, Tag, Profile, Sort) */}
      <div className="grid grid-cols-1 gap-2.5 px-4 py-3 sm:grid-cols-2 lg:grid-cols-5">
        <div>
          <label
            htmlFor="filter-cost-category"
            className="mb-1 flex items-center gap-1 text-[11.5px] font-bold uppercase tracking-wider text-muted-foreground"
          >
            <SlidersHorizontal className="h-3 w-3 text-primary" />
            Cost Category
          </label>
          <Select
            id="filter-cost-category"
            value={filters.costCategory}
            onChange={(e) =>
              updateFilter(
                "costCategory",
                e.target.value as BillingCostCategoryFilter
              )
            }
            className="h-9 text-[13px]"
          >
            {COST_CATEGORY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>
        </div>

        <div>
          <label
            htmlFor="filter-number-health"
            className="mb-1 block text-[11.5px] font-bold uppercase tracking-wider text-muted-foreground"
          >
            Number Health
          </label>
          <Select
            id="filter-number-health"
            value={filters.healthFilter}
            onChange={(e) =>
              updateFilter(
                "healthFilter",
                e.target.value as BillingNumberHealthFilter
              )
            }
            className="h-9 text-[13px]"
          >
            {NUMBER_HEALTH_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>
        </div>

        <div>
          <label
            htmlFor="filter-number-tag"
            className="mb-1 block text-[11.5px] font-bold uppercase tracking-wider text-muted-foreground"
          >
            Tag Filter
          </label>
          <Select
            id="filter-number-tag"
            value={filters.tagFilter}
            onChange={(e) => updateFilter("tagFilter", e.target.value)}
            className="h-9 text-[13px]"
          >
            <option value="all">All Tags ({availableTags.length})</option>
            {availableTags.map((tg) => (
              <option key={tg} value={tg}>
                Tag: {tg}
              </option>
            ))}
          </Select>
        </div>

        <div>
          <label
            htmlFor="filter-profile"
            className="mb-1 block text-[11.5px] font-bold uppercase tracking-wider text-muted-foreground"
          >
            Messaging Profile
          </label>
          <Select
            id="filter-profile"
            value={filters.profileFilter}
            onChange={(e) => updateFilter("profileFilter", e.target.value)}
            className="h-9 text-[13px]"
          >
            <option value="all">
              All Profiles ({availableProfiles.length})
            </option>
            {availableProfiles.map((pr) => (
              <option key={pr} value={pr}>
                {pr}
              </option>
            ))}
          </Select>
        </div>

        <div>
          <label
            htmlFor="filter-sort-by"
            className="mb-1 block text-[11.5px] font-bold uppercase tracking-wider text-muted-foreground"
          >
            Sort Order
          </label>
          <Select
            id="filter-sort-by"
            value={filters.sortBy}
            onChange={(e) =>
              updateFilter("sortBy", e.target.value as PricingSortOrder)
            }
            className="h-9 text-[13px]"
          >
            <option value="total_desc">Highest Total Spend</option>
            <option value="fixed_desc">Highest Fixed Monthly Rent</option>
            <option value="usage_desc">Highest Traffic Usage</option>
            <option value="savings_desc">Most Wasted / Savings First</option>
          </Select>
        </div>
      </div>

      {/* Active Filter Chips Strip */}
      {activeScopeCount > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-primary/[0.03] px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-semibold text-muted-foreground">
              Active filters ({activeScopeCount}):
            </span>

            {filters.projectFilter !== "all" ? (
              <Badge variant="default" className="gap-1">
                Project: {filters.projectFilter}
                <button
                  type="button"
                  onClick={() => updateFilter("projectFilter", "all")}
                  aria-label="Clear project filter"
                  className="ml-0.5 rounded-xs hover:opacity-75 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            ) : null}

            {filters.costCategory !== "all" ? (
              <Badge variant="purple" className="gap-1">
                Cost:{" "}
                {COST_CATEGORY_OPTIONS.find(
                  (c) => c.value === filters.costCategory
                )?.shortLabel ?? filters.costCategory}
                <button
                  type="button"
                  onClick={() => updateFilter("costCategory", "all")}
                  aria-label="Clear cost category filter"
                  className="ml-0.5 rounded-xs hover:opacity-75 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            ) : null}

            {filters.healthFilter !== "all" ? (
              <Badge variant="warning" className="gap-1">
                Health:{" "}
                {NUMBER_HEALTH_OPTIONS.find(
                  (h) => h.value === filters.healthFilter
                )?.label ?? filters.healthFilter}
                <button
                  type="button"
                  onClick={() => updateFilter("healthFilter", "all")}
                  aria-label="Clear number health filter"
                  className="ml-0.5 rounded-xs hover:opacity-75 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            ) : null}

            {filters.tagFilter !== "all" ? (
              <Badge variant="info" className="gap-1">
                Tag: {filters.tagFilter}
                <button
                  type="button"
                  onClick={() => updateFilter("tagFilter", "all")}
                  aria-label="Clear tag filter"
                  className="ml-0.5 rounded-xs hover:opacity-75 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            ) : null}

            {filters.profileFilter !== "all" ? (
              <Badge variant="secondary" className="gap-1">
                Profile: {filters.profileFilter}
                <button
                  type="button"
                  onClick={() => updateFilter("profileFilter", "all")}
                  aria-label="Clear profile filter"
                  className="ml-0.5 rounded-xs hover:opacity-75 cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            ) : null}
          </div>

          <button
            type="button"
            onClick={resetScopeFilters}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-semibold text-foreground transition-colors hover:bg-accent cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            Reset All Filters
          </button>
        </div>
      ) : null}
    </Card>
  );
}
