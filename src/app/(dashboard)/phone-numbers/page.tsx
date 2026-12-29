"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Download,
  PhoneForwarded,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import { BuyNumberDialog } from "@/components/telnyx/buy-number-dialog";
import { useInspector } from "@/components/telnyx/inspector-context";
import { ReleaseNumberDialog } from "@/components/telnyx/release-number-dialog";
import {
  ProtectedBadge,
  UsageStatusBadge,
} from "@/components/telnyx/status-pills";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { Badge, Card, Skeleton } from "@/components/ui/surface";
import {
  downloadCsv,
  formatDateTime,
  formatPhoneDisplay,
  formatRelativeAge,
  formatUsd,
  matchesPhoneSearch,
} from "@/lib/utils";
import type {
  ReleasedNumberRow,
  TelnyxCampaignRow,
  TelnyxNumberRow,
  TelnyxProfileRow,
} from "@/types/telnyx";

type TabView = "all" | "used" | "available" | "idle_30d" | "released";

function PhoneNumbersContent() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { inspectNumber } = useInspector();

  const [view, setView] = useState<TabView>(() => {
    const u = searchParams.get("usage");
    return u === "used" || u === "available" || u === "idle_30d" ? u : "all";
  });
  const [search, setSearch] = useState(() => searchParams.get("q") ?? "");
  const [productFilter, setProductFilter] = useState(
    () => searchParams.get("product") ?? "all"
  );
  const [campaignFilter, setCampaignFilter] = useState(
    () => searchParams.get("campaign") ?? "all"
  );
  const [profileFilter, setProfileFilter] = useState("all");
  const [lockFilter, setLockFilter] = useState("all");
  const [forwardingFilter, setForwardingFilter] = useState("all");
  const [activityFilter, setActivityFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [sortBy, setSortBy] = useState("last_used_desc");

  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [buyOpen, setBuyOpen] = useState(false);
  const [releaseTargets, setReleaseTargets] = useState<
    TelnyxNumberRow[] | null
  >(null);
  const [hydratingProg, setHydratingProg] = useState<{
    done: number;
    total: number;
  } | null>(null);

  const numbersQ = useQuery<{
    summary: any;
    rows: TelnyxNumberRow[];
    releasedRows: ReleasedNumberRow[];
  }>({
    queryKey: ["telnyx", "numbers"],
    queryFn: async () => {
      const res = await fetch("/api/telnyx/numbers");
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to load numbers");
      return json;
    },
  });

  const profilesQ = useQuery<{ profiles: TelnyxProfileRow[] }>({
    queryKey: ["telnyx", "profiles"],
    queryFn: async () => {
      const res = await fetch("/api/telnyx/profiles");
      return res.json();
    },
  });

  const campaignsQ = useQuery<{ campaigns: TelnyxCampaignRow[] }>({
    queryKey: ["telnyx", "campaigns"],
    queryFn: async () => {
      const res = await fetch("/api/telnyx/campaigns");
      return res.json();
    },
  });

  const allRows = useMemo(
    () => numbersQ.data?.rows ?? [],
    [numbersQ.data?.rows]
  );
  const releasedRows = numbersQ.data?.releasedRows ?? [];
  const summary = numbersQ.data?.summary;

  const hydrateAllLive = useCallback(async () => {
    const targets = allRows.map((r) => r.phoneNumber);
    if (targets.length === 0) return;
    setHydratingProg({ done: 0, total: targets.length });

    let done = 0;
    for (let i = 0; i < targets.length; i += 15) {
      const batch = targets.slice(i, i + 15);
      try {
        await fetch("/api/telnyx/numbers/hydrate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phoneNumbers: batch, perNumberLimit: 5 }),
        });
      } catch {
        // continue
      }
      done = Math.min(targets.length, done + batch.length);
      setHydratingProg({ done, total: targets.length });
    }

    setHydratingProg(null);
    await queryClient.invalidateQueries({ queryKey: ["telnyx"] });
    toast.success("Hydrated live per-number SMS & Voice timestamps!");
  }, [allRows, queryClient]);

  const productOptions = useMemo(() => {
    const set = new Set(allRows.map((r) => r.product));
    return [...set].sort();
  }, [allRows]);

  const campaignOptions = useMemo(() => {
    const set = new Set(
      allRows.map((r) => r.campaignId).filter((c): c is string => Boolean(c))
    );
    return [...set].sort();
  }, [allRows]);

  const filteredRows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const list = allRows.filter((r) => {
      if (view === "used" && r.usageStatus !== "used") return false;
      if (view === "available" && r.usageStatus !== "available") return false;
      if (view === "idle_30d" && r.usageStatus !== "idle_30d") return false;

      if (productFilter !== "all" && r.product !== productFilter) return false;
      if (campaignFilter === "none" && r.campaignId) return false;
      if (
        campaignFilter !== "all" &&
        campaignFilter !== "none" &&
        r.campaignId !== campaignFilter
      ) {
        return false;
      }
      if (profileFilter === "none" && r.messagingProfileId) return false;
      if (
        profileFilter !== "all" &&
        profileFilter !== "none" &&
        r.messagingProfileId !== profileFilter
      ) {
        return false;
      }
      if (lockFilter === "protected" && !r.doNotRelease) return false;
      if (lockFilter === "unlocked" && r.doNotRelease) return false;

      if (
        forwardingFilter === "enabled" &&
        !(r.voiceForwardingEnabled && r.voiceForwardsTo)
      ) {
        return false;
      }
      if (
        forwardingFilter === "disabled" &&
        r.voiceForwardingEnabled &&
        r.voiceForwardsTo
      ) {
        return false;
      }

      if (
        activityFilter !== "all" &&
        r.activityBucket !== activityFilter
      ) {
        return false;
      }
      if (typeFilter !== "all" && r.phoneNumberType !== typeFilter) {
        return false;
      }

      if (!needle) return true;
      if (matchesPhoneSearch(r.phoneNumber, needle)) return true;
      if (r.voiceForwardsTo && matchesPhoneSearch(r.voiceForwardsTo, needle)) {
        return true;
      }

      const hay = [
        r.phoneNumber,
        r.product,
        r.assignedOwnerLabel,
        r.purposeNote,
        r.campaignId,
        r.campaignName,
        r.profileName,
        r.messagingProfileId,
        r.webhookUrl,
        r.customerReference,
        ...(r.telnyxTags ?? []),
        ...(r.customTags ?? []),
        r.lastInbound?.text,
        r.lastOutbound?.text,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return hay.includes(needle);
    });

    const ts = (iso: string | null | undefined) =>
      iso ? new Date(iso).getTime() || 0 : 0;

    list.sort((a, b) => {
      if (sortBy === "last_used_desc") {
        return ts(b.lastUsedAt) - ts(a.lastUsedAt);
      }
      if (sortBy === "last_used_asc") {
        return (ts(a.lastUsedAt) || -1) - (ts(b.lastUsedAt) || -1);
      }
      if (sortBy === "sent_desc") {
        return b.outboundCountTotal - a.outboundCountTotal;
      }
      if (sortBy === "last_outbound_desc") {
        return ts(b.lastOutbound?.at) - ts(a.lastOutbound?.at);
      }
      if (sortBy === "last_inbound_desc") {
        return ts(b.lastInbound?.at) - ts(a.lastInbound?.at);
      }
      if (sortBy === "last_call_desc") {
        return ts(b.lastVoice?.at) - ts(a.lastVoice?.at);
      }
      if (sortBy === "cost_desc") {
        return (
          (b.monthlyCost ?? 1) +
          b.cost30d -
          ((a.monthlyCost ?? 1) + a.cost30d)
        );
      }
      if (sortBy === "product") {
        return (
          a.product.localeCompare(b.product) ||
          a.phoneNumber.localeCompare(b.phoneNumber)
        );
      }
      return a.phoneNumber.localeCompare(b.phoneNumber);
    });

    return list;
  }, [
    allRows,
    view,
    search,
    productFilter,
    campaignFilter,
    profileFilter,
    lockFilter,
    forwardingFilter,
    activityFilter,
    typeFilter,
    sortBy,
  ]);

  const unlockedVisible = useMemo(
    () => filteredRows.filter((r) => !r.doNotRelease),
    [filteredRows]
  );

  const selectedRows = useMemo(
    () => allRows.filter((r) => selected.has(r.phoneNumber) && !r.doNotRelease),
    [allRows, selected]
  );

  const handleExport = () => {
    downloadCsv(
      `telnyx-phone-numbers-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        "Phone Number",
        "Usage Status",
        "Protected",
        "Product",
        "Owner / Team",
        "Purpose Note",
        "10DLC Campaign ID",
        "Messaging Profile",
        "Webhook URL",
        "Voice Forwarding To",
        "CNAM Caller ID",
        "Monthly Fixed MRC (USD)",
        "Sent SMS (Total)",
        "Received SMS (Total)",
        "Calls (Total)",
        "30d Cost (USD)",
        "Last Used At",
        "Last Used Channel",
        "Last Inbound At",
        "Last Inbound Text",
        "Last Outbound At",
        "Last Outbound Text",
      ],
      filteredRows.map((r) => [
        r.phoneNumber,
        r.usageStatus,
        r.doNotRelease ? "YES" : "NO",
        r.product,
        r.assignedOwnerLabel,
        r.purposeNote,
        r.campaignId,
        r.profileName,
        r.webhookUrl,
        r.voiceForwardsTo,
        r.cnamListingEnabled ? r.cnamListingDetails || "ENABLED" : "OFF",
        (r.monthlyCost ?? 1).toFixed(2),
        r.outboundCountTotal,
        r.inboundCountTotal,
        r.callCountTotal,
        r.cost30d,
        r.lastUsedAt,
        r.lastUsedChannel,
        r.lastInbound?.at,
        r.lastInbound?.text,
        r.lastOutbound?.at,
        r.lastOutbound?.text,
      ])
    );
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Active Phone Numbers
          </h1>
          <p className="mt-1 text-sm font-medium text-muted-foreground">
            Track Used vs Available vs Idle numbers, Campaign IDs, message
            counts, last used timestamps, voice forwarding, and safe release.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={Boolean(hydratingProg) || allRows.length === 0}
            onClick={() => void hydrateAllLive()}
          >
            <Sparkles className="h-3.5 w-3.5" />
            {hydratingProg
              ? `Hydrating (${hydratingProg.done}/${hydratingProg.total})…`
              : "Hydrate Per-Number History"}
          </Button>
          <Button size="sm" variant="outline" onClick={handleExport}>
            <Download className="h-3.5 w-3.5" />
            Export CSV ({filteredRows.length})
          </Button>
          <Button size="sm" onClick={() => setBuyOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            Buy Number
          </Button>
        </div>
      </div>

      {/* View Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-card p-1.5">
        {(
          [
            { id: "all", label: `All Live (${summary?.total ?? 0})` },
            { id: "used", label: `Used (${summary?.used ?? 0})` },
            {
              id: "available",
              label: `Available Pool (${summary?.available ?? 0})`,
            },
            {
              id: "idle_30d",
              label: `Idle 30d+ (${summary?.idle_30d ?? 0})`,
            },
            {
              id: "released",
              label: `Released History (${summary?.releasedCount ?? 0})`,
            },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setView(t.id)}
            className={`rounded-lg px-3.5 py-2 text-[13.5px] font-semibold transition cursor-pointer ${
              view === t.id
                ? "bg-primary text-primary-foreground shadow-xs"
                : "text-muted-foreground hover:bg-accent hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Multi-Filter Toolbar */}
      {view !== "released" ? (
        <Card className="p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
            <div className="sm:col-span-2">
              <Label>Search Everything</Label>
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Number, Campaign ID, Owner, Note, Tag, Webhook, SMS text…"
              />
            </div>

            <div>
              <Label>Product</Label>
              <Select
                value={productFilter}
                onChange={(e) => setProductFilter(e.target.value)}
              >
                <option value="all">All Products</option>
                {productOptions.map((p) => (
                  <option key={p} value={p}>
                    {p} ({summary?.byProduct?.[p] ?? 0})
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <Label>10DLC Campaign ID</Label>
              <Select
                value={campaignFilter}
                onChange={(e) => setCampaignFilter(e.target.value)}
              >
                <option value="all">All Campaigns</option>
                <option value="none">No 10DLC Campaign</option>
                {campaignOptions.map((cid) => (
                  <option key={cid} value={cid}>
                    {cid} ({summary?.byCampaign?.[cid] ?? 0})
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <Label>Messaging Profile</Label>
              <Select
                value={profileFilter}
                onChange={(e) => setProfileFilter(e.target.value)}
              >
                <option value="all">All Profiles</option>
                <option value="none">No Profile Attached</option>
                {(profilesQ.data?.profiles ?? []).map((p) => (
                  <option key={p.profileId} value={p.profileId}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <Label>Activity Recency</Label>
              <Select
                value={activityFilter}
                onChange={(e) => setActivityFilter(e.target.value)}
              >
                <option value="all">All Activity</option>
                <option value="used_24h">Active &lt; 24 hours</option>
                <option value="used_7d">Active 1–7 days</option>
                <option value="used_30d">Active 8–30 days</option>
                <option value="idle_30d_plus">Idle 30+ days</option>
                <option value="never">No Known Traffic</option>
              </Select>
            </div>

            <div>
              <Label>Release Lock</Label>
              <Select
                value={lockFilter}
                onChange={(e) => setLockFilter(e.target.value)}
              >
                <option value="all">All Numbers</option>
                <option value="protected">Protected (Locked)</option>
                <option value="unlocked">Unlocked (Releasable)</option>
              </Select>
            </div>

            <div>
              <Label>Voice Call Forwarding</Label>
              <Select
                value={forwardingFilter}
                onChange={(e) => setForwardingFilter(e.target.value)}
              >
                <option value="all">All Voice Settings</option>
                <option value="enabled">Forwarding Active</option>
                <option value="disabled">Forwarding Disabled</option>
              </Select>
            </div>

            <div>
              <Label>Number Type</Label>
              <Select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
              >
                <option value="all">All Types</option>
                <option value="local">Local</option>
                <option value="toll_free">Toll-Free</option>
              </Select>
            </div>

            <div>
              <Label>Sort By</Label>
              <Select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
              >
                <option value="last_used_desc">Last Used (Newest)</option>
                <option value="last_used_asc">Last Used (Oldest / Idle)</option>
                <option value="sent_desc">Messages Sent (High → Low)</option>
                <option value="last_outbound_desc">Last Outbound SMS</option>
                <option value="last_inbound_desc">Last Inbound SMS</option>
                <option value="last_call_desc">Last Voice Call</option>
                <option value="cost_desc">
                  Monthly Cost (MRC + 30d Usage)
                </option>
                <option value="product">Product (A–Z)</option>
                <option value="number">Phone Number</option>
              </Select>
            </div>
          </div>
        </Card>
      ) : null}

      {/* Bulk Release Banner */}
      {view !== "released" && selectedRows.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs">
          <span className="font-medium">
            {selectedRows.length} unlocked number
            {selectedRows.length === 1 ? "" : "s"} selected
          </span>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setSelected(new Set())}
            >
              Clear
            </Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={() => setReleaseTargets(selectedRows)}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Release Selected ({selectedRows.length})
            </Button>
          </div>
        </div>
      ) : null}

      {/* Main Inventory Table */}
      {numbersQ.isLoading ? (
        <Skeleton className="h-96 w-full" />
      ) : view === "released" ? (
        <Card className="overflow-hidden">
          {releasedRows.length === 0 ? (
            <p className="p-10 text-center text-xs text-muted-foreground">
              No released phone numbers recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-muted/70 text-xs font-semibold uppercase tracking-wider text-foreground/80">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Phone Number</th>
                    <th className="px-4 py-2.5 font-medium">Released At</th>
                    <th className="px-4 py-2.5 font-medium">Released By</th>
                    <th className="px-4 py-2.5 font-medium">Reason</th>
                    <th className="px-4 py-2.5 font-medium">
                      Previous Product & Campaign
                    </th>
                    <th className="px-4 py-2.5 font-medium">
                      Last Used Before Release
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {releasedRows.map((r) => (
                    <tr key={r.phoneDigits}>
                      <td className="px-4 py-3 font-mono font-semibold">
                        {formatPhoneDisplay(r.phoneNumber)}
                      </td>
                      <td className="px-4 py-3">
                        {formatDateTime(r.releasedAt)}
                      </td>
                      <td className="px-4 py-3">{r.releasedByEmail || "—"}</td>
                      <td className="px-4 py-3">{r.releaseReason || "—"}</td>
                      <td className="px-4 py-3">
                        <span className="font-medium">
                          {r.snapshot?.product || "—"}
                        </span>
                        {r.snapshot?.campaignId ? (
                          <span className="ml-2 font-mono text-[11px] text-muted-foreground">
                            ({r.snapshot.campaignId})
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {formatDateTime(r.snapshot?.lastUsedAt)}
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
          {filteredRows.length === 0 ? (
            <p className="p-10 text-center text-xs text-muted-foreground">
              No phone numbers match the active filters.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-[1300px] w-full text-left text-sm">
                <thead className="border-b border-border bg-muted/70 text-xs font-semibold uppercase tracking-wider text-foreground/80">
                  <tr>
                    <th className="px-3 py-2.5 w-8">
                      <input
                        type="checkbox"
                        checked={
                          unlockedVisible.length > 0 &&
                          unlockedVisible.every((r) =>
                            selected.has(r.phoneNumber)
                          )
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelected(
                              new Set(unlockedVisible.map((r) => r.phoneNumber))
                            );
                          } else {
                            setSelected(new Set());
                          }
                        }}
                      />
                    </th>
                    <th className="px-3 py-2.5 font-medium">Phone Number</th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                    <th className="px-3 py-2.5 font-medium">
                      Product & Assignment
                    </th>
                    <th className="px-3 py-2.5 font-medium">
                      10DLC Campaign & Profile
                    </th>
                    <th className="px-3 py-2.5 font-medium">
                      Sent / Recv / Calls
                    </th>
                    <th className="px-3 py-2.5 font-medium">Last Used</th>
                    <th className="px-3 py-2.5 font-medium">
                      Last Inbound / Outbound Preview
                    </th>
                    <th className="px-3 py-2.5 text-right font-medium">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredRows.map((r) => (
                    <tr
                      key={r.phoneNumber}
                      onClick={() => inspectNumber(r.phoneNumber)}
                      className="cursor-pointer transition-colors hover:bg-accent/45"
                    >
                      <td
                        className="px-3 py-3"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          disabled={r.doNotRelease}
                          checked={selected.has(r.phoneNumber)}
                          onChange={() => {
                            setSelected((prev) => {
                              const next = new Set(prev);
                              if (next.has(r.phoneNumber))
                                next.delete(r.phoneNumber);
                              else next.add(r.phoneNumber);
                              return next;
                            });
                          }}
                        />
                      </td>

                      <td className="px-3.5 py-3.5">
                        <div className="font-mono text-[14.5px] font-semibold text-foreground">
                          {formatPhoneDisplay(r.phoneNumber)}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-medium text-muted-foreground">
                            {r.phoneNumberType || "local"} ·{" "}
                            {formatUsd(r.monthlyCost ?? 1)}/mo
                          </span>
                          {r.cnamListingEnabled ||
                          (r.costBreakdown?.cnamMrc ?? 0) > 0 ? (
                            <Badge variant="warning" className="px-1.5 py-0 text-[10.5px]">
                              CNAM $0.40
                            </Badge>
                          ) : null}
                          {r.doNotRelease ? <ProtectedBadge /> : null}
                        </div>
                      </td>

                      <td className="px-3.5 py-3.5">
                        <UsageStatusBadge
                          status={r.usageStatus}
                          override={r.usageStatusOverride}
                        />
                      </td>

                      <td className="max-w-[230px] px-3.5 py-3.5">
                        <div className="font-semibold text-foreground">
                          {r.product}
                        </div>
                        {r.assignedOwnerLabel ? (
                          <div className="truncate text-xs font-medium text-foreground/85">
                            {r.assignedOwnerLabel}
                          </div>
                        ) : null}
                        {r.purposeNote ? (
                          <div className="truncate text-xs text-muted-foreground">
                            {r.purposeNote}
                          </div>
                        ) : null}
                        {r.voiceForwardingEnabled && r.voiceForwardsTo ? (
                          <div className="mt-1 inline-flex items-center gap-1 font-mono text-xs font-semibold text-violet-700 dark:text-violet-300">
                            <PhoneForwarded className="h-3.5 w-3.5" />
                            {formatPhoneDisplay(r.voiceForwardsTo)}
                          </div>
                        ) : null}
                      </td>

                      <td className="max-w-[230px] px-3.5 py-3.5">
                        {r.campaignId ? (
                          <div className="font-mono text-xs font-semibold text-primary">
                            {r.campaignId}
                          </div>
                        ) : (
                          <span className="text-xs font-medium text-muted-foreground">
                            No 10DLC Campaign
                          </span>
                        )}
                        <div className="mt-0.5 truncate text-xs font-medium text-muted-foreground">
                          {r.profileName || "No Messaging Profile"}
                        </div>
                      </td>

                      <td className="px-3.5 py-3.5 font-mono text-[13.5px]">
                        <div>
                          <span className="font-semibold text-sky-700 dark:text-sky-300">
                            {r.outboundCountTotal} sent
                          </span>{" "}
                          ·{" "}
                          <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                            {r.inboundCountTotal} in
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs font-medium text-muted-foreground">
                          {r.callCountTotal} calls · {formatUsd(r.cost30d, 3)}
                        </div>
                      </td>

                      <td className="px-3.5 py-3.5">
                        <div className="font-semibold text-foreground">
                          {formatRelativeAge(r.lastUsedAt)}
                        </div>
                        <div className="text-xs font-medium text-muted-foreground">
                          {formatDateTime(r.lastUsedAt)}
                        </div>
                        {r.lastUsedChannel ? (
                          <Badge variant="outline" className="mt-1">
                            {r.lastUsedChannel.replace(/_/g, " ")}
                          </Badge>
                        ) : null}
                      </td>

                      <td className="max-w-[270px] px-3.5 py-3.5 text-[13px]">
                        {r.lastInbound?.at ? (
                          <div className="truncate">
                            <span className="font-bold text-emerald-700 dark:text-emerald-300">
                              IN:
                            </span>{" "}
                            {r.lastInbound.text ||
                              `From ${formatPhoneDisplay(r.lastInbound.from)} (${formatRelativeAge(r.lastInbound.at)})`}
                          </div>
                        ) : null}
                        {r.lastOutbound?.at ? (
                          <div className="mt-1 truncate">
                            <span className="font-bold text-sky-700 dark:text-sky-300">
                              OUT:
                            </span>{" "}
                            {r.lastOutbound.text ||
                              `To ${formatPhoneDisplay(r.lastOutbound.to)} (${formatRelativeAge(r.lastOutbound.at)})`}
                          </div>
                        ) : null}
                        {!r.lastInbound?.at && !r.lastOutbound?.at ? (
                          <span className="text-muted-foreground">—</span>
                        ) : null}
                      </td>

                      <td
                        className="px-3 py-3 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => inspectNumber(r.phoneNumber)}
                          >
                            Details
                          </Button>
                          {!r.doNotRelease ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-rose-600 hover:text-rose-700"
                              onClick={() => setReleaseTargets([r])}
                            >
                              Release
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
            Showing {filteredRows.length} of {allRows.length} live Telnyx phone
            numbers
          </div>
        </Card>
      )}

      <BuyNumberDialog
        open={buyOpen}
        onClose={() => setBuyOpen(false)}
        profiles={profilesQ.data?.profiles ?? []}
        campaigns={campaignsQ.data?.campaigns ?? []}
      />

      <ReleaseNumberDialog
        numbers={releaseTargets}
        onClose={() => setReleaseTargets(null)}
        onSuccess={() => setSelected(new Set())}
      />
    </div>
  );
}

export default function PhoneNumbersPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <PhoneNumbersContent />
    </Suspense>
  );
}
