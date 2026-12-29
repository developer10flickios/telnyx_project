"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Link2,
  Pencil,
  Phone,
  Plus,
  Power,
  Tag,
  Unlink,
  Waypoints,
  Webhook,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { Suspense, useMemo, useState } from "react";
import { toast } from "sonner";
import { CopyablePhone } from "@/components/telnyx/copyable-phone";
import { useInspector } from "@/components/telnyx/inspector-context";
import { QuickMarkDialog } from "@/components/telnyx/quick-mark-dialog";
import {
  KpiStatCard,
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
import { Dialog, Sheet } from "@/components/ui/overlays";
import { Badge, Card, Skeleton } from "@/components/ui/surface";
import {
  downloadCsv,
  formatDateTime,
  formatNumber,
  formatPhoneDisplay,
  formatRelativeAge,
} from "@/lib/utils";
import type {
  TelnyxNumberRow,
  TelnyxProfileRow,
  TelnyxProfilesSummary,
} from "@/types/telnyx";

function parseDestinationsInput(raw: string): string[] {
  const parts = raw
    .split(/[\s,;]+/)
    .map((d) => d.trim().toUpperCase())
    .filter(Boolean);
  return parts.length > 0 ? [...new Set(parts)] : ["US"];
}

function MessagingProfilesContent() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { data: session } = useSession();
  const { inspectNumber } = useInspector();
  const isAdmin = session?.user?.role !== "VIEWER";

  const [search, setSearch] = useState(() => searchParams.get("q") ?? "");
  const [statusFilter, setStatusFilter] = useState("all");
  const [productFilter, setProductFilter] = useState("all");
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [drawerProfileId, setDrawerProfileId] = useState<string | null>(null);
  const [assignPhone, setAssignPhone] = useState("");
  const [markTargets, setMarkTargets] = useState<TelnyxNumberRow[] | null>(
    null
  );

  // Create Profile modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newWebhook, setNewWebhook] = useState("");
  const [newFailover, setNewFailover] = useState("");
  const [newDestinations, setNewDestinations] = useState("US, CA");
  const [newTcrCampaignId, setNewTcrCampaignId] = useState("");

  // Edit Profile modal state
  const [editTarget, setEditTarget] = useState<TelnyxProfileRow | null>(null);
  const [editName, setEditName] = useState("");
  const [editEnabled, setEditEnabled] = useState(true);
  const [editWebhook, setEditWebhook] = useState("");
  const [editFailover, setEditFailover] = useState("");
  const [editDestinations, setEditDestinations] = useState("US");
  const [editTcrCampaignId, setEditTcrCampaignId] = useState("");

  const portalWebhookUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/api/webhooks/telnyx`
      : "/api/webhooks/telnyx";

  const profilesQ = useQuery<{
    summary?: TelnyxProfilesSummary;
    profiles: TelnyxProfileRow[];
  }>({
    queryKey: ["telnyx", "profiles"],
    queryFn: async () => {
      const res = await fetch("/api/telnyx/profiles");
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || "Failed to load messaging profiles");
      }
      return json;
    },
  });

  const numbersQ = useQuery<{ summary?: any; rows: TelnyxNumberRow[] }>({
    queryKey: ["telnyx", "numbers"],
    queryFn: async () => {
      const res = await fetch("/api/telnyx/numbers");
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to load numbers");
      return json;
    },
  });

  const openEditModal = (p: TelnyxProfileRow) => {
    setEditTarget(p);
    setEditName(p.name);
    setEditEnabled(p.enabled);
    setEditWebhook(p.webhookUrl ?? "");
    setEditFailover(p.webhookFailoverUrl ?? "");
    setEditDestinations((p.whitelistedDestinations ?? ["US"]).join(", "));
    setEditTcrCampaignId(p.tcrCampaignId ?? "");
  };

  const createProfileMut = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/telnyx/profiles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName.trim(),
          webhookUrl: newWebhook.trim() || null,
          webhookFailoverUrl: newFailover.trim() || null,
          whitelistedDestinations: parseDestinationsInput(newDestinations),
          tcrCampaignId: newTcrCampaignId.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to create profile");
      return data;
    },
    onSuccess: async () => {
      toast.success("Created Telnyx Messaging Profile");
      setCreateOpen(false);
      setNewName("");
      setNewWebhook("");
      setNewFailover("");
      setNewDestinations("US, CA");
      setNewTcrCampaignId("");
      await queryClient.invalidateQueries({ queryKey: ["telnyx"] });
    },
    onError: (err: any) => toast.error(err?.message || "Creation failed"),
  });

  const updateProfileMut = useMutation({
    mutationFn: async (payload: {
      profileId: string;
      name?: string;
      enabled?: boolean;
      webhookUrl?: string | null;
      webhookFailoverUrl?: string | null;
      whitelistedDestinations?: string[];
      tcrCampaignId?: string | null;
    }) => {
      const res = await fetch("/api/telnyx/profiles", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to update profile");
      return data;
    },
    onSuccess: async () => {
      toast.success("Updated Telnyx Messaging Profile");
      setEditTarget(null);
      await queryClient.invalidateQueries({ queryKey: ["telnyx"] });
    },
    onError: (err: any) => toast.error(err?.message || "Update failed"),
  });

  const linkNumberMut = useMutation({
    mutationFn: async (params: {
      phoneNumber: string;
      messagingProfileId: string | null;
    }) => {
      const res = await fetch(
        `/api/telnyx/numbers/${encodeURIComponent(params.phoneNumber)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messagingProfileId: params.messagingProfileId,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || "Failed to update number profile");
      }
      return data;
    },
    onSuccess: async (_data, vars) => {
      toast.success(
        vars.messagingProfileId
          ? `Linked ${formatPhoneDisplay(vars.phoneNumber)} to Messaging Profile`
          : `Unlinked ${formatPhoneDisplay(vars.phoneNumber)} from Messaging Profile`
      );
      setAssignPhone("");
      await queryClient.invalidateQueries({ queryKey: ["telnyx"] });
    },
    onError: (err: any) =>
      toast.error(err?.message || "Number assignment failed"),
  });

  const profiles = useMemo(
    () => profilesQ.data?.profiles ?? [],
    [profilesQ.data?.profiles]
  );
  const numberRows = useMemo(
    () => numbersQ.data?.rows ?? [],
    [numbersQ.data?.rows]
  );
  const apiSummary = profilesQ.data?.summary;

  const summary = useMemo<TelnyxProfilesSummary>(() => {
    if (apiSummary) return apiSummary;
    const enabledProfiles = profiles.filter((p) => p.enabled).length;
    const withWebhookCount = profiles.filter((p) =>
      Boolean(p.webhookUrl?.trim())
    ).length;
    const withFailoverCount = profiles.filter((p) =>
      Boolean(p.webhookFailoverUrl?.trim())
    ).length;
    const totalLinkedNumbers = profiles.reduce(
      (acc, p) => acc + p.linkedNumbersCount,
      0
    );
    const unlinkedLiveNumbers = numberRows.filter(
      (n) => !n.messagingProfileId
    ).length;
    return {
      totalProfiles: profiles.length,
      enabledProfiles,
      disabledProfiles: profiles.length - enabledProfiles,
      withWebhookCount,
      withFailoverCount,
      totalLinkedNumbers,
      unlinkedLiveNumbers,
    };
  }, [apiSummary, profiles, numberRows]);

  const numberByE164 = useMemo(() => {
    const map = new Map<string, TelnyxNumberRow>();
    for (const n of numberRows) {
      map.set(n.phoneNumber, n);
    }
    return map;
  }, [numberRows]);

  const profileProductItems = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of profiles) {
      const seenForProfile = new Set<string>();
      if (p.autoProduct) seenForProfile.add(p.autoProduct);
      for (const prod of Object.keys(p.productBreakdown ?? {})) {
        seenForProfile.add(prod);
      }
      for (const prod of seenForProfile) {
        counts.set(prod, (counts.get(prod) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));
  }, [profiles]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const digitsNeedle = needle.replace(/\D/g, "");

    return profiles.filter((p) => {
      if (statusFilter === "enabled" && !p.enabled) return false;
      if (statusFilter === "disabled" && p.enabled) return false;
      if (statusFilter === "with_webhook" && !p.webhookUrl?.trim()) {
        return false;
      }
      if (statusFilter === "no_webhook" && Boolean(p.webhookUrl?.trim())) {
        return false;
      }
      if (statusFilter === "has_numbers" && p.linkedNumbersCount === 0) {
        return false;
      }
      if (statusFilter === "empty" && p.linkedNumbersCount > 0) {
        return false;
      }

      if (productFilter !== "all") {
        const matchesAuto = p.autoProduct === productFilter;
        const matchesLinked = Boolean(
          p.productBreakdown && p.productBreakdown[productFilter] > 0
        );
        if (!matchesAuto && !matchesLinked) return false;
      }

      if (!needle) return true;

      if (
        digitsNeedle.length >= 4 &&
        p.linkedNumbers.some((num) =>
          num.replace(/\D/g, "").includes(digitsNeedle)
        )
      ) {
        return true;
      }

      const linkedMeta = p.linkedNumbers
        .map((num) => {
          const row = numberByE164.get(num);
          if (!row) return "";
          return [
            row.product,
            row.assignedOwnerLabel,
            row.purposeNote,
            row.campaignId,
            row.campaignName,
            ...getMergedDisplayTags(row.telnyxTags, row.customTags),
          ]
            .filter(Boolean)
            .join(" ");
        })
        .join(" ");

      const hay = [
        p.profileId,
        p.name,
        p.autoProduct,
        p.webhookUrl,
        p.webhookFailoverUrl,
        p.tcrCampaignId,
        ...(p.whitelistedDestinations ?? []),
        ...p.linkedNumbers,
        linkedMeta,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return hay.includes(needle);
    });
  }, [profiles, search, statusFilter, productFilter, numberByE164]);

  const activeDrawerProfile = useMemo(() => {
    if (!drawerProfileId) return null;
    return profiles.find((p) => p.profileId === drawerProfileId) ?? null;
  }, [profiles, drawerProfileId]);

  const assignableNumbers = useMemo(() => {
    if (!activeDrawerProfile) {
      return { unlinked: [] as TelnyxNumberRow[], otherProfiles: [] as TelnyxNumberRow[] };
    }
    const unlinked: TelnyxNumberRow[] = [];
    const otherProfiles: TelnyxNumberRow[] = [];
    for (const n of numbersQ.data?.rows ?? []) {
      if (n.messagingProfileId === activeDrawerProfile.profileId) continue;
      if (!n.messagingProfileId) unlinked.push(n);
      else otherProfiles.push(n);
    }
    return { unlinked, otherProfiles };
  }, [numbersQ.data?.rows, activeDrawerProfile]);

  const copyText = async (tokenKey: string, value: string, label?: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedToken(tokenKey);
      setTimeout(() => {
        setCopiedToken((prev) => (prev === tokenKey ? null : prev));
      }, 1500);
      if (label) toast.success(`Copied ${label}`);
    } catch {
      toast.error("Failed to copy to clipboard");
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Messaging Profiles
          </h1>
          <p className="mt-1 text-sm font-medium text-muted-foreground">
            Telnyx v2 SMS/MMS webhook routing profiles, failover endpoints,
            product mappings, and linked phone numbers.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              downloadCsv(
                `telnyx-messaging-profiles-${new Date().toISOString().slice(0, 10)}.csv`,
                [
                  "Profile ID",
                  "Profile Name",
                  "Status",
                  "Detected Product",
                  "Primary Webhook URL",
                  "Failover Webhook URL",
                  "Destinations",
                  "TCR Campaign ID",
                  "Linked Numbers Count",
                  "Linked Numbers",
                  "Updated At",
                ],
                filtered.map((p) => [
                  p.profileId,
                  p.name,
                  p.enabled ? "ENABLED" : "DISABLED",
                  p.autoProduct,
                  p.webhookUrl ?? "",
                  p.webhookFailoverUrl ?? "",
                  (p.whitelistedDestinations ?? []).join("; "),
                  p.tcrCampaignId ?? "",
                  p.linkedNumbersCount,
                  p.linkedNumbers.join("; "),
                  p.updatedAt ?? "",
                ])
              )
            }
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </Button>
          {isAdmin ? (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              New Messaging Profile
            </Button>
          ) : null}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <KpiStatCard
          label="Total Profiles"
          value={formatNumber(summary.totalProfiles)}
          sublabel={`${summary.enabledProfiles} enabled · ${summary.disabledProfiles} disabled`}
          icon={Waypoints}
          onClick={() => setStatusFilter("all")}
        />
        <KpiStatCard
          label="Enabled Profiles"
          value={formatNumber(summary.enabledProfiles)}
          sublabel="Active SMS/MMS routing"
          tone="success"
          onClick={() =>
            setStatusFilter((cur) => (cur === "enabled" ? "all" : "enabled"))
          }
        />
        <KpiStatCard
          label="Webhooks Configured"
          value={formatNumber(summary.withWebhookCount)}
          sublabel={`${summary.withFailoverCount} with failover URL`}
          icon={Webhook}
          tone="info"
          onClick={() =>
            setStatusFilter((cur) =>
              cur === "with_webhook" ? "all" : "with_webhook"
            )
          }
        />
        <KpiStatCard
          label="Linked Phone Numbers"
          value={formatNumber(summary.totalLinkedNumbers)}
          sublabel="Numbers routed via profiles"
          icon={Phone}
          tone="purple"
          onClick={() =>
            setStatusFilter((cur) =>
              cur === "has_numbers" ? "all" : "has_numbers"
            )
          }
        />
        <KpiStatCard
          label="Unlinked Live Numbers"
          value={formatNumber(summary.unlinkedLiveNumbers)}
          sublabel={
            summary.unlinkedLiveNumbers > 0
              ? "Owned numbers without profile"
              : "All live numbers linked"
          }
          tone={summary.unlinkedLiveNumbers > 0 ? "warning" : "success"}
        />
      </div>

      {/* Project / Product Switch Bar */}
      {profileProductItems.length > 0 ? (
        <ProductSwitchBar
          value={productFilter}
          onChange={setProductFilter}
          products={profileProductItems}
          totalCount={profiles.length}
          allLabel="All Profiles"
          label="Project"
        />
      ) : null}

      {/* Filter Row */}
      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Label>Search Messaging Profiles & Linked Numbers</Label>
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Profile Name, Profile UUID, Webhook URL, Product, TCR ID, or +1 Phone Number…"
            />
          </div>
          <div>
            <Label>Status & Routing Filter</Label>
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">All Messaging Profiles</option>
              <option value="enabled">Enabled Only</option>
              <option value="disabled">Disabled Only</option>
              <option value="with_webhook">Webhook URL Configured</option>
              <option value="no_webhook">Missing Webhook URL</option>
              <option value="has_numbers">Has Linked Numbers</option>
              <option value="empty">Empty (0 Linked Numbers)</option>
            </Select>
          </div>
        </div>
      </Card>

      {/* Profiles Table */}
      {profilesQ.isLoading ? (
        <Skeleton className="h-80 w-full" />
      ) : (
        <Card className="overflow-hidden">
          {filtered.length === 0 ? (
            <p className="p-10 text-center text-xs text-muted-foreground">
              No Messaging Profiles matched your filters. Click “Sync Telnyx” in
              the header or create a new profile.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-[1080px] w-full text-left text-sm">
                <thead className="border-b border-border bg-muted/70 text-xs font-semibold uppercase tracking-wider text-foreground/80">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">
                      Profile Name & ID
                    </th>
                    <th className="px-4 py-2.5 font-medium">
                      Product Mapping
                    </th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 font-medium">
                      Webhook & Failover URL
                    </th>
                    <th className="px-4 py-2.5 font-medium">Destinations</th>
                    <th className="px-4 py-2.5 font-medium">Linked Numbers</th>
                    <th className="px-4 py-2.5 text-right font-medium">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filtered.map((p) => {
                    const breakdownEntries = Object.entries(
                      p.productBreakdown ?? {}
                    );
                    return (
                      <tr
                        key={p.profileId}
                        onClick={() => setDrawerProfileId(p.profileId)}
                        className="cursor-pointer hover:bg-accent/45"
                      >
                        <td className="px-4 py-3.5">
                          <div className="font-semibold text-foreground">
                            {p.name}
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void copyText(
                                `id:${p.profileId}`,
                                p.profileId,
                                "Profile ID"
                              );
                            }}
                            className="mt-1 inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-primary hover:underline cursor-pointer"
                            title="Copy Messaging Profile UUID"
                          >
                            <span>{p.profileId}</span>
                            {copiedToken === `id:${p.profileId}` ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="h-3.5 w-3.5 opacity-80" />
                            )}
                          </button>
                        </td>

                        <td className="px-4 py-3.5">
                          <div className="flex flex-wrap items-center gap-1">
                            <Badge variant="default">{p.autoProduct}</Badge>
                            {breakdownEntries
                              .filter(
                                ([prod]) =>
                                  prod !== p.autoProduct ||
                                  breakdownEntries.length > 1
                              )
                              .map(([prod, cnt]) => (
                                <Badge key={prod} variant="outline">
                                  {prod}: {cnt}
                                </Badge>
                              ))}
                          </div>
                        </td>

                        <td className="px-4 py-3">
                          <Badge variant={p.enabled ? "success" : "secondary"}>
                            {p.enabled ? "Enabled" : "Disabled"}
                          </Badge>
                        </td>

                        <td className="max-w-sm px-4 py-3">
                          {p.webhookUrl ? (
                            <div className="space-y-1 font-mono text-xs">
                              <div
                                className="truncate text-foreground"
                                title={p.webhookUrl}
                              >
                                {p.webhookUrl}
                              </div>
                              {p.webhookFailoverUrl ? (
                                <div
                                  className="truncate text-[11px] text-muted-foreground"
                                  title={p.webhookFailoverUrl}
                                >
                                  Failover: {p.webhookFailoverUrl}
                                </div>
                              ) : null}
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              No webhook URL
                            </span>
                          )}
                        </td>

                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1">
                            {(p.whitelistedDestinations ?? ["US"]).map((d) => (
                              <Badge key={d} variant="outline">
                                {d}
                              </Badge>
                            ))}
                          </div>
                          {p.tcrCampaignId ? (
                            <div className="mt-1 font-mono text-[11px] text-muted-foreground">
                              TCR: {p.tcrCampaignId}
                            </div>
                          ) : null}
                        </td>

                        <td className="px-4 py-3">
                          <div className="font-mono font-semibold text-foreground">
                            {formatNumber(p.linkedNumbersCount)}{" "}
                            {p.linkedNumbersCount === 1 ? "number" : "numbers"}
                          </div>
                          {p.updatedAt ? (
                            <div className="text-xs text-muted-foreground">
                              Updated {formatRelativeAge(p.updatedAt)}
                            </div>
                          ) : null}
                        </td>

                        <td
                          className="px-4 py-3 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {isAdmin ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => openEditModal(p)}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                Edit
                              </Button>
                            ) : null}
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setDrawerProfileId(p.profileId)}
                            >
                              Numbers ({p.linkedNumbersCount})
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Messaging Profile Details & Linked Numbers Drawer */}
      <Sheet
        open={Boolean(activeDrawerProfile)}
        onClose={() => {
          setDrawerProfileId(null);
          setAssignPhone("");
        }}
        title={activeDrawerProfile ? activeDrawerProfile.name : "Profile Details"}
        subtitle={
          activeDrawerProfile
            ? `Profile ID: ${activeDrawerProfile.profileId} · ${activeDrawerProfile.enabled ? "Enabled" : "Disabled"} · ${activeDrawerProfile.linkedNumbersCount} linked numbers`
            : ""
        }
        widthClass="max-w-2xl"
      >
        {activeDrawerProfile ? (
          <div className="space-y-5 text-xs">
            {/* Top Action Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant={activeDrawerProfile.enabled ? "success" : "secondary"}
                >
                  {activeDrawerProfile.enabled ? "Enabled" : "Disabled"}
                </Badge>
                <Badge variant="default">
                  {activeDrawerProfile.autoProduct}
                </Badge>
                <Link
                  href={`/phone-numbers?profile=${encodeURIComponent(activeDrawerProfile.profileId)}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-xs font-semibold text-primary hover:bg-accent"
                >
                  <span>Open in Phone Numbers</span>
                  <ExternalLink className="h-3 w-3" />
                </Link>
              </div>

              {isAdmin ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={updateProfileMut.isPending}
                    onClick={() =>
                      updateProfileMut.mutate({
                        profileId: activeDrawerProfile.profileId,
                        enabled: !activeDrawerProfile.enabled,
                      })
                    }
                  >
                    <Power className="h-3.5 w-3.5" />
                    {activeDrawerProfile.enabled ? "Disable" : "Enable"}
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => openEditModal(activeDrawerProfile)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit Profile
                  </Button>
                </div>
              ) : null}
            </div>

            {/* Metadata Grid */}
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-muted/20 p-3.5 sm:grid-cols-2">
              <div>
                <p className="text-muted-foreground">Messaging Profile UUID</p>
                <button
                  type="button"
                  onClick={() =>
                    void copyText(
                      `drawer-id:${activeDrawerProfile.profileId}`,
                      activeDrawerProfile.profileId,
                      "Profile ID"
                    )
                  }
                  className="mt-0.5 inline-flex items-center gap-1.5 font-mono font-semibold text-primary hover:underline cursor-pointer"
                >
                  <span>{activeDrawerProfile.profileId}</span>
                  {copiedToken ===
                  `drawer-id:${activeDrawerProfile.profileId}` ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 opacity-80" />
                  )}
                </button>
              </div>
              <div>
                <p className="text-muted-foreground">
                  Whitelisted Destinations
                </p>
                <p className="mt-0.5 inline-flex items-center gap-1.5 font-semibold">
                  <Globe className="h-3.5 w-3.5 text-muted-foreground" />
                  {(activeDrawerProfile.whitelistedDestinations ?? ["US"]).join(
                    ", "
                  )}
                </p>
              </div>
              {activeDrawerProfile.tcrCampaignId ? (
                <div>
                  <p className="text-muted-foreground">TCR Campaign ID</p>
                  <p className="mt-0.5 font-mono font-semibold">
                    {activeDrawerProfile.tcrCampaignId}
                  </p>
                </div>
              ) : null}
              {activeDrawerProfile.updatedAt ? (
                <div>
                  <p className="text-muted-foreground">Last Updated</p>
                  <p className="mt-0.5 font-medium">
                    {formatDateTime(activeDrawerProfile.updatedAt)}
                  </p>
                </div>
              ) : null}
            </div>

            {/* Webhook Routing Details */}
            <div className="space-y-2.5 rounded-xl border border-border p-3.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Webhook Endpoints (API v2)
                </p>
                {isAdmin ? (
                  <button
                    type="button"
                    onClick={() => openEditModal(activeDrawerProfile)}
                    className="text-xs font-semibold text-primary hover:underline cursor-pointer"
                  >
                    Configure URLs
                  </button>
                ) : null}
              </div>

              <div>
                <p className="text-[11px] font-medium text-muted-foreground">
                  Primary Webhook URL
                </p>
                {activeDrawerProfile.webhookUrl ? (
                  <div className="mt-1 flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/35 px-3 py-2 font-mono text-[11.5px]">
                    <span className="truncate">
                      {activeDrawerProfile.webhookUrl}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void copyText(
                          `wh:${activeDrawerProfile.profileId}`,
                          activeDrawerProfile.webhookUrl!,
                          "Webhook URL"
                        )
                      }
                      className="shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      {copiedToken === `wh:${activeDrawerProfile.profileId}` ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                ) : (
                  <p className="mt-1 rounded-lg border border-dashed border-border px-3 py-2 text-muted-foreground">
                    Not configured
                  </p>
                )}
              </div>

              <div>
                <p className="text-[11px] font-medium text-muted-foreground">
                  Failover Webhook URL
                </p>
                {activeDrawerProfile.webhookFailoverUrl ? (
                  <div className="mt-1 flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/35 px-3 py-2 font-mono text-[11.5px]">
                    <span className="truncate">
                      {activeDrawerProfile.webhookFailoverUrl}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void copyText(
                          `fwh:${activeDrawerProfile.profileId}`,
                          activeDrawerProfile.webhookFailoverUrl!,
                          "Failover Webhook URL"
                        )
                      }
                      className="shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      {copiedToken ===
                      `fwh:${activeDrawerProfile.profileId}` ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                ) : (
                  <p className="mt-1 rounded-lg border border-dashed border-border px-3 py-2 text-muted-foreground">
                    Not configured
                  </p>
                )}
              </div>
            </div>

            {/* Attach Owned Phone Number */}
            {isAdmin &&
            (assignableNumbers.unlinked.length > 0 ||
              assignableNumbers.otherProfiles.length > 0) ? (
              <div className="rounded-xl border border-border p-3.5">
                <Label>Attach Owned Phone Number to This Profile</Label>
                <div className="mt-1 flex gap-2">
                  <Select
                    value={assignPhone}
                    onChange={(e) => setAssignPhone(e.target.value)}
                  >
                    <option value="">Select owned phone number…</option>
                    {assignableNumbers.unlinked.length > 0 ? (
                      <optgroup
                        label={`Unlinked Numbers (${assignableNumbers.unlinked.length})`}
                      >
                        {assignableNumbers.unlinked.map((n) => (
                          <option key={n.phoneNumber} value={n.phoneNumber}>
                            {formatPhoneDisplay(n.phoneNumber)} — {n.product}{" "}
                            (Unlinked)
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                    {assignableNumbers.otherProfiles.length > 0 ? (
                      <optgroup
                        label={`Move from Another Profile (${assignableNumbers.otherProfiles.length})`}
                      >
                        {assignableNumbers.otherProfiles.map((n) => (
                          <option key={n.phoneNumber} value={n.phoneNumber}>
                            {formatPhoneDisplay(n.phoneNumber)} —{" "}
                            {n.profileName || n.product}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                  </Select>
                  <Button
                    size="sm"
                    disabled={!assignPhone || linkNumberMut.isPending}
                    onClick={() =>
                      linkNumberMut.mutate({
                        phoneNumber: assignPhone,
                        messagingProfileId: activeDrawerProfile.profileId,
                      })
                    }
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    Attach
                  </Button>
                </div>
              </div>
            ) : null}

            {/* Linked Numbers List */}
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Linked Phone Numbers ({activeDrawerProfile.linkedNumbers.length})
              </h3>
              {activeDrawerProfile.linkedNumbers.length === 0 ? (
                <p className="rounded-xl border border-border bg-muted/20 p-6 text-center text-muted-foreground">
                  No phone numbers linked to this Messaging Profile yet.
                </p>
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {activeDrawerProfile.linkedNumbers.map((num) => {
                    const numRow = numberByE164.get(num);
                    const numTags = numRow
                      ? getMergedDisplayTags(
                          numRow.telnyxTags,
                          numRow.customTags
                        )
                      : [];
                    return (
                      <div
                        key={num}
                        className="flex flex-wrap items-start justify-between gap-2 px-3.5 py-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <CopyablePhone
                              value={num}
                              onClickNumber={() => inspectNumber(num)}
                              textClassName="font-semibold text-primary"
                            />
                            {numRow ? (
                              <>
                                <UsageStatusBadge
                                  status={numRow.usageStatus}
                                  override={numRow.usageStatusOverride}
                                />
                                {numRow.doNotRelease ? (
                                  <ProtectedBadge />
                                ) : null}
                                <Badge variant="outline">
                                  {numRow.product}
                                </Badge>
                                {numRow.campaignId ? (
                                  <Badge variant="secondary">
                                    10DLC:{" "}
                                    {numRow.campaignName || numRow.campaignId}
                                  </Badge>
                                ) : null}
                              </>
                            ) : null}
                            {numTags.map((tg) => (
                              <NumberTagBadge key={tg} tag={tg} size="xs" />
                            ))}
                          </div>
                          {numRow &&
                          (numRow.assignedOwnerLabel || numRow.purposeNote) ? (
                            <p className="mt-1 truncate text-[11.5px] text-muted-foreground">
                              {numRow.assignedOwnerLabel
                                ? `${numRow.assignedOwnerLabel} — `
                                : ""}
                              {numRow.purposeNote}
                            </p>
                          ) : null}
                        </div>

                        <div className="flex items-center gap-1.5">
                          {isAdmin && numRow ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setMarkTargets([numRow])}
                            >
                              <Tag className="h-3.5 w-3.5" />
                              Mark
                            </Button>
                          ) : null}
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => inspectNumber(num)}
                          >
                            Inspect
                          </Button>
                          {isAdmin ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-rose-600"
                              disabled={linkNumberMut.isPending}
                              onClick={() =>
                                linkNumberMut.mutate({
                                  phoneNumber: num,
                                  messagingProfileId: null,
                                })
                              }
                            >
                              <Unlink className="h-3.5 w-3.5" />
                              Unlink
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </Sheet>

      {/* Create Messaging Profile Modal */}
      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Telnyx Messaging Profile"
        description="Creates a new API v2 Messaging Profile directly on your Telnyx account and syncs it to the Control Center."
      >
        <div className="space-y-3.5">
          <div>
            <Label>Profile Name *</Label>
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Convoia Alerts Production"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <Label>Primary Webhook URL (optional)</Label>
              <button
                type="button"
                onClick={() => setNewWebhook(portalWebhookUrl)}
                className="text-[11.5px] font-semibold text-primary hover:underline cursor-pointer"
              >
                Use Portal Receiver
              </button>
            </div>
            <Input
              value={newWebhook}
              onChange={(e) => setNewWebhook(e.target.value)}
              placeholder="https://api.convoia.com/webhooks/telnyx"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <Label>Failover Webhook URL (optional)</Label>
              <button
                type="button"
                onClick={() => setNewFailover(portalWebhookUrl)}
                className="text-[11.5px] font-semibold text-primary hover:underline cursor-pointer"
              >
                Use Portal Receiver
              </button>
            </div>
            <Input
              value={newFailover}
              onChange={(e) => setNewFailover(e.target.value)}
              placeholder={portalWebhookUrl}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label>Whitelisted Destinations (ISO)</Label>
              <Input
                value={newDestinations}
                onChange={(e) => setNewDestinations(e.target.value)}
                placeholder="US, CA"
              />
            </div>
            <div>
              <Label>TCR Campaign ID (optional)</Label>
              <Input
                value={newTcrCampaignId}
                onChange={(e) => setNewTcrCampaignId(e.target.value)}
                placeholder="e.g. CXXXXXX"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!newName.trim() || createProfileMut.isPending}
              onClick={() => createProfileMut.mutate()}
            >
              {createProfileMut.isPending ? "Creating…" : "Create Profile"}
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Edit Messaging Profile Modal */}
      <Dialog
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="Edit Telnyx Messaging Profile"
        description={
          editTarget
            ? `Updates live Telnyx settings for ${editTarget.name} (${editTarget.profileId}).`
            : undefined
        }
      >
        <div className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <Label>Profile Name *</Label>
              <Input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                placeholder="Profile display name"
              />
            </div>
            <div>
              <Label>Profile Status</Label>
              <Select
                value={editEnabled ? "enabled" : "disabled"}
                onChange={(e) => setEditEnabled(e.target.value === "enabled")}
              >
                <option value="enabled">Enabled</option>
                <option value="disabled">Disabled</option>
              </Select>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <Label>Primary Webhook URL</Label>
              <button
                type="button"
                onClick={() => setEditWebhook(portalWebhookUrl)}
                className="text-[11.5px] font-semibold text-primary hover:underline cursor-pointer"
              >
                Use Portal Receiver
              </button>
            </div>
            <Input
              value={editWebhook}
              onChange={(e) => setEditWebhook(e.target.value)}
              placeholder="https://api.convoia.com/webhooks/telnyx"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <Label>Failover Webhook URL</Label>
              <button
                type="button"
                onClick={() => setEditFailover(portalWebhookUrl)}
                className="text-[11.5px] font-semibold text-primary hover:underline cursor-pointer"
              >
                Use Portal Receiver
              </button>
            </div>
            <Input
              value={editFailover}
              onChange={(e) => setEditFailover(e.target.value)}
              placeholder={portalWebhookUrl}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label>Whitelisted Destinations (ISO)</Label>
              <Input
                value={editDestinations}
                onChange={(e) => setEditDestinations(e.target.value)}
                placeholder="US, CA"
              />
            </div>
            <div>
              <Label>TCR Campaign ID (optional)</Label>
              <Input
                value={editTcrCampaignId}
                onChange={(e) => setEditTcrCampaignId(e.target.value)}
                placeholder="e.g. CXXXXXX"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setEditTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={
                !editTarget || !editName.trim() || updateProfileMut.isPending
              }
              onClick={() => {
                if (!editTarget) return;
                updateProfileMut.mutate({
                  profileId: editTarget.profileId,
                  name: editName.trim(),
                  enabled: editEnabled,
                  webhookUrl: editWebhook.trim() || null,
                  webhookFailoverUrl: editFailover.trim() || null,
                  whitelistedDestinations:
                    parseDestinationsInput(editDestinations),
                  tcrCampaignId: editTcrCampaignId.trim() || null,
                });
              }}
            >
              {updateProfileMut.isPending ? "Saving…" : "Save Changes"}
            </Button>
          </div>
        </div>
      </Dialog>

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

export default function MessagingProfilesPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <MessagingProfilesContent />
    </Suspense>
  );
}
