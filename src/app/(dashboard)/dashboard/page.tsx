"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  DollarSign,
  MessageSquare,
  Phone,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { KpiStatCard } from "@/components/telnyx/status-pills";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Skeleton,
} from "@/components/ui/surface";
import { formatDurationSec, formatNumber, formatUsd } from "@/lib/utils";

const PRESETS = [
  { id: "24h", label: "24h" },
  { id: "7d", label: "7 Days" },
  { id: "30d", label: "30 Days" },
  { id: "90d", label: "90 Days" },
  { id: "365d", label: "1 Year" },
  { id: "custom", label: "Custom" },
];

export default function OverviewDashboardPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [preset, setPreset] = useState("30d");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const overviewQ = useQuery({
    queryKey: ["telnyx", "overview", preset, from, to],
    queryFn: async () => {
      const sp = new URLSearchParams({ preset });
      if (preset === "custom" && from && to) {
        sp.set("from", from);
        sp.set("to", to);
      }
      const res = await fetch(`/api/telnyx/overview?${sp.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to load dashboard");
      return json;
    },
    enabled: preset !== "custom" || Boolean(from && to),
  });

  const fullSyncMut = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/telnyx/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "full" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Deep sync failed");
      return data;
    },
    onSuccess: async () => {
      toast.success("Completed deep 30-day Telnyx sync across all products!");
      await queryClient.invalidateQueries({ queryKey: ["telnyx"] });
    },
    onError: (err: any) => toast.error(err?.message || "Sync failed"),
  });

  const d = overviewQ.data;

  return (
    <div className="space-y-6">
      {/* Header & Range Picker */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Telnyx Account Overview
          </h1>
          <p className="mt-1 text-sm font-medium text-muted-foreground">
            Complete visibility across all Telnyx phone numbers, 10DLC campaign
            slots, outbound/inbound SMS, and voice calls in one place.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-border bg-card p-1 shadow-2xs">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPreset(p.id)}
                className={`rounded-lg px-3 py-1.5 text-[13px] font-semibold transition cursor-pointer ${
                  preset === p.id
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <Button
            size="sm"
            variant="outline"
            disabled={fullSyncMut.isPending}
            onClick={() => fullSyncMut.mutate()}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${fullSyncMut.isPending ? "animate-spin" : ""}`}
            />
            {fullSyncMut.isPending ? "Deep Syncing…" : "Deep Sync 30d"}
          </Button>
        </div>
      </div>

      {preset === "custom" ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3">
          <Input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="w-44"
          />
          <span className="text-xs text-muted-foreground">to</span>
          <Input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="w-44"
          />
        </div>
      ) : null}

      {overviewQ.isLoading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-28" />
            ))}
          </div>
          <Skeleton className="h-80" />
        </div>
      ) : overviewQ.isError ? (
        <Card className="border-rose-500/30 bg-rose-500/10 p-5 text-sm text-rose-700 dark:text-rose-300">
          {(overviewQ.error as Error)?.message}
        </Card>
      ) : d ? (
        <>
          {/* Alerts Strip */}
          {d.alerts?.length > 0 ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {d.alerts.map((a: any) => (
                <Link
                  key={a.id}
                  href={a.href}
                  className={`flex items-start justify-between gap-3 rounded-xl border p-4 text-[13.5px] transition hover:shadow-sm ${
                    a.severity === "danger"
                      ? "border-rose-600/35 bg-rose-500/10 text-rose-900 dark:text-rose-200"
                      : a.severity === "info"
                        ? "border-sky-600/35 bg-sky-500/10 text-sky-950 dark:text-sky-200"
                        : "border-amber-600/35 bg-amber-500/12 text-amber-950 dark:text-amber-200"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <p className="font-semibold">{a.title}</p>
                      <p className="mt-0.5 opacity-85">{a.description}</p>
                    </div>
                  </div>
                  <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 opacity-60" />
                </Link>
              ))}
            </div>
          ) : null}

          {/* 6 Core KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <KpiStatCard
              label="Total Phone Numbers"
              value={formatNumber(d.numbersSummary.total)}
              sublabel={`${d.numbersSummary.protected} locked · ~${formatUsd(d.numbersSummary.estimatedMonthlyCost)}/mo`}
              icon={Phone}
              tone="default"
              onClick={() => router.push("/phone-numbers")}
            />
            <KpiStatCard
              label="Used vs Available"
              value={`${d.numbersSummary.used} / ${d.numbersSummary.available}`}
              sublabel={`${d.numbersSummary.used} Used · ${d.numbersSummary.available} Available · ${d.numbersSummary.idle_30d} Idle`}
              icon={CheckCircle2}
              tone="success"
              onClick={() => router.push("/phone-numbers?usage=available")}
            />
            <KpiStatCard
              label="10DLC Slots (Used / Free)"
              value={`${d.campaignsSummary.totalUsedSlots} / ${d.campaignsSummary.totalAvailableSlots}`}
              sublabel={`${d.campaignsSummary.totalCampaigns} campaigns · ${formatUsd(d.campaignsSummary.totalMonthlyFee ?? 0)}/mo`}
              icon={ShieldCheck}
              tone="purple"
              onClick={() => router.push("/campaigns")}
            />
            <KpiStatCard
              label="Messages Sent (Outbound)"
              value={formatNumber(d.smsSummary.outbound)}
              sublabel={`${d.smsSummary.deliveryRatePct}% delivered · ${d.smsSummary.failed} failed`}
              icon={MessageSquare}
              tone="info"
              onClick={() => router.push("/sms-analytics?direction=outbound")}
            />
            <KpiStatCard
              label="Incoming SMS Replies"
              value={formatNumber(d.smsSummary.inbound)}
              sublabel={`${formatNumber(d.smsSummary.segments)} total SMS segments`}
              icon={MessageSquare}
              tone="success"
              onClick={() => router.push("/incoming-sms")}
            />
            <KpiStatCard
              label="Wallet & Monthly MRC"
              value={
                d.balance
                  ? formatUsd(d.balance.balance)
                  : formatNumber(d.callsSummary.total)
              }
              sublabel={
                d.fixedMonthlyRecurringTotal
                  ? `Fixed: ~${formatUsd(d.fixedMonthlyRecurringTotal)}/mo · ${d.callsSummary.total} calls`
                  : d.balance
                    ? `Bal: ${formatUsd(d.balance.balance)} · ${formatDurationSec(d.callsSummary.durationSec)}`
                    : `${d.numbersSummary.voiceForwarding} numbers forwarded`
              }
              icon={d.balance ? DollarSign : PhoneCall}
              tone="warning"
              onClick={() => router.push("/billing")}
            />
          </div>

          {/* Trend Chart */}
          <Card>
            <CardHeader className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>Account-Wide SMS & Voice Activity</CardTitle>
                <CardDescription>
                  Outbound SMS, Inbound SMS, Failed Deliveries, and Voice Calls
                  ({formatUsd(d.smsSummary.cost + d.callsSummary.cost, 3)} usage
                  spend in range)
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <Badge variant="info">
                  Outbound: {formatNumber(d.smsSummary.outbound)}
                </Badge>
                <Badge variant="success">
                  Inbound: {formatNumber(d.smsSummary.inbound)}
                </Badge>
                <Badge variant="danger">
                  Failed: {formatNumber(d.smsSummary.failed)}
                </Badge>
                <Badge variant="purple">
                  Calls: {formatNumber(d.callsSummary.total)}
                </Badge>
              </div>
            </CardHeader>
            <CardContent>
              {d.series.length === 0 ? (
                <div className="flex h-64 items-center justify-center text-xs text-muted-foreground">
                  No SMS or Voice records found in this date range. Click “Deep
                  Sync 30d” to pull full history from Telnyx.
                </div>
              ) : (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={d.series}>
                      <defs>
                        <linearGradient id="gOut" x1="0" y1="0" x2="0" y2="1">
                          <stop
                            offset="5%"
                            stopColor="#3b82f6"
                            stopOpacity={0.28}
                          />
                          <stop
                            offset="95%"
                            stopColor="#3b82f6"
                            stopOpacity={0}
                          />
                        </linearGradient>
                        <linearGradient id="gIn" x1="0" y1="0" x2="0" y2="1">
                          <stop
                            offset="5%"
                            stopColor="#10b981"
                            stopOpacity={0.28}
                          />
                          <stop
                            offset="95%"
                            stopColor="#10b981"
                            stopOpacity={0}
                          />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="currentColor"
                        className="text-border"
                      />
                      <XAxis
                        dataKey="bucket"
                        tick={{ fontSize: 11 }}
                        tickLine={false}
                      />
                      <YAxis tick={{ fontSize: 11 }} tickLine={false} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Area
                        type="monotone"
                        dataKey="outboundSms"
                        name="Outbound SMS"
                        stroke="#3b82f6"
                        fill="url(#gOut)"
                        strokeWidth={2}
                      />
                      <Area
                        type="monotone"
                        dataKey="inboundSms"
                        name="Inbound SMS"
                        stroke="#10b981"
                        fill="url(#gIn)"
                        strokeWidth={2}
                      />
                      <Area
                        type="monotone"
                        dataKey="failedSms"
                        name="Failed SMS"
                        stroke="#e11d48"
                        fill="transparent"
                        strokeWidth={2}
                      />
                      <Area
                        type="monotone"
                        dataKey="calls"
                        name="Voice Calls"
                        stroke="#8b5cf6"
                        fill="transparent"
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Product Breakdown Table */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Numbers & Traffic by Convoia Product</CardTitle>
                <CardDescription>
                  Auto-classified from Messaging Profile webhook URLs, profile
                  names, tags, and admin overrides.
                </CardDescription>
              </div>
              <div className="flex items-center gap-4">
                <Link
                  href="/billing"
                  className="text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-300"
                >
                  Pricing & Billing Flow →
                </Link>
                <Link
                  href="/phone-numbers"
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Open Full Inventory →
                </Link>
              </div>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-muted/70 text-xs font-semibold uppercase tracking-wider text-foreground/80">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Product</th>
                    <th className="px-4 py-3 text-right font-semibold">
                      Total Numbers
                    </th>
                    <th className="px-4 py-3 text-right font-semibold">Used</th>
                    <th className="px-4 py-3 text-right font-semibold">
                      Available
                    </th>
                    <th className="px-4 py-3 text-right font-semibold">
                      Idle 30d+
                    </th>
                    <th className="px-4 py-3 text-right font-semibold">
                      30d Sent SMS
                    </th>
                    <th className="px-4 py-3 text-right font-semibold">
                      30d Received SMS
                    </th>
                    <th className="px-4 py-3 text-right font-semibold">
                      30d Voice Calls
                    </th>
                    <th className="px-4 py-3 text-right font-semibold">
                      Fixed Number MRC
                    </th>
                    <th className="px-4 py-3 text-right font-semibold">
                      30d Usage Cost
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(d.productBreakdown ?? []).map((row: any) => (
                    <tr
                      key={row.product}
                      onClick={() =>
                        router.push(
                          `/phone-numbers?product=${encodeURIComponent(row.product)}`
                        )
                      }
                      className="cursor-pointer hover:bg-primary/[0.04]"
                    >
                      <td className="px-4 py-3.5 font-semibold text-foreground">
                        {row.product}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-semibold">
                        {row.totalNumbers}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-semibold text-sky-700 dark:text-sky-300">
                        {row.usedNumbers}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                        {row.availableNumbers}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-semibold text-amber-700 dark:text-amber-300">
                        {row.idleNumbers}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-medium">
                        {formatNumber(row.outbound30d)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-medium">
                        {formatNumber(row.inbound30d)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-medium">
                        {formatNumber(row.calls30d)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-medium">
                        {formatUsd(row.fixedMrc ?? row.totalNumbers)}/mo
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-medium">
                        {formatUsd(row.cost30d, 3)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      ) : null}
    </div>
  );
}
