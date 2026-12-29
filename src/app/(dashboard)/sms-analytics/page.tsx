"use client";

import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Download,
  Search,
  Send,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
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
import { CopyablePhone } from "@/components/telnyx/copyable-phone";
import { useInspector } from "@/components/telnyx/inspector-context";
import { SendTestSmsDialog } from "@/components/telnyx/send-test-sms-dialog";
import {
  DeliveryStatusBadge,
  DirectionBadge,
  KpiStatCard,
} from "@/components/telnyx/status-pills";
import {
  NumberTagBadge,
  ProductSwitchBar,
} from "@/components/telnyx/tag-pills";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Skeleton,
} from "@/components/ui/surface";
import {
  downloadCsv,
  formatDateTime,
  formatNumber,
  formatPhoneDisplay,
  formatUsd,
} from "@/lib/utils";
import type {
  TelnyxCampaignRow,
  TelnyxMessageRow,
  TelnyxNumberRow,
  TelnyxProfileRow,
} from "@/types/telnyx";

const PRESETS = [
  { id: "24h", label: "24h" },
  { id: "7d", label: "7d" },
  { id: "30d", label: "30d" },
  { id: "90d", label: "90d" },
  { id: "365d", label: "1y" },
  { id: "custom", label: "Custom" },
];

function SmsAnalyticsContent() {
  const searchParams = useSearchParams();
  const { inspectMessage, inspectNumber } = useInspector();

  const [preset, setPreset] = useState("30d");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [direction, setDirection] = useState(
    () => searchParams.get("direction") ?? "all"
  );
  const [status, setStatus] = useState(
    () => searchParams.get("status") ?? "all"
  );
  const [product, setProduct] = useState(
    () => searchParams.get("product") ?? "all"
  );
  const [phone, setPhone] = useState("");
  const [campaignId, setCampaignId] = useState("all");
  const [profileId, setProfileId] = useState("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);

  const [uuidLookup, setUuidLookup] = useState("");
  const [sendOpen, setSendOpen] = useState(false);

  const numbersQ = useQuery<{ summary: any; rows: TelnyxNumberRow[] }>({
    queryKey: ["telnyx", "numbers"],
    queryFn: async () => (await fetch("/api/telnyx/numbers")).json(),
  });

  const campaignsQ = useQuery<{ campaigns: TelnyxCampaignRow[] }>({
    queryKey: ["telnyx", "campaigns"],
    queryFn: async () => (await fetch("/api/telnyx/campaigns")).json(),
  });

  const profilesQ = useQuery<{ profiles: TelnyxProfileRow[] }>({
    queryKey: ["telnyx", "profiles"],
    queryFn: async () => (await fetch("/api/telnyx/profiles")).json(),
  });

  const smsQ = useQuery({
    queryKey: [
      "telnyx",
      "messages",
      preset,
      from,
      to,
      direction,
      status,
      product,
      phone,
      campaignId,
      profileId,
      q,
      page,
    ],
    queryFn: async () => {
      const sp = new URLSearchParams({
        preset,
        direction,
        status,
        product,
        campaignId,
        profileId,
        page: String(page),
        pageSize: "30",
      });
      if (preset === "custom" && from && to) {
        sp.set("from", from);
        sp.set("to", to);
      }
      if (phone.trim()) sp.set("phone", phone.trim());
      if (q.trim()) sp.set("q", q.trim());
      const res = await fetch(`/api/telnyx/messages?${sp.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to load SMS analytics");
      return json;
    },
    enabled: preset !== "custom" || Boolean(from && to),
  });

  const d = smsQ.data;
  const byProduct: Record<string, number> =
    numbersQ.data?.summary?.byProduct ?? {};
  const products = Object.keys(byProduct).sort();
  const productSwitchItems = Object.entries(byProduct)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name, count]) => ({ name, count }));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            SMS Analytics & Message Explorer
          </h1>
          <p className="mt-1 text-sm font-medium text-muted-foreground">
            Account-wide outbound & inbound SMS throughput, delivery status,
            carrier failure reasons, live UUID lookup, and Test SMS sender.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {d?.messages?.length ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                downloadCsv(
                  `telnyx-sms-logs-${new Date().toISOString().slice(0, 10)}.csv`,
                  [
                    "Sent At",
                    "Message UUID",
                    "Direction",
                    "Delivery Status",
                    "From",
                    "To",
                    "Product",
                    "Campaign ID",
                    "Carrier",
                    "Segments",
                    "Cost",
                    "Text",
                  ],
                  (d.messages as TelnyxMessageRow[]).map((m) => [
                    m.sentAt,
                    m.messageUuid,
                    m.direction,
                    m.deliveryStatus,
                    m.from,
                    m.to,
                    m.product,
                    m.campaignId,
                    m.carrier,
                    m.parts,
                    m.cost,
                    m.text,
                  ])
                )
              }
            >
              <Download className="h-3.5 w-3.5" />
              Export Page CSV
            </Button>
          ) : null}
          <Button size="sm" onClick={() => setSendOpen(true)}>
            <Send className="h-3.5 w-3.5" />
            Send Test SMS
          </Button>
        </div>
      </div>

      {/* Live Telnyx Message ID Lookup Bar */}
      <Card className="p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (uuidLookup.trim()) inspectMessage(uuidLookup.trim());
          }}
          className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div>
            <p className="text-sm font-bold text-foreground">
              Live Telnyx Message UUID Lookup
            </p>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              Paste any Telnyx message UUID to fetch live carrier delivery
              status, segments, cost, error code, and raw JSON.
            </p>
          </div>
          <div className="flex w-full gap-2 sm:w-auto sm:min-w-[400px]">
            <Input
              value={uuidLookup}
              onChange={(e) => setUuidLookup(e.target.value)}
              placeholder="e.g. 40318b9a-7c12-4d3e-9a01-…"
              className="font-mono text-[13.5px]"
            />
            <Button type="submit" size="sm" disabled={!uuidLookup.trim()}>
              <Search className="h-3.5 w-3.5" />
              Inspect
            </Button>
          </div>
        </form>
      </Card>

      {/* Project / Product Switch Bar */}
      {productSwitchItems.length > 0 ? (
        <ProductSwitchBar
          value={product}
          onChange={(next) => {
            setProduct(next);
            setPage(1);
          }}
          products={productSwitchItems}
          totalCount={numbersQ.data?.summary?.total}
          allLabel="All Projects"
          label="Project"
        />
      ) : null}

      {/* Complete Filters Toolbar */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-border bg-muted/30 p-1">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setPreset(p.id);
                  setPage(1);
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  preset === p.id
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-lg border border-border bg-muted/30 p-1">
            {(["all", "outbound", "inbound"] as const).map((dir) => (
              <button
                key={dir}
                type="button"
                onClick={() => {
                  setDirection(dir);
                  setPage(1);
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize cursor-pointer ${
                  direction === dir
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {dir}
              </button>
            ))}
          </div>
        </div>

        {preset === "custom" ? (
          <div className="flex flex-wrap items-center gap-2">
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

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-7">
          <div className="lg:col-span-2">
            <Label>Search Text / Phone / Carrier / UUID</Label>
            <Input
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Keyword, +1 number, error code, UUID…"
            />
          </div>

          <div>
            <Label>Delivery Status</Label>
            <Select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All Statuses</option>
              <option value="delivered">Delivered</option>
              <option value="sent">Sent</option>
              <option value="received">Received</option>
              <option value="queued">Queued / Sending</option>
              <option value="failed_any">Any Failed</option>
              <option value="delivery_failed">Delivery Failed</option>
              <option value="sending_failed">Sending Failed</option>
            </Select>
          </div>

          <div>
            <Label>Product</Label>
            <Select
              value={product}
              onChange={(e) => {
                setProduct(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All Products</option>
              {products.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <Label>10DLC Campaign</Label>
            <Select
              value={campaignId}
              onChange={(e) => {
                setCampaignId(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All Campaigns</option>
              {(campaignsQ.data?.campaigns ?? []).map((c) => (
                <option key={c.campaignId} value={c.campaignId}>
                  {c.campaignName} ({c.campaignId})
                </option>
              ))}
            </Select>
          </div>

          <div>
            <Label>Owned Number</Label>
            <Select
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Owned Numbers</option>
              {(numbersQ.data?.rows ?? []).map((n) => (
                <option key={n.phoneNumber} value={n.phoneNumber}>
                  {formatPhoneDisplay(n.phoneNumber)} ({n.product})
                </option>
              ))}
            </Select>
          </div>

          <div>
            <Label>Messaging Profile</Label>
            <Select
              value={profileId}
              onChange={(e) => {
                setProfileId(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All Profiles</option>
              {(profilesQ.data?.profiles ?? []).map((p) => (
                <option key={p.profileId} value={p.profileId}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>
        </div>
      </Card>

      {smsQ.isLoading ? (
        <Skeleton className="h-96 w-full" />
      ) : d ? (
        <>
          {/* KPIs */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
            <KpiStatCard
              label="Total SMS"
              value={formatNumber(d.totals.total)}
              sublabel={`${formatNumber(d.totals.segments)} segments`}
            />
            <KpiStatCard
              label="Outbound Sent"
              value={formatNumber(d.totals.outbound)}
              sublabel="Us → Customer"
              tone="info"
            />
            <KpiStatCard
              label="Delivery Rate"
              value={`${d.totals.deliveryRatePct}%`}
              sublabel={`${formatNumber(d.totals.delivered)} delivered`}
              tone="success"
            />
            <KpiStatCard
              label="Inbound Received"
              value={formatNumber(d.totals.inbound)}
              sublabel="Customer → Us"
              tone="success"
            />
            <KpiStatCard
              label="Failed Deliveries"
              value={formatNumber(d.totals.failed)}
              sublabel="Carrier / routing errors"
              tone={d.totals.failed > 0 ? "danger" : "success"}
            />
            <KpiStatCard
              label="Carrier Spend"
              value={formatUsd(d.totals.cost, 3)}
              sublabel="Telnyx MDR cost"
              tone="purple"
            />
          </div>

          {/* Chart + Breakdowns */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>SMS Volume Over Time</CardTitle>
                <CardDescription>
                  Grouped by {d.range.grain} across matching filters
                </CardDescription>
              </CardHeader>
              <CardContent>
                {d.series.length === 0 ? (
                  <div className="flex h-60 items-center justify-center text-xs text-muted-foreground">
                    No messages in this filter window.
                  </div>
                ) : (
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={d.series}>
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="currentColor"
                          className="text-border"
                        />
                        <XAxis dataKey="bucket" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Area
                          type="monotone"
                          dataKey="outbound"
                          name="Outbound"
                          stroke="#3b82f6"
                          fill="#3b82f6"
                          fillOpacity={0.15}
                          strokeWidth={2}
                        />
                        <Area
                          type="monotone"
                          dataKey="inbound"
                          name="Inbound"
                          stroke="#10b981"
                          fill="#10b981"
                          fillOpacity={0.15}
                          strokeWidth={2}
                        />
                        <Area
                          type="monotone"
                          dataKey="failed"
                          name="Failed"
                          stroke="#e11d48"
                          fill="transparent"
                          strokeWidth={2}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Top Active Telnyx Numbers</CardTitle>
                <CardDescription>
                  Highest message volume in selected range
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                {d.topNumbers.length === 0 ? (
                  <p className="text-muted-foreground">No number traffic.</p>
                ) : (
                  d.topNumbers.slice(0, 7).map((n: any) => (
                    <div
                      key={n.phoneDigits}
                      onClick={() => inspectNumber(n.phoneNumber)}
                      className="flex cursor-pointer items-center justify-between rounded-lg border border-border/70 px-3 py-2 hover:bg-accent/50"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="font-mono font-semibold">
                          <CopyablePhone
                            value={n.phoneNumber}
                            iconSize="xs"
                          />
                        </div>
                        <p className="text-[11px] font-medium text-muted-foreground">
                          {n.product}
                          {n.assignedOwnerLabel
                            ? ` · ${n.assignedOwnerLabel}`
                            : ""}
                        </p>
                        {n.purposeNote ? (
                          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                            {n.purposeNote}
                          </p>
                        ) : null}
                        {Array.isArray(n.tags) && n.tags.length > 0 ? (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {n.tags.slice(0, 3).map((tg: string) => (
                              <NumberTagBadge key={tg} tag={tg} size="xs" />
                            ))}
                          </div>
                        ) : null}
                      </div>
                      <div className="text-right font-mono">
                        <p className="font-semibold">
                          {n.outbound} out · {n.inbound} in
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {formatUsd(n.cost, 3)}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>

          {/* Failed SMS Diagnostics */}
          {d.failures?.length > 0 ? (
            <Card className="border-rose-500/25">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
                  <AlertCircle className="h-4 w-4" />
                  Failed SMS Diagnostics ({d.failures.length} recent)
                </CardTitle>
                <CardDescription>
                  Click any failed message to inspect its full Telnyx carrier
                  payload and error code.
                </CardDescription>
              </CardHeader>
              <div className="max-h-60 divide-y divide-border overflow-y-auto">
                {d.failures.map((f: TelnyxMessageRow) => (
                  <div
                    key={f.messageUuid}
                    onClick={() => inspectMessage(f.messageUuid)}
                    className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs hover:bg-accent/40"
                  >
                    <div>
                      <span className="inline-flex flex-wrap items-center gap-1.5 font-mono font-semibold">
                        <CopyablePhone value={f.from} iconSize="xs" />
                        <span className="text-muted-foreground">→</span>
                        <CopyablePhone value={f.to} iconSize="xs" />
                      </span>
                      <span className="ml-2 text-muted-foreground">
                        ({f.product})
                      </span>
                      {f.errorDetail || f.errorTitle ? (
                        <p className="mt-0.5 text-rose-600 dark:text-rose-400">
                          {f.errorCode ? `[${f.errorCode}] ` : ""}
                          {f.errorTitle || f.errorDetail}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2">
                      <DeliveryStatusBadge status={f.deliveryStatus} />
                      <span className="text-[11px] text-muted-foreground">
                        {formatDateTime(f.sentAt)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}

          {/* Unified Messages Table */}
          <Card className="overflow-hidden">
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>
                  All SMS Records ({formatNumber(d.pagination.total)})
                </CardTitle>
                <CardDescription>
                  Click any row to open the full Telnyx Message Inspector.
                </CardDescription>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </Button>
                <span>
                  Page {d.pagination.page} of {d.pagination.totalPages}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page >= d.pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </CardHeader>

            <div className="overflow-x-auto">
              <table className="min-w-[1140px] w-full text-left text-sm">
                <thead className="border-b border-border bg-muted/70 text-xs font-semibold uppercase tracking-wider text-foreground/80">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Time</th>
                    <th className="px-4 py-3 font-semibold">Dir</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold">From → To</th>
                    <th className="px-4 py-3 font-semibold">
                      Product & Campaign
                    </th>
                    <th className="px-4 py-3 font-semibold">Message Text</th>
                    <th className="px-4 py-3 font-semibold">
                      Carrier / Cost
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(d.messages as TelnyxMessageRow[]).map((m) => (
                    <tr
                      key={m.messageUuid}
                      onClick={() => inspectMessage(m.messageUuid)}
                      className="cursor-pointer hover:bg-primary/[0.04]"
                    >
                      <td className="whitespace-nowrap px-4 py-3.5 font-medium">
                        {formatDateTime(m.sentAt)}
                      </td>
                      <td className="px-4 py-3.5">
                        <DirectionBadge direction={m.direction} />
                      </td>
                      <td className="px-4 py-3.5">
                        <DeliveryStatusBadge status={m.deliveryStatus} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 font-mono text-[13px] font-medium">
                        <div>
                          <CopyablePhone value={m.from} iconSize="xs" />
                        </div>
                        <div className="mt-0.5 flex items-center gap-1 whitespace-nowrap text-muted-foreground">
                          <span>→</span>
                          <CopyablePhone value={m.to} iconSize="xs" />
                        </div>
                      </td>
                      <td className="max-w-[240px] px-4 py-3.5">
                        <div className="font-semibold">{m.product}</div>
                        {m.assignedOwnerLabel ? (
                          <div className="truncate text-xs font-medium text-foreground/80">
                            {m.assignedOwnerLabel}
                          </div>
                        ) : null}
                        {m.ownNumberNote ? (
                          <div
                            title={m.ownNumberNote}
                            className="truncate text-xs text-muted-foreground"
                          >
                            {m.ownNumberNote}
                          </div>
                        ) : null}
                        {m.ownNumberTags && m.ownNumberTags.length > 0 ? (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {m.ownNumberTags.slice(0, 3).map((tg) => (
                              <NumberTagBadge key={tg} tag={tg} size="xs" />
                            ))}
                          </div>
                        ) : null}
                        {m.campaignId ? (
                          <div className="mt-0.5 font-mono text-[11px] font-medium text-muted-foreground">
                            {m.campaignId}
                          </div>
                        ) : null}
                      </td>
                      <td className="max-w-xs px-4 py-3.5">
                        {m.text ? (
                          <p className="line-clamp-2 font-medium">{m.text}</p>
                        ) : (
                          <span className="italic text-xs font-medium text-muted-foreground">
                            [{m.textStatus.replace(/_/g, " ")}]
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs font-medium">
                        <div className="text-foreground">{m.carrier || "—"}</div>
                        <div className="text-muted-foreground">
                          {m.parts} seg · {formatUsd(m.cost, 4)}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      ) : null}

      <SendTestSmsDialog
        open={sendOpen}
        onClose={() => setSendOpen(false)}
        numbers={numbersQ.data?.rows ?? []}
        onSentInspect={(uuid) => inspectMessage(uuid)}
      />
    </div>
  );
}

export default function SmsAnalyticsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <SmsAnalyticsContent />
    </Suspense>
  );
}
