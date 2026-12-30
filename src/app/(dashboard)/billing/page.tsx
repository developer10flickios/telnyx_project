"use client";

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  Calculator,
  Download,
  FileText,
  FolderKanban,
  Lock,
  Phone,
  PieChart,
  RefreshCw,
  TrendingDown,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CopyablePhone } from "@/components/telnyx/copyable-phone";
import { useInspector } from "@/components/telnyx/inspector-context";
import { PricingCalculatorTab } from "@/components/telnyx/pricing/pricing-calculator-tab";
import { PricingFilterBar } from "@/components/telnyx/pricing/pricing-filter-bar";
import {
  computeScopedPricingMetrics,
  DEFAULT_PRICING_FILTERS,
  scaleByUnitMode,
  unitSuffix,
  type PricingHubFilterState,
} from "@/components/telnyx/pricing/pricing-filter-logic";
import { PricingHeroKpis } from "@/components/telnyx/pricing/pricing-hero-kpis";
import { PricingInvoicesWalletTab } from "@/components/telnyx/pricing/pricing-invoices-wallet-tab";
import { PricingNumbersTab } from "@/components/telnyx/pricing/pricing-numbers-tab";
import { PricingOptimizerTab } from "@/components/telnyx/pricing/pricing-optimizer-tab";
import { PricingOverviewTab } from "@/components/telnyx/pricing/pricing-overview-tab";
import { PricingProjectsTab } from "@/components/telnyx/pricing/pricing-projects-tab";
import { ReleaseNumberDialog } from "@/components/telnyx/release-number-dialog";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/overlays";
import { Badge, Card, Skeleton } from "@/components/ui/surface";
import { downloadCsv, formatUsd } from "@/lib/utils";
import type {
  BillingPeriodMode,
  PricingUnitMode,
  TelnyxBillingOverviewResponse,
  TelnyxNumberRow,
} from "@/types/telnyx";

type HubTab =
  | "overview"
  | "projects"
  | "calculator"
  | "numbers"
  | "invoices"
  | "optimizer";

