"use client";

import { useQuery } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  PhoneCall,
  PhoneForwarded,
  Tag,
} from "lucide-react";
import { useMemo, useState } from "react";
import { CopyablePhone } from "@/components/telnyx/copyable-phone";
import { useInspector } from "@/components/telnyx/inspector-context";
import { QuickMarkDialog } from "@/components/telnyx/quick-mark-dialog";
import {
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
  formatDurationSec,
  formatNumber,
  formatPhoneDisplay,
  formatRelativeAge,
  formatUsd,
} from "@/lib/utils";
import type { TelnyxCallRow, TelnyxNumberRow } from "@/types/telnyx";

const PRESETS = [
  { id: "24h", label: "24h" },
  { id: "7d", label: "7 Days" },
  { id: "30d", label: "30 Days" },
  { id: "90d", label: "90 Days" },
  { id: "custom", label: "Custom" },
];

export default function VoiceCallsPage() {
  const { inspectNumber } = useInspector();
  const [tab, setTab] = useState<"cdrs" | "forwarding">("cdrs");
  const [preset, setPreset] = useState("30d");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [direction, setDirection] = useState("all");
  const [product, setProduct] = useState("all");
  const [phone, setPhone] = useState("");
  const [recordType, setRecordType] = useState("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [markTargets, setMarkTargets] = useState<TelnyxNumberRow[] | null>(
    null
  );

  const numbersQ = useQuery<{ summary: any; rows: TelnyxNumberRow[] }>({
    queryKey: ["telnyx", "numbers"],
    queryFn: async () => (await fetch("/api/telnyx/numbers")).json(),
  });

  const callsQ = useQuery({
    queryKey: [
      "telnyx",
      "calls",
      preset,
      from,
      to,
      direction,
      product,
      phone,
      recordType,
      q,
      page,
    ],
    queryFn: async () => {
      const sp = new URLSearchParams({
        preset,
        direction,
        product,
        recordType,
        page: String(page),
        pageSize: "30",
      });
      if (preset === "custom" && from && to) {
        sp.set("from", from);
        sp.set("to", to);
      }
      if (phone.trim()) sp.set("phone", phone.trim());
      if (q.trim()) sp.set("q", q.trim());
      const res = await fetch(`/api/telnyx/calls?${sp.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to load calls");
      return json;
    },
    enabled: preset !== "custom" || Boolean(from && to),
  });

  const d = callsQ.data;
  const byProduct: Record<string, number> =
    numbersQ.data?.summary?.byProduct ?? {};
  const products = Object.keys(byProduct).sort();
  const productSwitchItems = Object.entries(byProduct)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name, count]) => ({ name, count }));

  const numberByDigits = useMemo(() => {
    const map = new Map<string, TelnyxNumberRow>();
    for (const r of numbersQ.data?.rows ?? []) {
      map.set(r.phoneDigits, r);
    }
    return map;
  }, [numbersQ.data?.rows]);

  const filteredForwardingDirectory = useMemo(() => {
    const list = d?.forwardingDirectory ?? [];
    const needle = q.trim().toLowerCase();
    return list.filter((f: any) => {
      if (product !== "all" && f.product !== product) return false;
      if (phone && f.phoneNumber !== phone) return false;
      if (!needle) return true;
      const hay = [
        f.phoneNumber,
        f.product,
        f.assignedOwnerLabel,
        f.purposeNote,
        f.voiceForwardsTo,
        ...(f.tags ?? []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(needle);
    });
  }, [d?.forwardingDirectory, product, phone, q]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Voice & Call Logs
          </h1>
          <p className="mt-1 text-sm font-medium text-muted-foreground">
            Inbound & outbound voice CDRs (`sip-trunking` & `call-control`),
            call durations, costs, and Call Forwarding configuration directory.
          </p>
        </div>

        {d?.calls?.length ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              downloadCsv(
                `telnyx-voice-calls-${new Date().toISOString().slice(0, 10)}.csv`,
                [
                  "Started At",
                  "Direction",
                  "Record Type",
                  "Caller (From)",
                  "Callee (To)",
                  "Product",
                  "Duration (sec)",
                  "Billed (sec)",
                  "Status",
                  "Cost (USD)",
                ],
                (d.calls as TelnyxCallRow[]).map((c) => [
                  c.startedAt,
                  c.direction,
                  c.recordType,
                  c.from,
                  c.to,
                  c.product,
                  c.durationSec,
                  c.billedSec,
                  c.status,
                  c.cost,
                ])
              )
            }
          >
            <Download className="h-3.5 w-3.5" />
            Export Calls CSV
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
              onClick={() => setTab("cdrs")}
              className={`rounded-md px-3 py-1 text-xs font-medium cursor-pointer ${
                tab === "cdrs"
                  ? "bg-foreground text-background"
                  : "text-muted-foreground"
              }`}
            >
              Call Detail Logs ({d?.totals?.totalCalls ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setTab("forwarding")}
              className={`rounded-md px-3 py-1 text-xs font-medium cursor-pointer ${
                tab === "forwarding"
                  ? "bg-foreground text-background"
                  : "text-muted-foreground"
              }`}
            >
              Call Forwarding Directory ({d?.totals?.forwardingEnabledCount ?? 0} active)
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

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <Label>Search Caller / Callee / Status</Label>
            <Input
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="+1 phone, status, record ID…"
            />
          </div>
          <div>
            <Label>Direction</Label>
            <Select
              value={direction}
              onChange={(e) => {
                setDirection(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All Directions</option>
              <option value="inbound">Inbound Calls</option>
              <option value="outbound">Outbound Calls</option>
            </Select>
          </div>
          <div>
            <Label>Telnyx Number</Label>
            <Select
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Numbers</option>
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
          <div>
            <Label>Voice Engine</Label>
            <Select
              value={recordType}
              onChange={(e) => {
                setRecordType(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All Voice Engines</option>
              <option value="sip-trunking">SIP Trunking / Forwarding</option>
              <option value="call-control">Call Control</option>
            </Select>
          </div>
        </div>
      </Card>

      {callsQ.isLoading ? (
        <Skeleton className="h-80 w-full" />
      ) : d ? (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
            <KpiStatCard
              label="Total Calls"
              value={formatNumber(d.totals.totalCalls)}
              sublabel={`${d.totals.answeredCalls} answered`}
              icon={PhoneCall}
            />
            <KpiStatCard
              label="Inbound Calls"
              value={formatNumber(d.totals.inboundCalls)}
              sublabel="Caller → Telnyx"
              tone="success"
            />
            <KpiStatCard
              label="Outbound Calls"
              value={formatNumber(d.totals.outboundCalls)}
              sublabel="Telnyx → Callee"
              tone="info"
            />
            <KpiStatCard
              label="Talk Duration"
              value={formatDurationSec(d.totals.durationSec)}
              sublabel={`Billed: ${formatDurationSec(d.totals.billedSec)}`}
              icon={Clock}
              tone="purple"
            />
            <KpiStatCard
              label="Voice Cost"
              value={formatUsd(d.totals.cost, 3)}
              sublabel="Telnyx CDR usage"
              tone="warning"
            />
            <KpiStatCard
              label="Call Forwarding Lines"
              value={formatNumber(d.totals.forwardingEnabledCount)}
              sublabel="Active forwarding rules"
              icon={PhoneForwarded}
              tone="success"
            />
          </div>

          {tab === "cdrs" ? (
            <Card className="overflow-hidden">
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle>
                    Voice Call Detail Records ({formatNumber(d.pagination.total)})
                  </CardTitle>
                  <CardDescription>
                    Click your Telnyx number on any row to inspect or edit its
                    voice forwarding rules.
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

              {d.calls.length === 0 ? (
                <p className="p-10 text-center text-xs text-muted-foreground">
                  No voice calls found in this date range.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-[1040px] w-full text-left text-sm">
                    <thead className="border-b border-border bg-muted/70 text-xs font-semibold uppercase tracking-wider text-foreground/80">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Started At</th>
                        <th className="px-4 py-2.5 font-medium">Direction</th>
                        <th className="px-4 py-2.5 font-medium">
                          Caller (From)
                        </th>
                        <th className="px-4 py-2.5 font-medium">Callee (To)</th>
                        <th className="px-4 py-2.5 font-medium">Product</th>
                        <th className="px-4 py-2.5 font-medium">Duration</th>
                        <th className="px-4 py-2.5 font-medium">Status</th>
                        <th className="px-4 py-2.5 text-right font-medium">
                          Cost
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {(d.calls as TelnyxCallRow[]).map((c) => (
                        <tr
                          key={c.callRecordId}
                          onClick={() =>
                            c.ownPhoneNumber && inspectNumber(c.ownPhoneNumber)
                          }
                          className="cursor-pointer hover:bg-accent/45"
                        >
                          <td className="whitespace-nowrap px-4 py-3">
                            {formatDateTime(c.startedAt)}
                          </td>
                          <td className="px-4 py-3">
                            <DirectionBadge direction={c.direction} />
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono">
                            <CopyablePhone value={c.from} />
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono">
                            <CopyablePhone value={c.to} />
                          </td>
                          <td className="max-w-[240px] px-4 py-3">
                            <div className="font-semibold">{c.product}</div>
                            {c.assignedOwnerLabel ? (
                              <div className="truncate text-xs font-medium text-foreground/80">
                                {c.assignedOwnerLabel}
                              </div>
                            ) : null}
                            {c.ownNumberNote ? (
                              <div
                                title={c.ownNumberNote}
                                className="truncate text-xs text-muted-foreground"
                              >
                                {c.ownNumberNote}
                              </div>
                            ) : null}
                            {c.ownNumberTags && c.ownNumberTags.length > 0 ? (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {c.ownNumberTags.slice(0, 3).map((tg) => (
                                  <NumberTagBadge key={tg} tag={tg} size="xs" />
                                ))}
                              </div>
                            ) : null}
                          </td>
                          <td className="px-4 py-3 font-mono">
                            {formatDurationSec(c.durationSec)}
                          </td>
                          <td className="px-4 py-3">
                            <Badge variant="outline">{c.status}</Badge>
                          </td>
                          <td className="px-4 py-3 text-right font-mono">
                            {formatUsd(c.cost, 4)}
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
                <CardTitle>Voice & Call Forwarding Directory</CardTitle>
                <CardDescription>
                  Click any phone number to enable, disable, or change its
                  `forwards_to` target on Telnyx.
                </CardDescription>
              </CardHeader>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border bg-muted/70 text-xs font-semibold uppercase tracking-wider text-foreground/80">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Telnyx Number</th>
                      <th className="px-4 py-2.5 font-medium">
                        Product & Owner
                      </th>
                      <th className="px-4 py-2.5 font-medium">
                        Forwarding Status
                      </th>
                      <th className="px-4 py-2.5 font-medium">Forwards To</th>
                      <th className="px-4 py-2.5 font-medium">
                        30d Calls / Last Call
                      </th>
                      <th className="px-4 py-2.5 text-right font-medium">
                        Edit
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredForwardingDirectory.map((f: any) => {
                      const numRow = numberByDigits.get(f.phoneDigits);
                      return (
                        <tr
                          key={f.phoneDigits}
                          onClick={() => inspectNumber(f.phoneNumber)}
                          className="cursor-pointer hover:bg-accent/45"
                        >
                          <td className="whitespace-nowrap px-4 py-3 font-mono font-semibold">
                            <CopyablePhone value={f.phoneNumber} />
                          </td>
                          <td className="max-w-[280px] px-4 py-3">
                            <div className="font-semibold">{f.product}</div>
                            {f.assignedOwnerLabel ? (
                              <div className="text-xs font-medium text-foreground/80">
                                {f.assignedOwnerLabel}
                              </div>
                            ) : null}
                            {f.purposeNote ? (
                              <div
                                title={f.purposeNote}
                                className="truncate text-xs text-muted-foreground"
                              >
                                {f.purposeNote}
                              </div>
                            ) : null}
                            {Array.isArray(f.tags) && f.tags.length > 0 ? (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {f.tags.map((tg: string) => (
                                  <NumberTagBadge key={tg} tag={tg} size="xs" />
                                ))}
                              </div>
                            ) : null}
                          </td>
                          <td className="px-4 py-3">
                            {f.voiceForwardingEnabled && f.voiceForwardsTo ? (
                              <Badge variant="success">
                                Enabled ({f.voiceForwardingType || "always"})
                              </Badge>
                            ) : (
                              <Badge variant="secondary">Disabled</Badge>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono">
                            {f.voiceForwardsTo ? (
                              <CopyablePhone value={f.voiceForwardsTo} />
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {f.callCount30d} calls ·{" "}
                            {formatRelativeAge(f.lastVoiceAt)}
                          </td>
                          <td
                            className="px-4 py-3 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1.5">
                              {numRow ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setMarkTargets([numRow])}
                                >
                                  <Tag className="h-3.5 w-3.5" />
                                  Mark
                                </Button>
                              ) : null}
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => inspectNumber(f.phoneNumber)}
                              >
                                Configure
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      ) : null}

      <QuickMarkDialog
        targets={markTargets}
        onClose={() => setMarkTargets(null)}
        knownProducts={numbersQ.data?.summary?.knownProducts ?? []}
        existingWorkspaceTags={Object.keys(
          numbersQ.data?.summary?.byTag ?? {}
        )}
      />
    </div>
  );
}
