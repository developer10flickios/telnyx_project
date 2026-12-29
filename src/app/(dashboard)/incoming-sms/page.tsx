"use client";

import { useQuery } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  MessageSquareMore,
  Radio,
  Users,
} from "lucide-react";
import { useState } from "react";
import { CopyablePhone } from "@/components/telnyx/copyable-phone";
import { useInspector } from "@/components/telnyx/inspector-context";
import {
  DeliveryStatusBadge,
  KpiStatCard,
} from "@/components/telnyx/status-pills";
import {
  NumberTagBadge,
  ProductSwitchBar,
} from "@/components/telnyx/tag-pills";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import {
  Badge,
  Card,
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
} from "@/lib/utils";
import type { TelnyxMessageRow, TelnyxNumberRow } from "@/types/telnyx";

const PRESETS = [
  { id: "24h", label: "24h" },
  { id: "7d", label: "7 Days" },
  { id: "30d", label: "30 Days" },
  { id: "90d", label: "90 Days" },
  { id: "custom", label: "Custom" },
];

export default function IncomingSmsPage() {
  const { inspectMessage, inspectNumber } = useInspector();
  const [tab, setTab] = useState<"messages" | "webhooks">("messages");
  const [preset, setPreset] = useState("30d");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [phone, setPhone] = useState("");
  const [sender, setSender] = useState("");
  const [product, setProduct] = useState("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);

  const numbersQ = useQuery<{ summary: any; rows: TelnyxNumberRow[] }>({
    queryKey: ["telnyx", "numbers"],
    queryFn: async () => (await fetch("/api/telnyx/numbers")).json(),
  });

  const incomingQ = useQuery({
    queryKey: [
      "telnyx",
      "incoming",
      preset,
      from,
      to,
      phone,
      sender,
      product,
      q,
      page,
    ],
    queryFn: async () => {
      const sp = new URLSearchParams({
        preset,
        product,
        page: String(page),
        pageSize: "30",
      });
      if (preset === "custom" && from && to) {
        sp.set("from", from);
        sp.set("to", to);
      }
      if (phone.trim()) sp.set("phone", phone.trim());
      if (sender.trim()) sp.set("sender", sender.trim());
      if (q.trim()) sp.set("q", q.trim());
      const res = await fetch(`/api/telnyx/incoming?${sp.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to load inbound SMS");
      return json;
    },
    enabled: preset !== "custom" || Boolean(from && to),
  });

  const d = incomingQ.data;
  const byProduct: Record<string, number> =
    numbersQ.data?.summary?.byProduct ?? {};
  const products = Object.keys(byProduct).sort();
  const productSwitchItems = Object.entries(byProduct)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name, count]) => ({ name, count }));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Incoming SMS Logs
          </h1>
          <p className="mt-1 text-sm font-medium text-muted-foreground">
            Customer text replies received across all Telnyx numbers, hydrated
            message text bodies, and real-time webhook deliveries.
          </p>
        </div>

        {d?.messages?.length ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              downloadCsv(
                `telnyx-incoming-sms-${new Date().toISOString().slice(0, 10)}.csv`,
                [
                  "Received At",
                  "Message UUID",
                  "Customer Sender (From)",
                  "Our Telnyx Number (To)",
                  "Product",
                  "Campaign ID",
                  "Carrier",
                  "Message Text",
                ],
                (d.messages as TelnyxMessageRow[]).map((m) => [
                  m.sentAt,
                  m.messageUuid,
                  m.from,
                  m.to,
                  m.product,
                  m.campaignId,
                  m.carrier,
                  m.text,
                ])
              )
            }
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </Button>
        ) : null}
      </div>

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

      {/* Filters */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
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
            <button
              type="button"
              onClick={() => setTab("messages")}
              className={`rounded-md px-3 py-1 text-xs font-medium cursor-pointer ${
                tab === "messages"
                  ? "bg-foreground text-background"
                  : "text-muted-foreground"
              }`}
            >
              Inbound Replies ({d?.inboundKpis?.totalInbound ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setTab("webhooks")}
              className={`rounded-md px-3 py-1 text-xs font-medium cursor-pointer ${
                tab === "webhooks"
                  ? "bg-foreground text-background"
                  : "text-muted-foreground"
              }`}
            >
              Portal Webhook Events ({d?.inboundKpis?.webhookEventsCount ?? 0})
            </button>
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

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Label>Search Reply Text / UUID</Label>
            <Input
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="STOP, YES, keyword, UUID…"
            />
          </div>
          <div>
            <Label>Customer Sender (From)</Label>
            <Input
              value={sender}
              onChange={(e) => {
                setSender(e.target.value);
                setPage(1);
              }}
              placeholder="+1 (555) 123-4567"
            />
          </div>
          <div>
            <Label>Receiving Telnyx Number (To)</Label>
            <Select
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Telnyx Numbers</option>
              {(numbersQ.data?.rows ?? []).map((n) => (
                <option key={n.phoneNumber} value={n.phoneNumber}>
                  {formatPhoneDisplay(n.phoneNumber)} ({n.product})
                </option>
              ))}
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
        </div>
      </Card>

      {incomingQ.isLoading ? (
        <Skeleton className="h-96 w-full" />
      ) : d ? (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <KpiStatCard
              label="Total Inbound SMS"
              value={formatNumber(d.inboundKpis.totalInbound)}
              sublabel="Customer text replies"
              icon={MessageSquareMore}
              tone="success"
            />
            <KpiStatCard
              label="Unique Senders"
              value={formatNumber(d.inboundKpis.uniqueSenders)}
              sublabel="Distinct customer phones"
              icon={Users}
              tone="info"
            />
            <KpiStatCard
              label="Receiving Numbers"
              value={formatNumber(d.inboundKpis.activeReceivingNumbers)}
              sublabel="Telnyx numbers with replies"
              tone="purple"
            />
            <KpiStatCard
              label="Text Bodies Hydrated"
              value={formatNumber(d.inboundKpis.withTextAvailable)}
              sublabel="Archived in MongoDB"
              icon={Radio}
              tone="default"
            />
          </div>

          {tab === "messages" ? (
            <Card className="overflow-hidden">
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle>
                    Incoming SMS Replies ({formatNumber(d.pagination.total)})
                  </CardTitle>
                  <CardDescription>
                    Click any row to inspect raw Telnyx payload, or click your
                    Telnyx number to view full conversation thread.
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

              {d.messages.length === 0 ? (
                <p className="p-10 text-center text-xs text-muted-foreground">
                  No incoming SMS messages found in this range.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-[1080px] w-full text-left text-sm">
                    <thead className="border-b border-border bg-muted/70 text-xs font-semibold uppercase tracking-wider text-foreground/80">
                      <tr>
                        <th className="px-4 py-3 font-semibold">
                          Received Time
                        </th>
                        <th className="px-4 py-3 font-semibold">
                          Customer Sender (From)
                        </th>
                        <th className="px-4 py-3 font-semibold">
                          Telnyx Number (To)
                        </th>
                        <th className="px-4 py-3 font-semibold">
                          Product & Campaign
                        </th>
                        <th className="px-4 py-3 font-semibold">
                          Reply Message Text
                        </th>
                        <th className="px-4 py-3 font-semibold">Status</th>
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
                          <td className="whitespace-nowrap px-4 py-3.5 font-mono font-semibold">
                            <CopyablePhone value={m.from} />
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5">
                            <CopyablePhone
                              value={m.to}
                              onClickNumber={
                                m.to ? () => inspectNumber(m.to!) : undefined
                              }
                              textClassName="font-semibold text-primary"
                            />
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
                          <td className="max-w-sm px-4 py-3.5">
                            {m.text ? (
                              <p className="line-clamp-2 font-medium">
                                {m.text}
                              </p>
                            ) : (
                              <span className="italic text-xs font-medium text-muted-foreground">
                                [{m.textStatus.replace(/_/g, " ")}]
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3.5">
                            <DeliveryStatusBadge status={m.deliveryStatus} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          ) : (
            <Card className="overflow-hidden">
              <CardHeader>
                <CardTitle>Real-Time Portal Webhook Events</CardTitle>
                <CardDescription>
                  Events delivered directly to `/api/webhooks/telnyx` (configure
                  as primary or failover webhook in Messaging Profiles).
                </CardDescription>
              </CardHeader>
              {d.webhookEvents.length === 0 ? (
                <p className="p-10 text-center text-xs text-muted-foreground">
                  No direct webhook deliveries logged yet. All inbound SMS are
                  still synced automatically from Telnyx MDRs.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-border bg-muted/70 text-xs font-semibold uppercase tracking-wider text-foreground/80">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Occurred At</th>
                        <th className="px-4 py-2.5 font-medium">Event Type</th>
                        <th className="px-4 py-2.5 font-medium">
                          Message UUID
                        </th>
                        <th className="px-4 py-2.5 font-medium">From → To</th>
                        <th className="px-4 py-2.5 font-medium">Outcome</th>
                        <th className="px-4 py-2.5 font-medium">Retries</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {d.webhookEvents.map((w: any) => (
                        <tr
                          key={w.eventId}
                          onClick={() =>
                            w.messageUuid && inspectMessage(w.messageUuid)
                          }
                          className="cursor-pointer hover:bg-accent/45"
                        >
                          <td className="px-4 py-3">
                            {formatDateTime(w.occurredAt)}
                          </td>
                          <td className="px-4 py-3 font-mono">{w.eventType}</td>
                          <td className="px-4 py-3 font-mono text-primary">
                            {w.messageUuid || "—"}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono">
                            <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                              <CopyablePhone value={w.from} iconSize="xs" />
                              <span className="text-muted-foreground">→</span>
                              <CopyablePhone value={w.to} iconSize="xs" />
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <Badge variant="success">{w.outcome}</Badge>
                          </td>
                          <td className="px-4 py-3 font-mono">
                            {w.duplicateCount}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}
        </>
      ) : null}
    </div>
  );
}