export default function BillingAndPricingFlowPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { inspectNumber } = useInspector();

  // Period & Pricing Unit Display State
  const [periodMode, setPeriodMode] = useState<BillingPeriodMode>("monthly");
  const [selectedMonth, setSelectedMonth] = useState<string>("");
  const [selectedYear, setSelectedYear] = useState<string>("last_12m");
  const [fromMonth, setFromMonth] = useState<string>("");
  const [toMonth, setToMonth] = useState<string>("");
  const [unitMode, setUnitMode] = useState<PricingUnitMode>("monthly");

  // Global Smart Scope Filters & Active Section Tab
  const [filters, setFilters] = useState<PricingHubFilterState>(
    DEFAULT_PRICING_FILTERS
  );
  const [activeTab, setActiveTab] = useState<HubTab>("overview");

  // Modals & Async Action State
  const [downloadingInvId, setDownloadingInvId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    action: "disable_cnam" | "disable_call_forwarding";
    phoneNumbers: string[];
    monthlySavings: number;
  } | null>(null);
  const [releaseTargets, setReleaseTargets] = useState<
    TelnyxNumberRow[] | null
  >(null);

  const billingQ = useQuery<TelnyxBillingOverviewResponse>({
    queryKey: [
      "telnyx",
      "billing",
      periodMode,
      selectedMonth || "latest",
      selectedYear,
      fromMonth,
      toMonth,
    ],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const sp = new URLSearchParams();
      sp.set("periodMode", periodMode);
      if (selectedMonth) sp.set("month", selectedMonth);
      if (periodMode === "yearly" && selectedYear) sp.set("year", selectedYear);
      if (periodMode === "custom") {
        if (fromMonth) sp.set("fromMonth", fromMonth);
        if (toMonth) sp.set("toMonth", toMonth);
      }
      const res = await fetch(`/api/telnyx/billing?${sp.toString()}`);
      const json = await res.json();
      if (!res.ok)
        throw new Error(json?.error || "Failed to load Telnyx pricing & spend");
      return json;
    },
  });

  const numbersQ = useQuery<{ rows: TelnyxNumberRow[] }>({
    queryKey: ["telnyx", "numbers"],
    queryFn: async () => {
      const res = await fetch("/api/telnyx/numbers");
      return res.json();
    },
  });

  const syncLedgerMut = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/telnyx/billing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sync",
          monthsBack: 24,
          forceRefreshAll: true,
          periodMode,
          month: selectedMonth || undefined,
          year: selectedYear || undefined,
          fromMonth: fromMonth || undefined,
          toMonth: toMonth || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Billing sync failed");
      return json as TelnyxBillingOverviewResponse;
    },
    onSuccess: async () => {
      toast.success(
        "Synced 24-month Telnyx charges ledger, usage reports & invoices!"
      );
      await queryClient.invalidateQueries({ queryKey: ["telnyx"] });
    },
    onError: (err: any) => toast.error(err?.message || "Billing sync failed"),
  });

  const optimizerMut = useMutation({
    mutationFn: async (payload: {
      action: "disable_cnam" | "disable_call_forwarding";
      phoneNumbers: string[];
    }) => {
      const res = await fetch("/api/telnyx/billing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Optimizer action failed");
      return json as {
        updatedCount: number;
        estimatedMonthlySavings: number;
      };
    },
    onSuccess: async (out) => {
      toast.success(
        `Updated ${out.updatedCount} number(s) — saving ~${formatUsd(out.estimatedMonthlySavings)}/mo (${formatUsd(out.estimatedMonthlySavings * 12)}/yr)!`
      );
      setConfirmAction(null);
      await queryClient.invalidateQueries({ queryKey: ["telnyx"] });
    },
    onError: (err: any) =>
      toast.error(err?.message || "Failed to apply optimization"),
  });

  const d = billingQ.data;
  const isAdmin = d?.viewerRole === "ADMIN";
  const m = d?.selectedMonthSummary;

  const handlePeriodModeChange = (nextMode: BillingPeriodMode) => {
    setPeriodMode(nextMode);
    if (nextMode === "yearly") {
      setUnitMode("yearly");
    } else if (nextMode === "monthly") {
      setUnitMode("monthly");
    }
    if (nextMode === "custom" && d?.availableMonths.length) {
      const latest = d.availableMonths[0].monthKey;
      const sixBack =
        d.availableMonths[Math.min(5, d.availableMonths.length - 1)].monthKey;
      if (!fromMonth) setFromMonth(sixBack);
      if (!toMonth) setToMonth(latest);
    }
  };

  const handleDrillIntoMonth = (monthKey: string) => {
    setPeriodMode("monthly");
    setSelectedMonth(monthKey);
    setUnitMode("monthly");
  };

  const liveNumberByDigits = useMemo(() => {
    const map = new Map<string, TelnyxNumberRow>();
    for (const r of numbersQ.data?.rows ?? []) {
      map.set(r.phoneDigits, r);
    }
    return map;
  }, [numbersQ.data?.rows]);

  const availableTags = useMemo(() => {
    const set = new Set<string>();
    for (const n of d?.numberCharges ?? []) {
      for (const tg of n.tags ?? []) {
        if (tg.trim()) set.add(tg.trim());
      }
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [d?.numberCharges]);

  const availableProfiles = useMemo(() => {
    const set = new Set<string>();
    for (const n of d?.numberCharges ?? []) {
      set.add(n.profileName?.trim() || "No Profile");
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [d?.numberCharges]);

  const metrics = useMemo(
    () => (d ? computeScopedPricingMetrics(d, filters) : null),
    [d, filters]
  );

  const handleDownloadInvoice = async (invoiceId: string) => {
    if (!isAdmin) {
      toast.error("Admin role is required to download official PDF invoices.");
      return;
    }
    setDownloadingInvId(invoiceId);
    try {
      const res = await fetch(
        `/api/telnyx/billing/invoices/${encodeURIComponent(invoiceId)}`
      );
      const json = await res.json();
      if (!res.ok)
        throw new Error(json?.error || "Failed to generate download link");
      window.open(json.downloadUrl, "_blank", "noopener,noreferrer");
      toast.success("Opened official Telnyx PDF invoice");
    } catch (err: any) {
      toast.error(err?.message || "Invoice download failed");
    } finally {
      setDownloadingInvId(null);
    }
  };

  const handleExportPeriodCsv = () => {
    if (!d || !m || !metrics) return;
    const monthsCount = Math.max(1, m.monthsCount);
    downloadCsv(
      `telnyx-pricing-spend-${periodMode}-${m.monthKey}.csv`,
      [
        "Period",
        "Months Included",
        "Convoia Project",
        "Active Numbers",
        "Used Numbers",
        "Idle / Spare Numbers",
        "Numbers Rent (USD)",
        "SMS Feature (USD)",
        "Call Forwarding (USD)",
        "CNAM Caller ID (USD)",
        "Total Add-ons (USD)",
        "10DLC Compliance Share (USD)",
        "Setup OTC (USD)",
        "SMS Base Cost (USD)",
        "SMS Carrier Fees (USD)",
        "Total SMS Traffic (USD)",
        "SMS Segments",
        "Voice Traffic (USD)",
        "Voice Billed Seconds",
        "Period Total Spend (USD)",
        "Monthly Avg (USD/mo)",
        "Annualized Pace (USD/yr)",
        "Share (%)",
      ],
      metrics.filteredProducts.map((r) => {
        const moAvg = r.totalSpend / monthsCount;
        return [
          m.label,
          monthsCount,
          r.product,
          r.numberCount,
          r.usedNumbers,
          r.idleOrAvailableNumbers,
          r.baseDidMrc.toFixed(2),
          r.smsMrc.toFixed(2),
          r.callForwardingMrc.toFixed(2),
          r.cnamMrc.toFixed(2),
          r.addonsMrc.toFixed(2),
          r.campaign10DlcShare.toFixed(2),
          r.otcCost.toFixed(2),
          r.smsBaseCost.toFixed(4),
          r.smsCarrierFeeCost.toFixed(4),
          r.smsUsageCost.toFixed(4),
          r.smsParts,
          r.voiceUsageCost.toFixed(4),
          r.voiceBilledSec,
          r.totalSpend.toFixed(2),
          moAvg.toFixed(2),
          (moAvg * 12).toFixed(2),
          r.sharePct,
        ];
      })
    );
  };

  const openReleaseForCandidates = (phoneDigitsList: string[]) => {
    if (!isAdmin) return;
    const rows = phoneDigitsList
      .map((dig) => liveNumberByDigits.get(dig))
      .filter((r): r is TelnyxNumberRow => Boolean(r && !r.doNotRelease));
    if (rows.length === 0) {
      toast.error("Load inventory or unlock numbers before releasing.");
      return;
    }
    setReleaseTargets(rows);
  };

  const savingsBadgeAmount = metrics
    ? scaleByUnitMode(
        metrics.scopedOptimizer.totalPotentialMonthlySavings,
        unitMode
      )
    : 0;

  return (
    <div className="space-y-5">
      {/* PAGE HEADER */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              Telnyx Pricing & Spend Hub
            </h1>
            {d && !isAdmin ? (
              <Badge variant="secondary">
                <Lock className="h-3 w-3" />
                Viewer (Read-Only)
              </Badge>
            ) : null}
          </div>
          <p className="mt-1 text-sm font-medium text-muted-foreground">
            Clear Monthly & Yearly view of every Telnyx charge — phone numbers,
            10DLC compliance, optional add-ons, SMS/Voice traffic, What-If cost
            calculator, and wasted-spend savings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={!d || !metrics}
            onClick={handleExportPeriodCsv}
          >
            <Download className="h-3.5 w-3.5" />
            Export Filtered CSV
          </Button>

          <Button
            size="sm"
            variant="outline"
            disabled={syncLedgerMut.isPending}
            onClick={() => syncLedgerMut.mutate()}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${syncLedgerMut.isPending ? "animate-spin" : ""}`}
            />
            {syncLedgerMut.isPending
              ? "Syncing 24m History…"
              : "Sync 24m Ledger"}
          </Button>
        </div>
      </div>

      {/* INITIAL LOADING OR ERROR */}
      {billingQ.isLoading && !d ? (
        <div className="space-y-4">
          <Skeleton className="h-36" />
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-36" />
            ))}
          </div>
          <Skeleton className="h-96" />
        </div>
      ) : billingQ.isError && !d ? (
        <Card className="border-rose-500/30 bg-rose-500/10 p-5 text-sm text-rose-700 dark:text-rose-300">
          {(billingQ.error as Error)?.message}
        </Card>
      ) : d && m && metrics ? (
        <>
          {/* GLOBAL SMART FILTER COMMAND BAR */}
          <PricingFilterBar
            periodMode={periodMode}
            onPeriodModeChange={handlePeriodModeChange}
            selectedMonth={d.selectedMonth}
            onSelectedMonthChange={setSelectedMonth}
            selectedYear={d.selectedYear}
            onSelectedYearChange={setSelectedYear}
            fromMonth={fromMonth || d.fromMonth}
            toMonth={toMonth || d.toMonth}
            onCustomRangeChange={(f, t) => {
              setFromMonth(f);
              setToMonth(t);
            }}
            unitMode={unitMode}
            onUnitModeChange={setUnitMode}
            availableMonths={d.availableMonths}
            availableYears={d.availableYears}
            products={d.productAttribution}
            availableTags={availableTags}
            availableProfiles={availableProfiles}
            filters={filters}
            onFiltersChange={setFilters}
            isFetching={billingQ.isFetching}
          />

          {/* PLAIN-ENGLISH EXECUTIVE KPI CARDS */}
          <PricingHeroKpis
            data={d}
            metrics={metrics}
            unitMode={unitMode}
            onOpenOptimizer={() => setActiveTab("optimizer")}
            onOpenWallet={() => setActiveTab("invoices")}
          />

          {/* FOCUSED SECTION ICON TABS */}
          <div
            role="tablist"
            aria-label="Pricing and billing sections"
            className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-card p-1.5"
          >
            {(
              [
                {
                  id: "overview" as const,
                  label: "Overview & Charts",
                  icon: PieChart,
                  badge: null,
                },
                {
                  id: "projects" as const,
                  label: "By Project",
                  icon: FolderKanban,
                  badge: String(metrics.filteredProducts.length),
                },
                {
                  id: "calculator" as const,
                  label: "Pricing & Calculator",
                  icon: Calculator,
                  badge: unitMode === "yearly" ? "/yr" : "/mo",
                },
                {
                  id: "numbers" as const,
                  label: "Number Costs",
                  icon: Phone,
                  badge: String(metrics.filteredNumbers.length),
                },
                {
                  id: "invoices" as const,
                  label: "Invoices & Wallet",
                  icon: FileText,
                  badge: String(d.invoices.length),
                },
                {
                  id: "optimizer" as const,
                  label: "Cost Optimizer",
                  icon: TrendingDown,
                  badge:
                    savingsBadgeAmount > 0
                      ? `Save ${formatUsd(savingsBadgeAmount)}${unitSuffix(unitMode)}`
                      : null,
                  emeraldBadge: true,
                },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-[13.5px] font-semibold transition-colors cursor-pointer ${
                    active
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{tab.label}</span>
                  {tab.badge ? (
                    <span
                      className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                        active
                          ? "bg-primary-foreground/20 text-primary-foreground"
                          : "emeraldBadge" in tab && tab.emeraldBadge
                            ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
                            : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {tab.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {/* ACTIVE TAB PANEL */}
          {activeTab === "overview" ? (
            <PricingOverviewTab
              data={d}
              metrics={metrics}
              unitMode={unitMode}
              costCategory={filters.costCategory}
              onSelectCostCategory={(nextCat) =>
                setFilters((prev) => ({ ...prev, costCategory: nextCat }))
              }
              onDrillIntoMonth={handleDrillIntoMonth}
            />
          ) : null}

          {activeTab === "projects" ? (
            <PricingProjectsTab
              periodLabel={m.label}
              monthsCount={m.monthsCount}
              products={metrics.filteredProducts}
              unitMode={unitMode}
              costCategory={filters.costCategory}
              activeProjectFilter={filters.projectFilter}
              onFilterToProject={(prod) =>
                setFilters((prev) => ({ ...prev, projectFilter: prod }))
              }
              onInspectProjectNumbers={(prod) => {
                setFilters((prev) => ({ ...prev, projectFilter: prod }));
                setActiveTab("numbers");
              }}
            />
          ) : null}

          {activeTab === "calculator" ? (
            <PricingCalculatorTab data={d} unitMode={unitMode} />
          ) : null}

          {activeTab === "numbers" ? (
            <PricingNumbersTab
              periodLabel={m.label}
              monthKey={m.monthKey}
              monthsCount={m.monthsCount}
              numbers={metrics.filteredNumbers}
              totalUnfilteredCount={d.numberCharges.length}
              unitMode={unitMode}
              costCategory={filters.costCategory}
              onInspectNumber={inspectNumber}
              onSelectTag={(tg) =>
                setFilters((prev) => ({
                  ...prev,
                  tagFilter: prev.tagFilter === tg ? "all" : tg,
                }))
              }
            />
          ) : null}

          {activeTab === "invoices" ? (
            <PricingInvoicesWalletTab
              data={d}
              isAdmin={isAdmin}
              downloadingInvId={downloadingInvId}
              onDownloadInvoice={(id) => void handleDownloadInvoice(id)}
              onInspectMonth={(mk) => {
                handleDrillIntoMonth(mk);
                setActiveTab("overview");
              }}
            />
          ) : null}

          {activeTab === "optimizer" ? (
            <PricingOptimizerTab
              optimizer={metrics.scopedOptimizer}
              unitMode={unitMode}
              isAdmin={isAdmin}
              activeProjectFilter={filters.projectFilter}
              onClearProjectFilter={() =>
                setFilters((prev) => ({ ...prev, projectFilter: "all" }))
              }
              onInspectNumber={inspectNumber}
              onRequestDisableAction={setConfirmAction}
              onRequestReleaseNumbers={openReleaseForCandidates}
              onNavigateIdlePool={() =>
                router.push("/phone-numbers?usage=idle_30d")
              }
            />
          ) : null}
        </>
      ) : null}

      {/* OPTIMIZER CONFIRMATION MODAL */}
      <Dialog
        open={Boolean(confirmAction)}
        onClose={() => !optimizerMut.isPending && setConfirmAction(null)}
        title={
          confirmAction?.action === "disable_cnam"
            ? "Disable Unused CNAM Caller ID Listing?"
            : "Disable Unused Voice Call Forwarding?"
        }
        description={
          confirmAction?.action === "disable_cnam"
            ? "This turns off outbound voice CNAM Caller ID listing ($0.40/mo · $4.80/yr per number) on Telnyx for the selected zero-call numbers. Outbound & inbound SMS delivery is completely unaffected."
            : "This turns off Voice Call Forwarding ($0.20/mo · $2.40/yr per number) on Telnyx for the selected idle numbers. You can re-enable forwarding anytime from Number Details."
        }
      >
        {confirmAction ? (
          <div className="space-y-4 text-sm">
            <div className="rounded-xl border border-emerald-600/30 bg-emerald-500/10 p-3.5">
              <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                Estimated Recurring Savings:{" "}
                {formatUsd(confirmAction.monthlySavings)}/month (
                {formatUsd(confirmAction.monthlySavings * 12)}/year)
              </p>
              <div className="mt-1.5 text-xs text-muted-foreground">
                <span>
                  Target numbers ({confirmAction.phoneNumbers.length}):
                </span>
                <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-foreground">
                  {confirmAction.phoneNumbers.slice(0, 8).map((p) => (
                    <CopyablePhone key={p} value={p} iconSize="xs" />
                  ))}
                  {confirmAction.phoneNumbers.length > 8 ? (
                    <span className="text-muted-foreground">
                      +{confirmAction.phoneNumbers.length - 8} more
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                disabled={optimizerMut.isPending}
                onClick={() => setConfirmAction(null)}
              >
                Cancel
              </Button>
              <Button
                disabled={optimizerMut.isPending}
                onClick={() =>
                  optimizerMut.mutate({
                    action: confirmAction.action,
                    phoneNumbers: confirmAction.phoneNumbers,
                  })
                }
              >
                {optimizerMut.isPending
                  ? "Applying on Telnyx…"
                  : `Confirm & Save ${formatUsd(confirmAction.monthlySavings)}/mo`}
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>

      {/* SAFE SNAPSHOT NUMBER RELEASE MODAL */}
      <ReleaseNumberDialog
        numbers={releaseTargets}
        onClose={() => setReleaseTargets(null)}
        onSuccess={() => {
          void queryClient.invalidateQueries({ queryKey: ["telnyx"] });
        }}
      />
    </div>
  );
}
