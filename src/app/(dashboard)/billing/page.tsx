"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  Info,
  Lock,
  PhoneForwarded,
  Receipt,
  RefreshCw,
  Sparkles,
  Trash2,
  TrendingDown,
  Wallet,
  Zap,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { CopyablePhone } from "@/components/telnyx/copyable-phone";
import { useInspector } from "@/components/telnyx/inspector-context";
import { ReleaseNumberDialog } from "@/components/telnyx/release-number-dialog";
import {
  ProtectedBadge,
  UsageStatusBadge,
} from "@/components/telnyx/status-pills";
import {
  NumberTagBadge,
  ProductSwitchBar,
} from "@/components/telnyx/tag-pills";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { Dialog } from "@/components/ui/overlays";
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Skeleton,
} from "@/components/ui/surface";
import {
  downloadCsv,
  formatDurationSec,
  formatNumber,
  formatRelativeAge,
  formatUsd,
} from "@/lib/utils";
import type {
  TelnyxBillingOverviewResponse,
  TelnyxNumberRow,
} from "@/types/telnyx";

type BreakdownTab = "products" | "rates" | "numbers" | "invoices";

export default function BillingAndPricingFlowPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { inspectNumber } = useInspector();

  const [selectedMonth, setSelectedMonth] = useState<string>("");
  const [activeTab, setActiveTab] = useState<BreakdownTab>("products");

  // Per-number cost table filters
  const [numSearch, setNumSearch] = useState("");
  const [numProduct, setNumProduct] = useState("all");
  const [numAddonFilter, setNumAddonFilter] = useState("all");

  // Invoices search
  const [invSearch, setInvSearch] = useState("");
  const [downloadingInvId, setDownloadingInvId] = useState<string | null>(null);

  // Cost Optimizer confirmation modal & release targets
  const [confirmAction, setConfirmAction] = useState<{
    action: "disable_cnam" | "disable_call_forwarding";
    phoneNumbers: string[];
    monthlySavings: number;
  } | null>(null);
  const [releaseTargets, setReleaseTargets] = useState<
    TelnyxNumberRow[] | null
  >(null);

  const billingQ = useQuery<TelnyxBillingOverviewResponse>({
    queryKey: ["telnyx", "billing", selectedMonth || "latest"],
    queryFn: async () => {
      const sp = new URLSearchParams();
      if (selectedMonth) sp.set("month", selectedMonth);
      const qs = sp.toString();
      const res = await fetch(`/api/telnyx/billing${qs ? `?${qs}` : ""}`);
      const json = await res.json();
      if (!res.ok)
        throw new Error(json?.error || "Failed to load Telnyx billing flow");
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
          monthsBack: 12,
          forceRefreshAll: true,
          month: selectedMonth || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Billing sync failed");
      return json as TelnyxBillingOverviewResponse;
    },
    onSuccess: async () => {
      toast.success(
        "Synced 12-month Telnyx charges ledger, usage reports & invoices!"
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
        `Updated ${out.updatedCount} number(s) — saving ~${formatUsd(out.estimatedMonthlySavings)}/mo!`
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

  const liveNumberByDigits = useMemo(() => {
    const map = new Map<string, TelnyxNumberRow>();
    for (const r of numbersQ.data?.rows ?? []) {
      map.set(r.phoneDigits, r);
    }
    return map;
  }, [numbersQ.data?.rows]);

  const filteredNumberCharges = useMemo(() => {
    const list = d?.numberCharges ?? [];
    const needle = numSearch.trim().toLowerCase();
    return list.filter((r) => {
      if (numProduct !== "all" && r.product !== numProduct) return false;
      if (numAddonFilter === "cnam" && r.cnamMrc <= 0 && !r.cnamListingEnabled)
        return false;
      if (
        numAddonFilter === "cf" &&
        r.callForwardingMrc <= 0 &&
        !r.voiceForwardingEnabled
      )
        return false;
      if (numAddonFilter === "otc" && r.otcCost <= 0) return false;
      if (numAddonFilter === "idle" && r.usageStatus !== "idle_30d")
        return false;

      if (!needle) return true;
      const hay = [
        r.phoneNumber,
        r.phoneDigits,
        r.product,
        r.assignedOwnerLabel,
        r.purposeNote,
        ...(r.tags ?? []),
        r.chargeType,
        r.campaignId,
        r.profileName,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(needle);
    });
  }, [d?.numberCharges, numSearch, numProduct, numAddonFilter]);

  const filteredInvoices = useMemo(() => {
    const list = d?.invoices ?? [];
    const needle = invSearch.trim().toLowerCase();
    if (!needle) return list;
    return list.filter((inv) =>
      [inv.monthKey, inv.periodStart, inv.periodEnd, inv.invoiceId]
        .join(" ")
        .toLowerCase()
        .includes(needle)
    );
  }, [d?.invoices, invSearch]);

  const productTotals = useMemo(() => {
    const rows = d?.productAttribution ?? [];
    return rows.reduce(
      (acc, r) => ({
        numbers: acc.numbers + r.numberCount,
        baseDidMrc: acc.baseDidMrc + r.baseDidMrc,
        addonsMrc: acc.addonsMrc + r.addonsMrc,
        dlcShare: acc.dlcShare + r.campaign10DlcShare,
        otc: acc.otc + r.otcCost,
        smsUsage: acc.smsUsage + r.smsUsageCost,
        voiceUsage: acc.voiceUsage + r.voiceUsageCost,
        totalSpend: acc.totalSpend + r.totalSpend,
      }),
      {
        numbers: 0,
        baseDidMrc: 0,
        addonsMrc: 0,
        dlcShare: 0,
        otc: 0,
        smsUsage: 0,
        voiceUsage: 0,
        totalSpend: 0,
      }
    );
  }, [d?.productAttribution]);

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

  const handleExportMonthlyCsv = () => {
    if (!d || !m) return;
    downloadCsv(
      `telnyx-product-cost-breakdown-${m.monthKey}.csv`,
      [
        "Billing Month",
        "Convoia Product",
        "Active Numbers",
        "Used Numbers",
        "Idle / Spare Numbers",
        "Base DID MRC (USD)",
        "SMS Feature MRC (USD)",
        "Call Forwarding MRC (USD)",
        "CNAM Caller ID MRC (USD)",
        "Total Add-ons MRC (USD)",
        "10DLC Campaign Share (USD)",
        "One-Time Setup OTC (USD)",
        "SMS Base Cost (USD)",
        "SMS Carrier Passthrough Fees (USD)",
        "Total SMS Usage (USD)",
        "SMS Segments",
        "Voice Usage (USD)",
        "Voice Billed Seconds",
        "Total Monthly Spend (USD)",
        "Share (%)",
      ],
      d.productAttribution.map((r) => [
        m.monthKey,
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
        r.sharePct,
      ])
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

  return (
    <div className="space-y-6">
      {/* Page Header & Month Picker */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              Telnyx Pricing, Billing & Cost Flow
            </h1>
            {d && !isAdmin ? (
              <Badge variant="secondary">
                <Lock className="h-3 w-3" />
                Viewer (Read-Only)
              </Badge>
            ) : null}
          </div>
          <p className="mt-1 text-sm font-medium text-muted-foreground">
            End-to-end breakdown of how Convoia funds Telnyx (Prepaid Wallet +
            Auto-Recharge), every fixed recurring & usage fee, per-product
            attribution, and monthly PDF invoices.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {d?.availableMonths && d.availableMonths.length > 0 ? (
            <Select
              value={d.selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="w-56 font-semibold"
              aria-label="Select billing cycle month"
            >
              {d.availableMonths.map((mo) => (
                <option key={mo.monthKey} value={mo.monthKey}>
                  {mo.label} — {formatUsd(mo.totalConsumptionCost)}
                </option>
              ))}
            </Select>
          ) : null}

          <Button
            size="sm"
            variant="outline"
            disabled={!d}
            onClick={handleExportMonthlyCsv}
          >
            <Download className="h-3.5 w-3.5" />
            Export Cost CSV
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
            {syncLedgerMut.isPending ? "Syncing Ledger…" : "Refresh 12m Ledger"}
          </Button>
        </div>
      </div>

      {billingQ.isLoading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-36" />
            ))}
          </div>
          <Skeleton className="h-80" />
          <Skeleton className="h-96" />
        </div>
      ) : billingQ.isError ? (
        <Card className="border-rose-500/30 bg-rose-500/10 p-5 text-sm text-rose-700 dark:text-rose-300">
          {(billingQ.error as Error)?.message}
        </Card>
      ) : d && m ? (
        <>
          {/* SECTION 1: END-TO-END PAYMENT MECHANISM ("HOW WE PAY TELNYX") */}
          <Card className="overflow-hidden border-primary/25">
            <CardHeader className="bg-primary/[0.03] sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Wallet className="h-4 w-4 text-primary" />
                  How We Pay Telnyx — Live Funding & Deduction Flow ({m.label})
                </CardTitle>
                <CardDescription>
                  Telnyx operates on a Prepaid Wallet funded automatically via
                  Auto-Recharge, deducting Fixed MRCs on renewal dates and
                  Pay-As-You-Go usage in real time.
                </CardDescription>
              </div>
              {d.lastBillingSyncAt ? (
                <span className="text-xs font-medium text-muted-foreground">
                  Ledger synced {formatRelativeAge(d.lastBillingSyncAt)}
                </span>
              ) : null}
            </CardHeader>

            <CardContent className="grid grid-cols-1 gap-4 lg:grid-cols-4">
              {/* Stage 1: Payment Method & Auto-Recharge */}
              <div className="relative rounded-xl border border-emerald-600/30 bg-emerald-500/[0.06] p-4">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                    <CreditCard className="h-3.5 w-3.5" />
                    1. Funding & Auto-Recharge
                  </span>
                  <Badge
                    variant={d.autoRecharge?.enabled ? "success" : "danger"}
                  >
                    {d.autoRecharge?.enabled ? "Auto-Topup ON" : "Manual Only"}
                  </Badge>
                </div>
                <p className="mt-2.5 text-2xl font-bold tracking-tight text-foreground">
                  {formatUsd(m.paymentsAmount)}
                </p>
                <p className="mt-0.5 text-xs font-semibold text-foreground/80">
                  Paid across {m.paymentsCount} top-up charge
                  {m.paymentsCount === 1 ? "" : "s"} in {m.label}
                </p>
                <p className="mt-2.5 rounded-lg border border-emerald-600/20 bg-card/80 px-2.5 py-1.5 text-xs text-muted-foreground">
                  {d.autoRecharge ? (
                    <>
                      Rule: Balance &lt;{" "}
                      <strong className="text-foreground">
                        {formatUsd(d.autoRecharge.thresholdAmount)}
                      </strong>{" "}
                      → auto-charges{" "}
                      <strong className="text-foreground">
                        +{formatUsd(d.autoRecharge.rechargeAmount)}
                      </strong>
                    </>
                  ) : (
                    "Auto-recharge preferences unavailable"
                  )}
                </p>
              </div>

              {/* Stage 2: Prepaid Wallet Balance */}
              <div className="relative rounded-xl border border-sky-600/30 bg-sky-500/[0.06] p-4">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sky-900 dark:text-sky-300">
                    <Wallet className="h-3.5 w-3.5" />
                    2. Live Prepaid Wallet
                  </span>
                  <Badge variant="info">{d.wallet?.currency || "USD"}</Badge>
                </div>
                <p className="mt-2.5 text-2xl font-bold tracking-tight text-foreground">
                  {d.wallet ? formatUsd(d.wallet.balance) : "—"}
                </p>
                <p className="mt-0.5 text-xs font-semibold text-foreground/80">
                  Available Credit:{" "}
                  {d.wallet ? formatUsd(d.wallet.availableCredit) : "—"}
                </p>
                <p className="mt-2.5 rounded-lg border border-sky-600/20 bg-card/80 px-2.5 py-1.5 text-xs text-muted-foreground">
                  {d.wallet && d.autoRecharge?.enabled ? (
                    <>
                      <strong className="text-foreground">
                        {formatUsd(
                          Math.max(
                            0,
                            d.wallet.balance - d.autoRecharge.thresholdAmount
                          )
                        )}
                      </strong>{" "}
                      burn remaining before next +
                      {formatUsd(d.autoRecharge.rechargeAmount)} recharge
                    </>
                  ) : (
                    `Pending: ${formatUsd(d.wallet?.pending ?? 0)} · Credit Limit: ${formatUsd(d.wallet?.creditLimit ?? 0)}`
                  )}
                </p>
              </div>

              {/* Stage 3: Fixed Recurring & Setup (MRC + OTC) */}
              <div className="relative rounded-xl border border-violet-600/30 bg-violet-500/[0.06] p-4">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-violet-900 dark:text-violet-300">
                    <Receipt className="h-3.5 w-3.5" />
                    3. Fixed Monthly & OTC
                  </span>
                  <Badge variant="purple">
                    {m.totalConsumptionCost > 0
                      ? `${Math.round((m.totalFixedCost / m.totalConsumptionCost) * 100)}% of bill`
                      : "MRC"}
                  </Badge>
                </div>
                <p className="mt-2.5 text-2xl font-bold tracking-tight text-foreground">
                  {formatUsd(m.totalFixedCost)}
                </p>
                <p className="mt-0.5 text-xs font-semibold text-foreground/80">
                  DIDs {formatUsd(m.didMrcTotal)} · 10DLC{" "}
                  {formatUsd(m.campaign10DlcMrcTotal)} · Add-ons{" "}
                  {formatUsd(m.addonsMrcTotal)}
                </p>
                <p className="mt-2.5 rounded-lg border border-violet-600/20 bg-card/80 px-2.5 py-1.5 text-xs text-muted-foreground">
                  Add-ons: CF {formatUsd(m.callForwardingMrcTotal)} · CNAM{" "}
                  {formatUsd(m.cnamMrcTotal)} · SMS{" "}
                  {formatUsd(m.smsFeatureMrcTotal)}
                  {m.newOtc > 0 ? ` · OTC ${formatUsd(m.newOtc)}` : ""}
                </p>
              </div>

              {/* Stage 4: Variable Pay-As-You-Go Usage + Total Consumption */}
              <div className="relative rounded-xl border border-amber-600/30 bg-amber-500/[0.07] p-4">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-950 dark:text-amber-300">
                    <Zap className="h-3.5 w-3.5" />
                    4. Metered Usage & Total
                  </span>
                  <Badge variant="warning">
                    Total: {formatUsd(m.totalConsumptionCost)}
                  </Badge>
                </div>
                <p className="mt-2.5 text-2xl font-bold tracking-tight text-foreground">
                  {formatUsd(m.totalMeteredCost)}
                </p>
                <p className="mt-0.5 text-xs font-semibold text-foreground/80">
                  SMS {formatUsd(m.smsUsageCost)} ({formatNumber(m.smsParts)}{" "}
                  parts) · Voice {formatUsd(m.voiceUsageCost)}
                </p>
                <p className="mt-2.5 rounded-lg border border-amber-600/20 bg-card/80 px-2.5 py-1.5 text-xs text-muted-foreground">
                  SMS split: Base{" "}
                  <strong className="text-foreground">
                    {formatUsd(m.smsBaseCost)}
                  </strong>{" "}
                  + Carrier Fees{" "}
                  <strong className="text-foreground">
                    {formatUsd(m.smsCarrierFeeCost)}
                  </strong>
                </p>
              </div>
            </CardContent>
          </Card>

          {/* SECTION 2: 12-MONTH SPEND BREAKDOWN VS TOP-UP PAYMENTS CHART */}
          <Card>
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>
                  12-Month Telnyx Spend Composition vs Auto-Recharge Payments
                </CardTitle>
                <CardDescription>
                  Stacked monthly consumption (DIDs, Add-ons, 10DLC, SMS Usage,
                  Voice Usage) compared against Prepaid Wallet Top-Up Payments.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="purple">
                  Fixed MRC+OTC: {formatUsd(m.totalFixedCost)}
                </Badge>
                <Badge variant="info">
                  SMS+Voice Usage: {formatUsd(m.totalMeteredCost)}
                </Badge>
                <Badge variant="success">
                  Wallet Top-Ups: {formatUsd(m.paymentsAmount)}
                </Badge>
              </div>
            </CardHeader>
            <CardContent>
              <div className="h-80 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={d.trend12m}
                    onClick={(state: any) => {
                      const clickedKey =
                        state?.activePayload?.[0]?.payload?.monthKey;
                      if (clickedKey) setSelectedMonth(clickedKey);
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
                      name="Base DIDs MRC"
                      stackId="spend"
                      fill="#6366f1"
                    />
                    <Bar
                      dataKey="addonsMrc"
                      name="Add-ons (CNAM/CF/SMS)"
                      stackId="spend"
                      fill="#8b5cf6"
                    />
                    <Bar
                      dataKey="campaign10DlcMrc"
                      name="10DLC Campaigns ($10/ea)"
                      stackId="spend"
                      fill="#ec4899"
                    />
                    <Bar
                      dataKey="otcAndOtherFixed"
                      name="Setup (OTC) & Other"
                      stackId="spend"
                      fill="#f59e0b"
                    />
                    <Bar
                      dataKey="smsUsageCost"
                      name="SMS Usage (Base + Carrier)"
                      stackId="spend"
                      fill="#0ea5e9"
                    />
                    <Bar
                      dataKey="voiceUsageCost"
                      name="Voice Minutes Usage"
                      stackId="spend"
                      fill="#14b8a6"
                    />
                    <Line
                      type="monotone"
                      dataKey="paymentsAmount"
                      name="Auto-Recharge Payments"
                      stroke="#10b981"
                      strokeWidth={2.5}
                      dot={{ r: 3.5 }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Tip: Click any month bar to inspect that billing cycle’s
                product attribution, per-number charges, and official invoice.
              </p>
            </CardContent>
          </Card>

          {/* SECTION 3: TABBED DEEP-DIVE ("WHERE & HOW MUCH WE PAY") */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-card p-1.5">
              {(
                [
                  {
                    id: "products",
                    label: `By Convoia Product (${d.productAttribution.length})`,
                  },
                  {
                    id: "rates",
                    label: "Effective Rate Card & Ledger Lines",
                  },
                  {
                    id: "numbers",
                    label: `Per-Number Itemized Costs (${d.numberCharges.length})`,
                  },
                  {
                    id: "invoices",
                    label: `Official Monthly Invoices (${d.invoices.length})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-lg px-3.5 py-2 text-[13.5px] font-semibold transition cursor-pointer ${
                    activeTab === tab.id
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* TAB 1: PRODUCT COST ATTRIBUTION MATRIX */}
            {activeTab === "products" ? (
              <Card className="overflow-hidden">
                <CardHeader className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle>
                      Spend Attribution by Convoia Product — {m.label}
                    </CardTitle>
                    <CardDescription>
                      Combines exact per-number DID MRCs, Add-on MRCs (CNAM
                      $0.40, Call Fwd $0.20, SMS $0.10), proportional 10DLC
                      campaign shares ($10/campaign split across assigned
                      numbers), OTC setup fees, and SMS/Voice usage.
                    </CardDescription>
                  </div>
                  <Badge variant="default">
                    Attributed Total: {formatUsd(productTotals.totalSpend)}
                  </Badge>
                </CardHeader>

                <div className="overflow-x-auto">
                  <table className="min-w-[1160px] w-full text-left text-sm">
                    <thead className="border-b border-border bg-muted/70 text-xs font-semibold uppercase tracking-wider text-foreground/80">
                      <tr>
                        <th className="px-4 py-3">Convoia Product</th>
                        <th className="px-3 py-3 text-right">Numbers</th>
                        <th className="px-3 py-3 text-right">Base DID MRC</th>
                        <th className="px-3 py-3 text-right">
                          Add-ons (CF/CNAM/SMS)
                        </th>
                        <th className="px-3 py-3 text-right">10DLC Share</th>
                        <th className="px-3 py-3 text-right">Setup OTC</th>
                        <th className="px-3 py-3 text-right">
                          SMS Usage (Base+Carrier)
                        </th>
                        <th className="px-3 py-3 text-right">Voice Usage</th>
                        <th className="px-4 py-3 text-right">Total Spend</th>
                        <th className="px-3 py-3 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {d.productAttribution.map((row) => (
                        <tr
                          key={row.product}
                          onClick={() => {
                            setNumProduct(row.product);
                            setActiveTab("numbers");
                          }}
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
                          <td className="px-3 py-3.5 text-right">
                            <Badge variant="outline">
                              {row.sharePct.toFixed(1)}%
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="border-t-2 border-border bg-muted/50 font-mono text-xs font-bold">
                      <tr>
                        <td className="px-4 py-3 font-sans text-sm">
                          Total ({m.label})
                        </td>
                        <td className="px-3 py-3 text-right">
                          {productTotals.numbers}
                        </td>
                        <td className="px-3 py-3 text-right">
                          {formatUsd(productTotals.baseDidMrc)}
                        </td>
                        <td className="px-3 py-3 text-right">
                          {formatUsd(productTotals.addonsMrc)}
                        </td>
                        <td className="px-3 py-3 text-right">
                          {formatUsd(productTotals.dlcShare)}
                        </td>
                        <td className="px-3 py-3 text-right">
                          {formatUsd(productTotals.otc)}
                        </td>
                        <td className="px-3 py-3 text-right">
                          {formatUsd(productTotals.smsUsage)}
                        </td>
                        <td className="px-3 py-3 text-right">
                          {formatUsd(productTotals.voiceUsage)}
                        </td>
                        <td className="px-4 py-3 text-right text-sm">
                          {formatUsd(productTotals.totalSpend)}
                        </td>
                        <td className="px-3 py-3 text-right">100%</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </Card>
            ) : null}

            {/* TAB 2: EFFECTIVE RATE CARD & TELNYX LEDGER LINES */}
            {activeTab === "rates" ? (
              <div className="space-y-5">
                <Card className="overflow-hidden">
                  <CardHeader>
                    <CardTitle>
                      Convoia Effective Telnyx Rate Card ({m.label})
                    </CardTitle>
                    <CardDescription>
                      Verified unit pricing observed directly on your Telnyx
                      account across numbers, add-ons, 10DLC compliance, and
                      usage meters.
                    </CardDescription>
                  </CardHeader>
                  <div className="overflow-x-auto">
                    <table className="min-w-[960px] w-full text-left text-sm">
                      <thead className="border-b border-border bg-muted/70 text-xs font-semibold uppercase tracking-wider text-foreground/80">
                        <tr>
                          <th className="px-4 py-3">Billable Item</th>
                          <th className="px-4 py-3">Charge Type</th>
                          <th className="px-4 py-3">Effective Unit Rate</th>
                          <th className="px-4 py-3">Active Volume</th>
                          <th className="px-4 py-3 text-right">
                            {m.label} Spend
                          </th>
                          <th className="px-4 py-3">How Telnyx Bills It</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {d.rateCard.map((rc) => (
                          <tr key={rc.id} className="hover:bg-accent/30">
                            <td className="px-4 py-3.5 font-semibold text-foreground">
                              {rc.title}
                            </td>
                            <td className="px-4 py-3.5">
                              <Badge
                                variant={
                                  rc.category.includes("Usage")
                                    ? "info"
                                    : rc.category.includes("Compliance")
                                      ? "purple"
                                      : rc.category.includes("Add-on")
                                        ? "warning"
                                        : "secondary"
                                }
                              >
                                {rc.category}
                              </Badge>
                            </td>
                            <td className="px-4 py-3.5 font-mono text-xs font-semibold">
                              {rc.rateDisplay}
                            </td>
                            <td className="px-4 py-3.5 font-mono text-xs">
                              {rc.activeUnitsDisplay}
                            </td>
                            <td className="px-4 py-3.5 text-right font-mono font-bold">
                              {formatUsd(rc.monthlySpend)}
                            </td>
                            <td className="max-w-xs px-4 py-3.5 text-xs text-muted-foreground">
                              {rc.notes}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>

                <Card className="overflow-hidden">
                  <CardHeader>
                    <CardTitle>
                      Raw Telnyx Monthly Ledger Summary (/v2/charges_summary —{" "}
                      {m.startDate} to {m.endDate})
                    </CardTitle>
                    <CardDescription>
                      Official comparative ledger lines distinguishing existing
                      recurring inventory vs newly added numbers/features and
                      wallet top-up payments.
                    </CardDescription>
                  </CardHeader>
                  <div className="overflow-x-auto">
                    <table className="min-w-[880px] w-full text-left text-sm">
                      <thead className="border-b border-border bg-muted/70 text-xs font-semibold uppercase tracking-wider text-foreground/80">
                        <tr>
                          <th className="px-4 py-2.5">Ledger Line</th>
                          <th className="px-4 py-2.5">Category</th>
                          <th className="px-4 py-2.5 text-right">
                            Existing Qty
                          </th>
                          <th className="px-4 py-2.5 text-right">
                            Existing MRC
                          </th>
                          <th className="px-4 py-2.5 text-right">
                            New This Month
                          </th>
                          <th className="px-4 py-2.5 text-right">
                            New Prorated MRC
                          </th>
                          <th className="px-4 py-2.5 text-right">New OTC</th>
                          <th className="px-4 py-2.5 text-right">Line Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {d.categoryLines.map((line) => (
                          <tr key={line.alias} className="hover:bg-accent/30">
                            <td className="px-4 py-3 font-semibold">
                              {line.name}
                            </td>
                            <td className="px-4 py-3">
                              <Badge
                                variant={
                                  line.category === "payment"
                                    ? "success"
                                    : line.category === "compliance"
                                      ? "purple"
                                      : line.category === "addon"
                                        ? "warning"
                                        : "secondary"
                                }
                                className="capitalize"
                              >
                                {line.category}
                              </Badge>
                            </td>
                            <td className="px-4 py-3 text-right font-mono">
                              {line.existingQuantity}
                            </td>
                            <td className="px-4 py-3 text-right font-mono">
                              {line.existingMrc > 0
                                ? formatUsd(line.existingMrc)
                                : "—"}
                            </td>
                            <td className="px-4 py-3 text-right font-mono">
                              {line.newQuantity > 0
                                ? `+${line.newQuantity}`
                                : "0"}
                            </td>
                            <td className="px-4 py-3 text-right font-mono">
                              {line.newMrc > 0 ? formatUsd(line.newMrc) : "—"}
                            </td>
                            <td className="px-4 py-3 text-right font-mono">
                              {line.newOtc > 0 ? formatUsd(line.newOtc) : "—"}
                            </td>
                            <td className="px-4 py-3 text-right font-mono font-bold">
                              {formatUsd(line.totalAmount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              </div>
            ) : null}

            {/* TAB 3: PER-NUMBER ITEMIZED COST EXPLORER */}
            {activeTab === "numbers" ? (
              <Card className="overflow-hidden">
                <CardHeader className="space-y-3">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <CardTitle>
                        Per-Number Itemized Charges (/v2/charges_breakdown —{" "}
                        {m.label})
                      </CardTitle>
                      <CardDescription>
                        Exact per-DID recurring & setup breakdown showing which
                        specific numbers carry CNAM ($0.40), Call Forwarding
                        ($0.20), SMS ($0.10), or Vanity ($2.00) charges.
                      </CardDescription>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        downloadCsv(
                          `telnyx-per-number-charges-${m.monthKey}.csv`,
                          [
                            "Phone Number",
                            "Product",
                            "Status",
                            "Charge Type",
                            "Base DID MRC",
                            "SMS MRC",
                            "Call Forwarding MRC",
                            "CNAM MRC",
                            "OTC Setup",
                            "Total Fixed MRC",
                            "30d Usage Cost",
                            "Total w/ 30d Usage",
                          ],
                          filteredNumberCharges.map((r) => [
                            r.phoneNumber,
                            r.product,
                            r.usageStatus,
                            r.chargeType,
                            r.baseDidMrc.toFixed(2),
                            r.smsMrc.toFixed(2),
                            r.callForwardingMrc.toFixed(2),
                            r.cnamMrc.toFixed(2),
                            r.otcCost.toFixed(2),
                            r.totalMrc.toFixed(2),
                            r.usage30dCost.toFixed(4),
                            r.totalMonthlyWithUsage.toFixed(4),
                          ])
                        )
                      }
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export Numbers Cost CSV ({filteredNumberCharges.length})
                    </Button>
                  </div>

                  {d.productAttribution.length > 0 ? (
                    <ProductSwitchBar
                      value={numProduct}
                      onChange={setNumProduct}
                      products={d.productAttribution.map((p) => ({
                        name: p.product,
                        count: p.numberCount,
                      }))}
                      totalCount={d.numberCharges.length}
                      allLabel="All Projects"
                      label="Project"
                    />
                  ) : null}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <Label>Search Phone / Campaign / Profile</Label>
                      <Input
                        value={numSearch}
                        onChange={(e) => setNumSearch(e.target.value)}
                        placeholder="+1 (206)..., campaign ID, profile…"
                      />
                    </div>
                    <div>
                      <Label>Filter by Convoia Product</Label>
                      <Select
                        value={numProduct}
                        onChange={(e) => setNumProduct(e.target.value)}
                      >
                        <option value="all">All Products</option>
                        {d.productAttribution.map((p) => (
                          <option key={p.product} value={p.product}>
                            {p.product}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <Label>Filter by Paid Add-on / Status</Label>
                      <Select
                        value={numAddonFilter}
                        onChange={(e) => setNumAddonFilter(e.target.value)}
                      >
                        <option value="all">All Numbers</option>
                        <option value="cnam">
                          Paying CNAM Caller ID ($0.40/mo)
                        </option>
                        <option value="cf">
                          Paying Call Forwarding ($0.20/mo)
                        </option>
                        <option value="otc">
                          New Purchase OTC This Month
                        </option>
                        <option value="idle">Idle 30d+ Numbers</option>
                      </Select>
                    </div>
                  </div>
                </CardHeader>

                <div className="overflow-x-auto">
                  <table className="min-w-[1140px] w-full text-left text-sm">
                    <thead className="border-b border-border bg-muted/70 text-xs font-semibold uppercase tracking-wider text-foreground/80">
                      <tr>
                        <th className="px-4 py-2.5">Phone Number</th>
                        <th className="px-3 py-2.5">Product & Status</th>
                        <th className="px-3 py-2.5 text-right">Base DID</th>
                        <th className="px-3 py-2.5 text-right">SMS ($0.10)</th>
                        <th className="px-3 py-2.5 text-right">
                          Call Fwd ($0.20)
                        </th>
                        <th className="px-3 py-2.5 text-right">CNAM ($0.40)</th>
                        <th className="px-3 py-2.5 text-right">Setup OTC</th>
                        <th className="px-3 py-2.5 text-right">Fixed MRC</th>
                        <th className="px-3 py-2.5 text-right">30d Usage</th>
                        <th className="px-4 py-2.5 text-right">
                          Total (MRC + 30d)
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredNumberCharges.map((r) => (
                        <tr
                          key={r.phoneDigits}
                          onClick={() => inspectNumber(r.phoneNumber)}
                          className="cursor-pointer transition-colors hover:bg-accent/45"
                        >
                          <td className="whitespace-nowrap px-4 py-3">
                            <div className="font-mono font-semibold text-foreground">
                              <CopyablePhone value={r.phoneNumber} />
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                              <span>
                                {r.chargeType.includes("vanity")
                                  ? "Vanity DID"
                                  : "Local DID"}
                              </span>
                              {r.doNotRelease ? <ProtectedBadge /> : null}
                            </div>
                          </td>
                          <td className="max-w-[260px] px-3 py-3">
                            <div className="font-semibold">{r.product}</div>
                            {r.assignedOwnerLabel ? (
                              <div className="truncate text-xs font-medium text-foreground/80">
                                {r.assignedOwnerLabel}
                              </div>
                            ) : null}
                            {r.purposeNote ? (
                              <div
                                title={r.purposeNote}
                                className="truncate text-xs text-muted-foreground"
                              >
                                {r.purposeNote}
                              </div>
                            ) : null}
                            <div className="mt-1 flex flex-wrap items-center gap-1">
                              {r.usageStatus === "released" ? (
                                <Badge variant="secondary">Released</Badge>
                              ) : (
                                <UsageStatusBadge status={r.usageStatus} />
                              )}
                              {(r.tags ?? []).slice(0, 3).map((tg) => (
                                <NumberTagBadge key={tg} tag={tg} size="xs" />
                              ))}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right font-mono">
                            {formatUsd(r.baseDidMrc)}
                          </td>
                          <td className="px-3 py-3 text-right font-mono">
                            {r.smsMrc > 0 ? formatUsd(r.smsMrc) : "—"}
                          </td>
                          <td className="px-3 py-3 text-right font-mono">
                            {r.callForwardingMrc > 0 ? (
                              <span className="font-semibold text-violet-700 dark:text-violet-300">
                                {formatUsd(r.callForwardingMrc)}
                              </span>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-3 py-3 text-right font-mono">
                            {r.cnamMrc > 0 ? (
                              <span className="font-semibold text-amber-700 dark:text-amber-300">
                                {formatUsd(r.cnamMrc)}
                              </span>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-3 py-3 text-right font-mono">
                            {r.otcCost > 0 ? formatUsd(r.otcCost) : "—"}
                          </td>
                          <td className="px-3 py-3 text-right font-mono font-semibold">
                            {formatUsd(r.totalMrc)}/mo
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-xs">
                            <div>{formatUsd(r.usage30dCost, 3)}</div>
                            <div className="text-[11px] text-muted-foreground">
                              {r.outbound30d + r.inbound30d} sms · {r.calls30d}{" "}
                              calls
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold">
                            {formatUsd(r.totalMonthlyWithUsage)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            ) : null}

            {/* TAB 4: OFFICIAL TELNYX MONTHLY INVOICES */}
            {activeTab === "invoices" ? (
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
                  <div className="w-full sm:w-72">
                    <Input
                      value={invSearch}
                      onChange={(e) => setInvSearch(e.target.value)}
                      placeholder="Filter by YYYY-MM or Invoice UUID…"
                    />
                  </div>
                </CardHeader>

                <div className="overflow-x-auto">
                  <table className="min-w-[920px] w-full text-left text-sm">
                    <thead className="border-b border-border bg-muted/70 text-xs font-semibold uppercase tracking-wider text-foreground/80">
                      <tr>
                        <th className="px-4 py-2.5">Billing Period</th>
                        <th className="px-4 py-2.5">Invoice UUID</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5 text-right">
                          Fixed MRC + OTC
                        </th>
                        <th className="px-4 py-2.5 text-right">
                          SMS + Voice Usage
                        </th>
                        <th className="px-4 py-2.5 text-right">
                          Top-Up Payments
                        </th>
                        <th className="px-4 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredInvoices.map((inv) => (
                        <tr key={inv.invoiceId} className="hover:bg-accent/35">
                          <td className="px-4 py-3.5">
                            <div className="font-semibold text-foreground">
                              {inv.periodStart} → {inv.periodEnd}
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
                                  onClick={() => {
                                    setSelectedMonth(inv.monthKey);
                                    setActiveTab("products");
                                  }}
                                >
                                  Inspect Cycle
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
                                onClick={() =>
                                  void handleDownloadInvoice(inv.invoiceId)
                                }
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
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            ) : null}
          </div>

          {/* SECTION 4: ACTIONABLE COST OPTIMIZER ("WHERE WE CAN SAVE MONEY") */}
          <Card id="optimizer" className="border-emerald-600/30">
            <CardHeader className="bg-emerald-500/[0.04] sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <TrendingDown className="h-4 w-4 text-emerald-600" />
                  Telnyx Cost Optimizer & Wasted-Spend Recovery
                </CardTitle>
                <CardDescription>
                  Deduplicated monthly recurring savings from unused CNAM
                  ($0.40/mo), unused Call Forwarding ($0.20/mo), and idle
                  unlocked numbers with 0 traffic in 30+ days.
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="success" className="px-3 py-1 text-sm">
                  Potential Savings:{" "}
                  {formatUsd(d.optimizer.totalPotentialMonthlySavings)}/mo (
                  {formatUsd(d.optimizer.totalPotentialAnnualSavings)}/yr)
                </Badge>
              </div>
            </CardHeader>

            <CardContent className="space-y-5">
              {/* Billing Advisories */}
              {d.optimizer.advisories.length > 0 ? (
                <div className="space-y-2.5">
                  {d.optimizer.advisories.map((adv) => (
                    <div
                      key={adv.id}
                      className={`flex items-start gap-3 rounded-xl border p-3.5 text-[13.5px] ${
                        adv.severity === "warn"
                          ? "border-amber-600/35 bg-amber-500/10 text-amber-950 dark:text-amber-200"
                          : "border-sky-600/30 bg-sky-500/10 text-sky-950 dark:text-sky-200"
                      }`}
                    >
                      {adv.severity === "warn" ? (
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      ) : (
                        <Info className="mt-0.5 h-4 w-4 shrink-0" />
                      )}
                      <div>
                        <p className="font-semibold">{adv.title}</p>
                        <p className="mt-0.5 opacity-90">{adv.description}</p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                {/* Bucket 1: Unused CNAM Caller ID ($0.40/mo) */}
                <div className="flex flex-col justify-between rounded-xl border border-border bg-muted/20 p-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="font-bold text-foreground">
                        Unused CNAM Caller ID
                      </h4>
                      <Badge variant="warning">
                        Save {formatUsd(d.optimizer.unusedCnam.monthlySavings)}
                        /mo
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {d.optimizer.unusedCnam.count} number(s) paying $0.40/mo
                      for outbound voice Caller ID Name despite 0 voice calls in
                      the last 30 days.
                    </p>

                    {d.optimizer.unusedCnam.items.length > 0 ? (
                      <ul className="mt-3 max-h-48 space-y-1.5 overflow-y-auto pr-1 text-xs">
                        {d.optimizer.unusedCnam.items.map((item) => (
                          <li
                            key={item.phoneDigits}
                            className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-2.5 py-2"
                          >
                            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                              <CopyablePhone
                                value={item.phoneNumber}
                                onClickNumber={() =>
                                  inspectNumber(item.phoneNumber)
                                }
                                textClassName="font-semibold text-primary"
                                iconSize="xs"
                              />
                              <span className="font-sans font-normal text-muted-foreground">
                                ({item.product})
                              </span>
                            </div>
                            {isAdmin ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 px-2 text-xs"
                                onClick={() =>
                                  setConfirmAction({
                                    action: "disable_cnam",
                                    phoneNumbers: [item.phoneNumber],
                                    monthlySavings: item.monthlySavings,
                                  })
                                }
                              >
                                Disable (-{formatUsd(item.monthlySavings)})
                              </Button>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-4 flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="h-4 w-4" />
                        No wasted CNAM charges detected!
                      </p>
                    )}
                  </div>

                  {d.optimizer.unusedCnam.count > 0 ? (
                    <div className="mt-4 pt-2">
                      <Button
                        size="sm"
                        variant="outline"
                        className="w-full"
                        disabled={!isAdmin}
                        onClick={() =>
                          setConfirmAction({
                            action: "disable_cnam",
                            phoneNumbers: d.optimizer.unusedCnam.items.map(
                              (i) => i.phoneNumber
                            ),
                            monthlySavings:
                              d.optimizer.unusedCnam.monthlySavings,
                          })
                        }
                      >
                        {isAdmin ? (
                          <Sparkles className="h-3.5 w-3.5" />
                        ) : (
                          <Lock className="h-3.5 w-3.5" />
                        )}
                        Disable CNAM on All {d.optimizer.unusedCnam.count}{" "}
                        Numbers (Save{" "}
                        {formatUsd(d.optimizer.unusedCnam.monthlySavings)}/mo)
                      </Button>
                    </div>
                  ) : null}
                </div>

                {/* Bucket 2: Unused Call Forwarding ($0.20/mo) */}
                <div className="flex flex-col justify-between rounded-xl border border-border bg-muted/20 p-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="font-bold text-foreground">
                        Idle Call Forwarding
                      </h4>
                      <Badge variant="purple">
                        Save{" "}
                        {formatUsd(
                          d.optimizer.unusedCallForwarding.monthlySavings
                        )}
                        /mo
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {d.optimizer.unusedCallForwarding.count} idle/spare
                      number(s) paying $0.20/mo for Call Forwarding with 0 calls
                      in 30+ days.
                    </p>

                    {d.optimizer.unusedCallForwarding.items.length > 0 ? (
                      <ul className="mt-3 max-h-48 space-y-1.5 overflow-y-auto pr-1 text-xs">
                        {d.optimizer.unusedCallForwarding.items.map((item) => (
                          <li
                            key={item.phoneDigits}
                            className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-2.5 py-2"
                          >
                            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                              <CopyablePhone
                                value={item.phoneNumber}
                                onClickNumber={() =>
                                  inspectNumber(item.phoneNumber)
                                }
                                textClassName="font-semibold text-primary"
                                iconSize="xs"
                              />
                              <span className="font-sans font-normal text-muted-foreground">
                                ({item.product})
                              </span>
                            </div>
                            {isAdmin ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 px-2 text-xs"
                                onClick={() =>
                                  setConfirmAction({
                                    action: "disable_call_forwarding",
                                    phoneNumbers: [item.phoneNumber],
                                    monthlySavings: item.monthlySavings,
                                  })
                                }
                              >
                                Turn Off (-{formatUsd(item.monthlySavings)})
                              </Button>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-4 flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="h-4 w-4" />
                        No idle call forwarding add-ons found!
                      </p>
                    )}
                  </div>

                  {d.optimizer.unusedCallForwarding.count > 0 ? (
                    <div className="mt-4 pt-2">
                      <Button
                        size="sm"
                        variant="outline"
                        className="w-full"
                        disabled={!isAdmin}
                        onClick={() =>
                          setConfirmAction({
                            action: "disable_call_forwarding",
                            phoneNumbers:
                              d.optimizer.unusedCallForwarding.items.map(
                                (i) => i.phoneNumber
                              ),
                            monthlySavings:
                              d.optimizer.unusedCallForwarding.monthlySavings,
                          })
                        }
                      >
                        {isAdmin ? (
                          <PhoneForwarded className="h-3.5 w-3.5" />
                        ) : (
                          <Lock className="h-3.5 w-3.5" />
                        )}
                        Disable Forwarding on All{" "}
                        {d.optimizer.unusedCallForwarding.count} Idle Numbers
                      </Button>
                    </div>
                  ) : null}
                </div>

                {/* Bucket 3: Idle 30d+ Unlocked Numbers ($1.00 - $1.70/mo) */}
                <div className="flex flex-col justify-between rounded-xl border border-border bg-muted/20 p-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="font-bold text-foreground">
                        Idle 30d+ Unlocked DIDs
                      </h4>
                      <Badge variant="info">
                        Save{" "}
                        {formatUsd(
                          d.optimizer.idleUnlockedNumbers.monthlySavings
                        )}
                        /mo
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {d.optimizer.idleUnlockedNumbers.count} unlocked number(s)
                      with 0 SMS & 0 voice calls in 30+ days burning full DID +
                      add-on MRC.
                    </p>

                    {d.optimizer.idleUnlockedNumbers.items.length > 0 ? (
                      <ul className="mt-3 max-h-48 space-y-1.5 overflow-y-auto pr-1 text-xs">
                        {d.optimizer.idleUnlockedNumbers.items.map((item) => (
                          <li
                            key={item.phoneDigits}
                            className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-2.5 py-2"
                          >
                            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                              <CopyablePhone
                                value={item.phoneNumber}
                                onClickNumber={() =>
                                  inspectNumber(item.phoneNumber)
                                }
                                textClassName="font-semibold text-primary"
                                iconSize="xs"
                              />
                              <span className="font-sans font-normal text-muted-foreground">
                                ({formatUsd(item.monthlySavings)}/mo)
                              </span>
                            </div>
                            {isAdmin ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 px-2 text-xs text-rose-600 hover:text-rose-700"
                                onClick={() =>
                                  openReleaseForCandidates([item.phoneDigits])
                                }
                              >
                                Release…
                              </Button>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-4 flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="h-4 w-4" />
                        No unlocked idle numbers wasting MRC!
                      </p>
                    )}
                  </div>

                  {d.optimizer.idleUnlockedNumbers.count > 0 ? (
                    <div className="mt-4 flex gap-2 pt-2">
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1"
                        onClick={() =>
                          router.push("/phone-numbers?usage=idle_30d")
                        }
                      >
                        Review Idle Pool
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Button>
                      {isAdmin ? (
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() =>
                            openReleaseForCandidates(
                              d.optimizer.idleUnlockedNumbers.items
                                .slice(0, 25)
                                .map((i) => i.phoneDigits)
                            )
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Safe Release
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>
            </CardContent>
          </Card>
        </>
      ) : null}

      {/* Optimizer Confirmation Modal */}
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
            ? "This turns off outbound voice CNAM Caller ID listing ($0.40/mo per number) on Telnyx for the selected zero-call numbers. Outbound & inbound SMS delivery is completely unaffected."
            : "This turns off Voice Call Forwarding ($0.20/mo per number) on Telnyx for the selected idle numbers. You can re-enable forwarding anytime from Number Details."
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

      {/* Safe Snapshot Number Release Modal */}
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
