"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Cable,
  ChevronDown,
  ChevronUp,
  Download,
  FolderKanban,
  PhoneForwarded,
  Plus,
  RotateCcw,
  Sparkles,
  Tag,
  Trash2,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import { BuyNumberDialog } from "@/components/telnyx/buy-number-dialog";
import { CopyablePhone } from "@/components/telnyx/copyable-phone";
import { useInspector } from "@/components/telnyx/inspector-context";
import { QuickMarkDialog } from "@/components/telnyx/quick-mark-dialog";
import { ReleaseNumberDialog } from "@/components/telnyx/release-number-dialog";
import {
  ProtectedBadge,
  UsageStatusBadge,
} from "@/components/telnyx/status-pills";
import {
  getMergedDisplayTags,
  NumberTagBadge,
  ProductSwitchBar,
} from "@/components/telnyx/tag-pills";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { Badge, Card, Skeleton } from "@/components/ui/surface";
import {
  cn,
  downloadCsv,
  formatDateTime,
  formatRelativeAge,
  formatUsd,
  matchesPhoneSearch,
} from "@/lib/utils";
import type {
  ProductProjectSummary,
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
  const [tagFilter, setTagFilter] = useState(
    () => searchParams.get("tag") ?? "all"
  );
  const [noteFilter, setNoteFilter] = useState("all");
  const [campaignFilter, setCampaignFilter] = useState(
    () => searchParams.get("campaign") ?? "all"
  );
  const [profileFilter, setProfileFilter] = useState(
    () => searchParams.get("profile") ?? "all"
  );
  const [lockFilter, setLockFilter] = useState("all");
  const [forwardingFilter, setForwardingFilter] = useState("all");
  const [activityFilter, setActivityFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [sortBy, setSortBy] = useState("last_used_desc");
  const [showProjectsOverview, setShowProjectsOverview] = useState(true);

  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [buyOpen, setBuyOpen] = useState(false);
  const [markTargets, setMarkTargets] = useState<TelnyxNumberRow[] | null>(
    null
  );
  const [releaseTargets, setReleaseTargets] = useState<
    TelnyxNumberRow[] | null
  >(null);
  const [hydratingProg, setHydratingProg] = useState<{
    done: number;
    total: number;
  } | null>(null);

  const numbersQ = useQuery<{
    summary: {
      total: number;
      used: number;
      available: number;
      idle_30d: number;
      protected: number;
      voiceForwarding: number;
      cnamEnabled: number;
      releasedCount: number;
      estimatedMonthlyCost: number;
      byProduct: Record<string, number>;
      byCampaign: Record<string, number>;
      byTag?: Record<string, number>;
      untaggedCount?: number;
      notedCount?: number;
      unnotedCount?: number;
      knownProducts?: string[];
      productSummaries?: ProductProjectSummary[];
    };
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
  const releasedRows = useMemo(
    () => numbersQ.data?.releasedRows ?? [],
    [numbersQ.data?.releasedRows]
  );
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

  const productSummaries = useMemo<ProductProjectSummary[]>(
    () => summary?.productSummaries ?? [],
    [summary?.productSummaries]
  );

  const productSwitchItems = useMemo(() => {
    if (productSummaries.length > 0) {
      return productSummaries.map((p) => ({ name: p.product, count: p.total }));
    }
    const set = new Set(allRows.map((r) => r.product));
    return [...set]
      .sort()
      .map((name) => ({ name, count: summary?.byProduct?.[name] ?? 0 }));
  }, [productSummaries, allRows, summary?.byProduct]);

  const knownProducts = useMemo(() => {
    const set = new Set<string>([
      ...(summary?.knownProducts ?? []),
      ...allRows.map((r) => r.product),
    ]);
    return [...set].filter(Boolean).sort((a, b) => a.localeCompare(b));
  }, [summary?.knownProducts, allRows]);

  const tagOptions = useMemo(() => {
    const byTag = summary?.byTag ?? {};
    return Object.entries(byTag).sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
    );
  }, [summary?.byTag]);

  const campaignOptions = useMemo(() => {
    const map = new Map<string, { name: string | null; count: number }>();
    for (const r of allRows) {
      if (!r.campaignId) continue;
      const prev = map.get(r.campaignId);
      map.set(r.campaignId, {
        name: prev?.name || r.campaignName || null,
        count: (prev?.count ?? 0) + 1,
      });
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [allRows]);

  const filterMetaCounts = useMemo(() => {
    let noCampaign = 0;
    let noProfile = 0;
    const byProfile = new Map<string, { name: string; count: number }>();
    let used_24h = 0;
    let used_7d = 0;
    let used_30d = 0;
    let idle_30d_plus = 0;
    let never = 0;
    let protectedCount = 0;
    let unlockedCount = 0;
    let forwarding = 0;
    let noForwarding = 0;
    let sipConnection = 0;
    let anyVoice = 0;
    let noVoice = 0;
    let localType = 0;
    let tollFreeType = 0;
    let unmarkedCount = 0;

    for (const p of profilesQ.data?.profiles ?? []) {
      byProfile.set(p.profileId, { name: p.name, count: 0 });
    }

    for (const r of allRows) {
      if (!r.campaignId) noCampaign += 1;
      if (!r.messagingProfileId) {
        noProfile += 1;
      } else {
        const prev = byProfile.get(r.messagingProfileId);
        byProfile.set(r.messagingProfileId, {
          name: prev?.name || r.profileName || r.messagingProfileId,
          count: (prev?.count ?? 0) + 1,
        });
      }

      if (r.activityBucket === "used_24h") used_24h += 1;
      else if (r.activityBucket === "used_7d") used_7d += 1;
      else if (r.activityBucket === "used_30d") used_30d += 1;
      else if (r.activityBucket === "idle_30d_plus") idle_30d_plus += 1;
      else never += 1;

      if (r.doNotRelease) protectedCount += 1;
      else unlockedCount += 1;

      const hasFwd = Boolean(r.voiceForwardingEnabled && r.voiceForwardsTo);
      const hasConn = Boolean(
        r.connectionId?.trim() || r.connectionName?.trim()
      );
      if (hasFwd) forwarding += 1;
      else noForwarding += 1;
      if (hasConn) sipConnection += 1;
      if (hasFwd || hasConn) anyVoice += 1;
      else noVoice += 1;

      if (r.phoneNumberType === "toll_free") tollFreeType += 1;
      else if (r.phoneNumberType === "local") localType += 1;

      const rowTags = getMergedDisplayTags(r.telnyxTags, r.customTags);
      const hasNote = Boolean(
        r.purposeNote?.trim() || r.assignedOwnerLabel?.trim()
      );
      if (!hasNote && rowTags.length === 0) unmarkedCount += 1;
    }

    return {
      noCampaign,
      noProfile,
      profiles: [...byProfile.entries()].sort((a, b) =>
        a[1].name.localeCompare(b[1].name)
      ),
      used_24h,
      used_7d,
      used_30d,
      idle_30d_plus,
      never,
      no_traffic_30d: idle_30d_plus + never,
      protectedCount,
      unlockedCount,
      forwarding,
      noForwarding,
      sipConnection,
      anyVoice,
      noVoice,
      localType,
      tollFreeType,
      unmarkedCount,
    };
  }, [allRows, profilesQ.data?.profiles]);

  const hasActiveFilters =
    productFilter !== "all" ||
    tagFilter !== "all" ||
    noteFilter !== "all" ||
    campaignFilter !== "all" ||
    profileFilter !== "all" ||
    lockFilter !== "all" ||
    forwardingFilter !== "all" ||
    activityFilter !== "all" ||
    typeFilter !== "all" ||
    Boolean(search.trim());

  const hasReleasedFilters =
    productFilter !== "all" || tagFilter !== "all" || Boolean(search.trim());

  const resetAllFilters = () => {
    setSearch("");
    setProductFilter("all");
    setTagFilter("all");
    setNoteFilter("all");
    setCampaignFilter("all");
    setProfileFilter("all");
    setLockFilter("all");
    setForwardingFilter("all");
    setActivityFilter("all");
    setTypeFilter("all");
  };

  const baseFilteredRows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const list = allRows.filter((r) => {
      if (productFilter !== "all" && r.product !== productFilter) return false;

      const rowTags = getMergedDisplayTags(r.telnyxTags, r.customTags);
      const hasNote = Boolean(
        r.purposeNote?.trim() || r.assignedOwnerLabel?.trim()
      );

      if (tagFilter === "__untagged__" && rowTags.length > 0) return false;
      if (
        tagFilter !== "all" &&
        tagFilter !== "__untagged__" &&
        !rowTags.some((t) => t.toLowerCase() === tagFilter.toLowerCase())
      ) {
        return false;
      }

      if (noteFilter === "has_note" && !hasNote) return false;
      if (noteFilter === "missing_note" && hasNote) return false;
      if (noteFilter === "unmarked" && (hasNote || rowTags.length > 0)) {
        return false;
      }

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

      const hasFwd = Boolean(r.voiceForwardingEnabled && r.voiceForwardsTo);
      const hasConn = Boolean(
        r.connectionId?.trim() || r.connectionName?.trim()
      );
      if (forwardingFilter === "enabled" && !hasFwd) return false;
      if (forwardingFilter === "disabled" && hasFwd) return false;
      if (forwardingFilter === "has_connection" && !hasConn) return false;
      if (forwardingFilter === "any_voice" && !hasFwd && !hasConn) return false;
      if (forwardingFilter === "no_voice" && (hasFwd || hasConn)) return false;

      if (activityFilter === "no_traffic_30d") {
        if (
          r.activityBucket !== "idle_30d_plus" &&
          r.activityBucket !== "never"
        ) {
          return false;
        }
      } else if (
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
        r.connectionName,
        r.connectionId,
        r.webhookUrl,
        r.customerReference,
        ...rowTags,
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
    search,
    productFilter,
    tagFilter,
    noteFilter,
    campaignFilter,
    profileFilter,
    lockFilter,
    forwardingFilter,
    activityFilter,
    typeFilter,
    sortBy,
  ]);

  const tabCounts = useMemo(() => {
    if (!hasActiveFilters && summary) {
      return {
        total: summary.total,
        used: summary.used,
        available: summary.available,
        idle_30d: summary.idle_30d,
      };
    }
    let used = 0;
    let available = 0;
    let idle_30d = 0;
    for (const r of baseFilteredRows) {
      if (r.usageStatus === "used") used += 1;
      else if (r.usageStatus === "available") available += 1;
      else idle_30d += 1;
    }
    return {
      total: baseFilteredRows.length,
      used,
      available,
      idle_30d,
    };
  }, [baseFilteredRows, hasActiveFilters, summary]);

  const filteredRows = useMemo(() => {
    if (view === "used") {
      return baseFilteredRows.filter((r) => r.usageStatus === "used");
    }
    if (view === "available") {
      return baseFilteredRows.filter((r) => r.usageStatus === "available");
    }
    if (view === "idle_30d") {
      return baseFilteredRows.filter((r) => r.usageStatus === "idle_30d");
    }
    return baseFilteredRows;
  }, [baseFilteredRows, view]);

  const filteredReleasedRows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return releasedRows.filter((r) => {
      const snapProd = r.snapshot?.product || "Unassigned";
      if (productFilter !== "all" && snapProd !== productFilter) return false;

      const snapTags = getMergedDisplayTags(r.snapshot?.tags, []);
      if (tagFilter === "__untagged__" && snapTags.length > 0) return false;
      if (
        tagFilter !== "all" &&
        tagFilter !== "__untagged__" &&
        !snapTags.some((t) => t.toLowerCase() === tagFilter.toLowerCase())
      ) {
        return false;
      }

      if (!needle) return true;
      if (matchesPhoneSearch(r.phoneNumber, needle)) return true;
      const hay = [
        r.phoneNumber,
        r.releasedByEmail,
        r.releaseReason,
        r.snapshot?.product,
        r.snapshot?.assignedOwnerLabel,
        r.snapshot?.purposeNote,
        r.snapshot?.campaignId,
        ...snapTags,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(needle);
    });
  }, [releasedRows, productFilter, tagFilter, search]);

  const allSelectedRows = useMemo(
    () => allRows.filter((r) => selected.has(r.phoneNumber)),
    [allRows, selected]
  );

  const unlockedSelectedRows = useMemo(
    () => allSelectedRows.filter((r) => !r.doNotRelease),
    [allSelectedRows]
  );

  const activeNamedProjectsCount = useMemo(
    () =>
      productSummaries.filter(
        (p) => p.product !== "Unassigned" && p.total > 0
      ).length,
    [productSummaries]
  );

  const handleExport = () => {
    const today = new Date().toISOString().slice(0, 10);
    if (view === "released") {
      downloadCsv(
        `telnyx-released-numbers-${today}.csv`,
        [
          "Phone Number",
          "Released At",
          "Released By",
          "Release Reason",
          "Previous Project",
          "Tags",
          "Owner",
          "Usage Note",
          "10DLC Campaign ID",
          "Voice / SIP Connection",
          "Last Used Before Release",
        ],
        filteredReleasedRows.map((r) => [
          r.phoneNumber,
          r.releasedAt,
          r.releasedByEmail,
          r.releaseReason,
          r.snapshot?.product,
          getMergedDisplayTags(r.snapshot?.tags, []).join("; "),
          r.snapshot?.assignedOwnerLabel,
          r.snapshot?.purposeNote,
          r.snapshot?.campaignId,
          r.snapshot?.connectionName,
          r.snapshot?.lastUsedAt,
        ])
      );
      return;
    }

    downloadCsv(
      `telnyx-phone-numbers-${today}.csv`,
      [
        "Phone Number",
        "Usage Status",
        "Activity Bucket",
        "Purchased At",
        "Protected",
        "Project / Product",
        "Tags",
        "Owner / Sub-Project",
        "Usage Note",
        "10DLC Campaign ID",
        "Messaging Profile",
        "Voice / SIP Connection",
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
        r.activityBucket,
        r.purchasedAt,
        r.doNotRelease ? "YES" : "NO",
        r.product,
        getMergedDisplayTags(r.telnyxTags, r.customTags).join("; "),
        r.assignedOwnerLabel,
        r.purposeNote,
        r.campaignId,
        r.profileName,
        r.connectionName || r.connectionId,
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
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Active Phone Numbers
          </h1>
          <p className="mt-1 text-sm font-medium text-muted-foreground">
            Filter by Project/Product, mark numbers with color-coded Tags &amp;
            Usage Notes, inspect 10DLC slots, and manage safe release.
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
            Export CSV (
            {view === "released"
              ? filteredReleasedRows.length
              : filteredRows.length}
            )
          </Button>
          <Button size="sm" onClick={() => setBuyOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            Buy Number
          </Button>
        </div>
      </div>

      {/* View Status Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-card p-1.5">
        {(
          [
            {
              id: "all",
              label: `All Live (${tabCounts.total}${
                hasActiveFilters && summary ? `/${summary.total}` : ""
              })`,
            },
            {
              id: "used",
              label: `Used (${tabCounts.used}${
                hasActiveFilters && summary ? `/${summary.used}` : ""
              })`,
            },
            {
              id: "available",
              label: `Available Pool (${tabCounts.available}${
                hasActiveFilters && summary ? `/${summary.available}` : ""
              })`,
            },
            {
              id: "idle_30d",
              label: `Idle 30d+ (${tabCounts.idle_30d}${
                hasActiveFilters && summary ? `/${summary.idle_30d}` : ""
              })`,
            },
            {
              id: "released",
              label: `Released History (${
                hasReleasedFilters
                  ? `${filteredReleasedRows.length}/${summary?.releasedCount ?? 0}`
                  : summary?.releasedCount ?? 0
              })`,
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

      {/* Top Project / Product Switch Bar */}
      <ProductSwitchBar
        value={productFilter}
        onChange={setProductFilter}
        products={productSwitchItems}
        totalCount={summary?.total ?? allRows.length}
        allLabel="All Projects"
        label="Project"
        rightSlot={
          productSummaries.length > 0 ? (
            <button
              type="button"
              onClick={() => setShowProjectsOverview((s) => !s)}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-xs font-semibold text-foreground hover:bg-accent cursor-pointer"
            >
              <FolderKanban className="h-3.5 w-3.5 text-primary" />
              <span>
                {activeNamedProjectsCount} Projects Breakdown
              </span>
              {showProjectsOverview ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          ) : null
        }
      />

      {/* Collapsible Projects / Products Health & Marking Summary ("Kitne projects h or kese h") */}
      {showProjectsOverview && productSummaries.length > 0 ? (
        <Card className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold uppercase tracking-wider text-foreground">
                Projects &amp; Usage Breakdown
              </span>
              <Badge variant="default">
                {activeNamedProjectsCount} Active Projects
              </Badge>
              <Badge variant="info">
                Tagged:{" "}
                {(summary?.total ?? 0) - (summary?.untaggedCount ?? 0)}/
                {summary?.total ?? 0}
              </Badge>
              <Badge variant="success">
                With Notes: {summary?.notedCount ?? 0}/{summary?.total ?? 0}
              </Badge>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {(summary?.unnotedCount ?? 0) > 0 ? (
                <button
                  type="button"
                  onClick={() =>
                    setNoteFilter((prev) =>
                      prev === "missing_note" ? "all" : "missing_note"
                    )
                  }
                  className={cn(
                    "rounded-md border px-2.5 py-1 font-semibold transition cursor-pointer",
                    noteFilter === "missing_note"
                      ? "border-amber-600/50 bg-amber-500/15 text-amber-900 dark:text-amber-200"
                      : "border-border bg-muted/30 text-muted-foreground hover:text-foreground"
                  )}
                >
                  Needs Note ({summary?.unnotedCount ?? 0})
                </button>
              ) : null}
              {(summary?.untaggedCount ?? 0) > 0 ? (
                <button
                  type="button"
                  onClick={() =>
                    setTagFilter((prev) =>
                      prev === "__untagged__" ? "all" : "__untagged__"
                    )
                  }
                  className={cn(
                    "rounded-md border px-2.5 py-1 font-semibold transition cursor-pointer",
                    tagFilter === "__untagged__"
                      ? "border-amber-600/50 bg-amber-500/15 text-amber-900 dark:text-amber-200"
                      : "border-border bg-muted/30 text-muted-foreground hover:text-foreground"
                  )}
                >
                  Untagged ({summary?.untaggedCount ?? 0})
                </button>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {productSummaries.map((ps) => {
              const isSelected = productFilter === ps.product;
              const usedPct =
                ps.total > 0 ? Math.round((ps.used / ps.total) * 100) : 0;
              const availPct =
                ps.total > 0 ? Math.round((ps.available / ps.total) * 100) : 0;
              return (
                <div
                  key={ps.product}
                  role="button"
                  tabIndex={0}
                  onClick={() =>
                    setProductFilter((prev) =>
                      prev === ps.product ? "all" : ps.product
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setProductFilter((prev) =>
                        prev === ps.product ? "all" : ps.product
                      );
                    }
                  }}
                  className={cn(
                    "flex flex-col justify-between rounded-xl border p-3 text-xs transition cursor-pointer",
                    isSelected
                      ? "border-primary bg-primary/[0.06] ring-1 ring-primary"
                      : "border-border bg-muted/15 hover:border-primary/40 hover:bg-accent/40"
                  )}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-bold text-[13.5px] text-foreground truncate">
                        {ps.product}
                      </span>
                      <Badge
                        variant={isSelected ? "default" : "secondary"}
                        className="font-mono"
                      >
                        {ps.total}
                      </Badge>
                    </div>

                    {/* Mini Used / Avail / Idle Strip */}
                    <div className="mt-2 flex items-center gap-2 font-mono text-[11.5px]">
                      <span className="font-semibold text-sky-700 dark:text-sky-300">
                        {ps.used} used
                      </span>
                      <span className="text-muted-foreground">·</span>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                        {ps.available} free
                      </span>
                      <span className="text-muted-foreground">·</span>
                      <span className="font-semibold text-amber-700 dark:text-amber-300">
                        {ps.idle_30d} idle
                      </span>
                    </div>

                    <div className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      {usedPct > 0 ? (
                        <div
                          className="h-full bg-sky-500"
                          style={{ width: `${usedPct}%` }}
                        />
                      ) : null}
                      {availPct > 0 ? (
                        <div
                          className="h-full bg-emerald-500"
                          style={{ width: `${availPct}%` }}
                        />
                      ) : null}
                      {100 - usedPct - availPct > 0 ? (
                        <div
                          className="h-full bg-amber-500/80"
                          style={{
                            width: `${Math.max(0, 100 - usedPct - availPct)}%`,
                          }}
                        />
                      ) : null}
                    </div>
                  </div>

                  <div className="mt-2.5 space-y-1.5 border-t border-border/60 pt-2">
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span className="font-mono font-medium text-foreground/85">
                        {formatUsd(ps.monthlyMrc)}/mo ·{" "}
                        {ps.outbound30d + ps.inbound30d} sms · {ps.calls30d}{" "}
                        calls
                      </span>
                      <span>
                        {ps.notedCount}/{ps.total} noted
                      </span>
                    </div>
                    {ps.topTags.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {ps.topTags.slice(0, 3).map((tg) => (
                          <NumberTagBadge
                            key={tg}
                            tag={tg}
                            size="xs"
                            active={
                              tagFilter.toLowerCase() === tg.toLowerCase()
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              setTagFilter((prev) =>
                                prev.toLowerCase() === tg.toLowerCase()
                                  ? "all"
                                  : tg
                              );
                            }}
                          />
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}

      {/* Multi-Filter Toolbar */}
      {view === "released" ? (
        <Card className="p-4">
          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <Label>Search Released History</Label>
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Number, Released By, Reason, Previous Project, Tag, Note…"
              />
            </div>
            <div>
              <Label>Tag Filter</Label>
              <Select
                value={tagFilter}
                onChange={(e) => setTagFilter(e.target.value)}
              >
                <option value="all">All Tags</option>
                <option value="__untagged__">Untagged Numbers</option>
                {tagOptions.map(([tg, cnt]) => (
                  <option key={tg} value={tg}>
                    #{tg} ({cnt})
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex items-end">
              {hasActiveFilters ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={resetAllFilters}
                  className="w-full"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Filters
                </Button>
              ) : null}
            </div>
          </div>
        </Card>
      ) : (
        <Card className="p-4 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
            <div className="sm:col-span-2">
              <Label>Search Everything</Label>
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Number, Project, Tag, Note, Owner, Campaign, SIP Connection, Webhook, SMS…"
              />
            </div>

            <div>
              <Label>Tag Filter</Label>
              <Select
                value={tagFilter}
                onChange={(e) => setTagFilter(e.target.value)}
              >
                <option value="all">All Tags</option>
                <option value="__untagged__">
                  Untagged Numbers ({summary?.untaggedCount ?? 0})
                </option>
                {tagOptions.map(([tg, cnt]) => (
                  <option key={tg} value={tg}>
                    #{tg} ({cnt})
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <Label>Notes &amp; Marking</Label>
              <Select
                value={noteFilter}
                onChange={(e) => setNoteFilter(e.target.value)}
              >
                <option value="all">All Note States</option>
                <option value="has_note">
                  Has Usage Note / Owner ({summary?.notedCount ?? 0})
                </option>
                <option value="missing_note">
                  Missing Note ({summary?.unnotedCount ?? 0})
                </option>
                <option value="unmarked">
                  Unmarked — No Tag &amp; No Note ({filterMetaCounts.unmarkedCount})
                </option>
              </Select>
            </div>

            <div>
              <Label>10DLC Campaign ID</Label>
              <Select
                value={campaignFilter}
                onChange={(e) => setCampaignFilter(e.target.value)}
              >
                <option value="all">All Campaigns</option>
                <option value="none">
                  No 10DLC Campaign ({filterMetaCounts.noCampaign})
                </option>
                {campaignOptions.map(([cid, info]) => (
                  <option key={cid} value={cid}>
                    {info.name ? `${cid} — ${info.name}` : cid} ({info.count})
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
                <option value="none">
                  No Profile Attached ({filterMetaCounts.noProfile})
                </option>
                {filterMetaCounts.profiles.map(([pid, info]) => (
                  <option key={pid} value={pid}>
                    {info.name} ({info.count})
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
                <option value="used_24h">
                  Active &lt; 24 hours ({filterMetaCounts.used_24h})
                </option>
                <option value="used_7d">
                  Active 1–7 days ({filterMetaCounts.used_7d})
                </option>
                <option value="used_30d">
                  Active 8–30 days ({filterMetaCounts.used_30d})
                </option>
                <option value="no_traffic_30d">
                  No Traffic in 30+ Days ({filterMetaCounts.no_traffic_30d})
                </option>
                <option value="idle_30d_plus">
                  Last Used &gt; 30 Days Ago ({filterMetaCounts.idle_30d_plus})
                </option>
                <option value="never">
                  Never Used / No Synced Traffic ({filterMetaCounts.never})
                </option>
              </Select>
            </div>

            <div>
              <Label>Release Lock</Label>
              <Select
                value={lockFilter}
                onChange={(e) => setLockFilter(e.target.value)}
              >
                <option value="all">All Numbers</option>
                <option value="protected">
                  Protected / Locked ({filterMetaCounts.protectedCount})
                </option>
                <option value="unlocked">
                  Unlocked / Releasable ({filterMetaCounts.unlockedCount})
                </option>
              </Select>
            </div>

            <div>
              <Label>Voice &amp; SIP Routing</Label>
              <Select
                value={forwardingFilter}
                onChange={(e) => setForwardingFilter(e.target.value)}
              >
                <option value="all">All Voice &amp; SIP Settings</option>
                <option value="enabled">
                  Call Forwarding Active ({filterMetaCounts.forwarding})
                </option>
                <option value="has_connection">
                  Voice / SIP Connection ({filterMetaCounts.sipConnection})
                </option>
                <option value="any_voice">
                  Any Voice Routing — Fwd or SIP ({filterMetaCounts.anyVoice})
                </option>
                <option value="no_voice">
                  No Voice / SIP Routing ({filterMetaCounts.noVoice})
                </option>
                <option value="disabled">
                  Call Forwarding Disabled ({filterMetaCounts.noForwarding})
                </option>
              </Select>
            </div>

            <div>
              <Label>Number Type</Label>
              <Select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
              >
                <option value="all">All Types</option>
                <option value="local">
                  Local ({filterMetaCounts.localType})
                </option>
                <option value="toll_free">
                  Toll-Free ({filterMetaCounts.tollFreeType})
                </option>
              </Select>
            </div>

            <div className="sm:col-span-2">
              <Label>Sort By</Label>
              <div className="flex gap-2">
                <Select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                >
                  <option value="last_used_desc">Last Used (Newest)</option>
                  <option value="last_used_asc">
                    Last Used (Oldest / Idle)
                  </option>
                  <option value="sent_desc">Messages Sent (High → Low)</option>
                  <option value="last_outbound_desc">Last Outbound SMS</option>
                  <option value="last_inbound_desc">Last Inbound SMS</option>
                  <option value="last_call_desc">Last Voice Call</option>
                  <option value="cost_desc">
                    Monthly Cost (MRC + 30d Usage)
                  </option>
                  <option value="product">Project / Product (A–Z)</option>
                  <option value="number">Phone Number</option>
                </Select>
                {hasActiveFilters ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={resetAllFilters}
                    title="Clear all active filters"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* Bulk Mark & Safe Release Banner */}
      {view !== "released" && allSelectedRows.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/35 bg-primary/[0.06] px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-foreground">
              {allSelectedRows.length} phone number
              {allSelectedRows.length === 1 ? "" : "s"} selected
            </span>
            {allSelectedRows.length !== unlockedSelectedRows.length ? (
              <Badge variant="warning">
                {allSelectedRows.length - unlockedSelectedRows.length} Protected
                (excluded from release)
              </Badge>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setSelected(new Set())}
            >
              Clear
            </Button>
            <Button
              size="sm"
              onClick={() => setMarkTargets(allSelectedRows)}
            >
              <Tag className="h-3.5 w-3.5" />
              Bulk Mark / Tag ({allSelectedRows.length})
            </Button>
            {unlockedSelectedRows.length > 0 ? (
              <Button
                size="sm"
                variant="destructive"
                onClick={() => setReleaseTargets(unlockedSelectedRows)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Release Unlocked ({unlockedSelectedRows.length})
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Main Inventory Table */}
      {numbersQ.isLoading ? (
        <Skeleton className="h-96 w-full" />
      ) : view === "released" ? (
        <Card className="overflow-hidden">
          {filteredReleasedRows.length === 0 ? (
            <p className="p-10 text-center text-xs text-muted-foreground">
              No released phone numbers match the current filter.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-muted/70 text-xs font-semibold uppercase tracking-wider text-foreground/80">
                  <tr>
                    <th className="whitespace-nowrap px-4 py-2.5 font-medium">
                      Phone Number
                    </th>
                    <th className="whitespace-nowrap px-4 py-2.5 font-medium">
                      Released At
                    </th>
                    <th className="whitespace-nowrap px-4 py-2.5 font-medium">
                      Released By
                    </th>
                    <th className="min-w-[300px] px-4 py-2.5 font-medium">
                      Reason
                    </th>
                    <th className="px-4 py-2.5 font-medium">
                      Previous Project, Tags &amp; Note
                    </th>
                    <th className="whitespace-nowrap px-4 py-2.5 font-medium">
                      Last Used Before Release
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredReleasedRows.map((r) => {
                    const snapTags = getMergedDisplayTags(
                      r.snapshot?.tags,
                      []
                    );
                    return (
                      <tr key={r.phoneDigits}>
                        <td className="whitespace-nowrap px-4 py-3 font-mono font-semibold">
                          <CopyablePhone value={r.phoneNumber} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          {formatDateTime(r.releasedAt)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          {r.releasedByEmail || "—"}
                        </td>
                        <td className="min-w-[300px] max-w-md px-4 py-3 text-[13px] leading-snug text-foreground">
                          {r.releaseReason || "—"}
                        </td>
                        <td className="max-w-sm px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold">
                              {r.snapshot?.product || "—"}
                            </span>
                            {r.snapshot?.campaignId ? (
                              <span className="font-mono text-[11px] text-muted-foreground">
                                ({r.snapshot.campaignId})
                              </span>
                            ) : null}
                          </div>
                          {r.snapshot?.assignedOwnerLabel ||
                          r.snapshot?.purposeNote ? (
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {r.snapshot?.assignedOwnerLabel
                                ? `${r.snapshot.assignedOwnerLabel}: `
                                : ""}
                              {r.snapshot?.purposeNote}
                            </p>
                          ) : null}
                          {snapTags.length > 0 ? (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {snapTags.map((tg) => (
                                <NumberTagBadge key={tg} tag={tg} size="xs" />
                              ))}
                            </div>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                          {formatDateTime(r.snapshot?.lastUsedAt)}
                        </td>
                      </tr>
                    );
                  })}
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
              <table className="min-w-[1380px] w-full text-left text-sm">
                <thead className="border-b border-border bg-muted/70 text-xs font-semibold uppercase tracking-wider text-foreground/80">
                  <tr>
                    <th className="px-3 py-2.5 w-8">
                      <input
                        type="checkbox"
                        checked={
                          filteredRows.length > 0 &&
                          filteredRows.every((r) =>
                            selected.has(r.phoneNumber)
                          )
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelected(
                              new Set(filteredRows.map((r) => r.phoneNumber))
                            );
                          } else {
                            setSelected(new Set());
                          }
                        }}
                      />
                    </th>
                    <th className="whitespace-nowrap px-3.5 py-2.5 font-medium">
                      Phone Number
                    </th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                    <th className="px-3 py-2.5 font-medium">
                      Project, Tags &amp; Usage Note
                    </th>
                    <th className="px-3 py-2.5 font-medium">
                      10DLC, Profile &amp; Voice/SIP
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
                  {filteredRows.map((r) => {
                    const rowTags = getMergedDisplayTags(
                      r.telnyxTags,
                      r.customTags
                    );
                    const hasManualInfo =
                      rowTags.length > 0 ||
                      Boolean(r.purposeNote?.trim()) ||
                      Boolean(r.assignedOwnerLabel?.trim());

                    return (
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

                        <td className="whitespace-nowrap px-3.5 py-3.5">
                          <div className="text-[14.5px] font-semibold text-foreground">
                            <CopyablePhone value={r.phoneNumber} />
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 whitespace-normal">
                            <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">
                              {r.phoneNumberType || "local"} ·{" "}
                              {formatUsd(r.monthlyCost ?? 1)}/mo
                            </span>
                            {r.cnamListingEnabled ||
                            (r.costBreakdown?.cnamMrc ?? 0) > 0 ? (
                              <Badge
                                variant="warning"
                                className="whitespace-nowrap px-1.5 py-0 text-[10.5px]"
                              >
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

                        <td className="max-w-[290px] px-3.5 py-3.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setProductFilter((prev) =>
                                  prev === r.product ? "all" : r.product
                                );
                              }}
                              title={`Filter by project: ${r.product}`}
                              className="font-semibold text-foreground hover:text-primary hover:underline cursor-pointer text-left"
                            >
                              {r.product}
                            </button>
                            {r.productOverride ? (
                              <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                                Custom
                              </span>
                            ) : null}
                          </div>

                          {r.assignedOwnerLabel ? (
                            <div className="mt-0.5 truncate text-xs font-semibold text-foreground/85">
                              {r.assignedOwnerLabel}
                            </div>
                          ) : null}

                          {r.purposeNote ? (
                            <p
                              title={r.purposeNote}
                              className="mt-0.5 line-clamp-2 text-xs leading-snug text-muted-foreground"
                            >
                              {r.purposeNote}
                            </p>
                          ) : null}

                          {rowTags.length > 0 ? (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {rowTags.map((tg) => (
                                <NumberTagBadge
                                  key={tg}
                                  tag={tg}
                                  size="xs"
                                  active={
                                    tagFilter.toLowerCase() === tg.toLowerCase()
                                  }
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setTagFilter((prev) =>
                                      prev.toLowerCase() === tg.toLowerCase()
                                        ? "all"
                                        : tg
                                    );
                                  }}
                                />
                              ))}
                            </div>
                          ) : null}

                          {!hasManualInfo ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setMarkTargets([r]);
                              }}
                              className="mt-1.5 inline-flex items-center gap-1 rounded-md border border-dashed border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:border-primary/50 hover:text-primary cursor-pointer"
                            >
                              <Plus className="h-3 w-3" />
                              Add Tag / Note
                            </button>
                          ) : null}

                          {r.voiceForwardingEnabled && r.voiceForwardsTo ? (
                            <div className="mt-1.5 inline-flex items-center gap-1 whitespace-nowrap font-mono text-xs font-semibold text-violet-700 dark:text-violet-300">
                              <PhoneForwarded className="h-3.5 w-3.5 shrink-0" />
                              <CopyablePhone
                                value={r.voiceForwardsTo}
                                iconSize="xs"
                              />
                            </div>
                          ) : null}
                        </td>

                        <td className="max-w-[235px] px-3.5 py-3.5">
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
                          {r.connectionName || r.connectionId ? (
                            <div
                              title={`Voice / SIP Connection: ${r.connectionName || r.connectionId}`}
                              className="mt-1 inline-flex max-w-full items-center gap-1 truncate rounded bg-indigo-500/10 px-1.5 py-0.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300"
                            >
                              <Cable className="h-3 w-3 shrink-0" />
                              <span className="truncate">
                                {r.connectionName || r.connectionId}
                              </span>
                            </div>
                          ) : null}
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
                            {r.lastUsedAt
                              ? formatDateTime(r.lastUsedAt)
                              : r.purchasedAt
                                ? `Bought ${formatRelativeAge(r.purchasedAt)}`
                                : "—"}
                          </div>
                          {r.lastUsedChannel ? (
                            <Badge variant="outline" className="mt-1">
                              {r.lastUsedChannel.replace(/_/g, " ")}
                            </Badge>
                          ) : null}
                        </td>

                        <td className="max-w-[260px] px-3.5 py-3.5 text-[13px]">
                          {r.lastInbound?.at ? (
                            <div className="truncate">
                              <span className="font-bold text-emerald-700 dark:text-emerald-300">
                                IN:
                              </span>{" "}
                              {r.lastInbound.text ? (
                                r.lastInbound.text
                              ) : (
                                <span className="inline-flex items-center gap-1 whitespace-nowrap">
                                  <span>From</span>
                                  <CopyablePhone
                                    value={r.lastInbound.from}
                                    iconSize="xs"
                                  />
                                  <span>
                                    ({formatRelativeAge(r.lastInbound.at)})
                                  </span>
                                </span>
                              )}
                            </div>
                          ) : null}
                          {r.lastOutbound?.at ? (
                            <div className="mt-1 truncate">
                              <span className="font-bold text-sky-700 dark:text-sky-300">
                                OUT:
                              </span>{" "}
                              {r.lastOutbound.text ? (
                                r.lastOutbound.text
                              ) : (
                                <span className="inline-flex items-center gap-1 whitespace-nowrap">
                                  <span>To</span>
                                  <CopyablePhone
                                    value={r.lastOutbound.to}
                                    iconSize="xs"
                                  />
                                  <span>
                                    ({formatRelativeAge(r.lastOutbound.at)})
                                  </span>
                                </span>
                              )}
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
                              title="Quick-mark Project, Tags & Usage Note"
                              onClick={() => setMarkTargets([r])}
                            >
                              <Tag className="h-3.5 w-3.5" />
                              Mark
                            </Button>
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
                    );
                  })}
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

      <QuickMarkDialog
        targets={markTargets}
        onClose={() => setMarkTargets(null)}
        knownProducts={knownProducts}
        existingWorkspaceTags={tagOptions.map(([tg]) => tg)}
      />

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
