"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  Copy,
  Download,
  Link2,
  Plus,
  ShieldCheck,
  Tag,
  Unlink,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { toast } from "sonner";
import { useInspector } from "@/components/telnyx/inspector-context";
import { QuickMarkDialog } from "@/components/telnyx/quick-mark-dialog";
import { KpiStatCard } from "@/components/telnyx/status-pills";
import {
  getMergedDisplayTags,
  NumberTagBadge,
  ProductSwitchBar,
} from "@/components/telnyx/tag-pills";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { Dialog, Sheet } from "@/components/ui/overlays";
import { Badge, Card, Skeleton } from "@/components/ui/surface";
import {
  downloadCsv,
  formatNumber,
  formatPhoneDisplay,
  formatUsd,
} from "@/lib/utils";
import type { TelnyxCampaignRow, TelnyxNumberRow } from "@/types/telnyx";

function CampaignsContent() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { inspectNumber } = useInspector();

  const [search, setSearch] = useState(() => searchParams.get("q") ?? "");
  const [statusFilter, setStatusFilter] = useState("all");
  const [productFilter, setProductFilter] = useState("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [drawerCamp, setDrawerCamp] = useState<TelnyxCampaignRow | null>(null);
  const [assignPhone, setAssignPhone] = useState("");
  const [markTargets, setMarkTargets] = useState<TelnyxNumberRow[] | null>(
    null
  );

  // Register modal state
  const [regOpen, setRegOpen] = useState(false);
  const [campaignId, setCampaignId] = useState("");
  const [campaignName, setCampaignName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [ein, setEin] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");

  const campQ = useQuery<{
    summary: any;
    campaigns: TelnyxCampaignRow[];
  }>({
    queryKey: ["telnyx", "campaigns"],
    queryFn: async () => {
      const res = await fetch("/api/telnyx/campaigns");
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to load campaigns");
      return json;
    },
  });

  const numbersQ = useQuery<{ summary?: any; rows: TelnyxNumberRow[] }>({
    queryKey: ["telnyx", "numbers"],
    queryFn: async () => {
      const res = await fetch("/api/telnyx/numbers");
      return res.json();
    },
  });

  const registerMut = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/telnyx/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          campaignId: campaignId.trim(),
          campaignName: campaignName.trim(),
          companyName: companyName.trim() || null,
          ein: ein.trim() || null,
          address: address.trim() || null,
          notes: notes.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to save campaign");
      return data;
    },
    onSuccess: async () => {
      toast.success("10DLC Campaign saved & synced!");
      setRegOpen(false);
      setCampaignId("");
      setCampaignName("");
      setCompanyName("");
      setEin("");
      setAddress("");
      setNotes("");
      await queryClient.invalidateQueries({ queryKey: ["telnyx", "campaigns"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to save"),
  });

  const linkMut = useMutation({
    mutationFn: async (params: {
      cid: string;
      phoneNumber: string;
      action: "assign" | "unassign";
    }) => {
      const res = await fetch(
        `/api/telnyx/campaigns/${encodeURIComponent(params.cid)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            phoneNumber: params.phoneNumber,
            action: params.action,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Operation failed");
      return data;
    },
    onSuccess: async (_d, vars) => {
      toast.success(
        vars.action === "assign"
          ? `Assigned ${formatPhoneDisplay(vars.phoneNumber)} to campaign`
          : `Unassigned ${formatPhoneDisplay(vars.phoneNumber)} from campaign`
      );
      setAssignPhone("");
      await queryClient.invalidateQueries({ queryKey: ["telnyx"] });
    },
    onError: (err: any) => toast.error(err?.message || "Assignment failed"),
  });

  const campaigns = useMemo(
    () => campQ.data?.campaigns ?? [],
    [campQ.data?.campaigns]
  );
  const s = campQ.data?.summary;

  const numberByE164 = useMemo(() => {
    const map = new Map<string, TelnyxNumberRow>();
    for (const n of numbersQ.data?.rows ?? []) {
      map.set(n.phoneNumber, n);
    }
    return map;
  }, [numbersQ.data?.rows]);

  const campaignProductItems = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of campaigns) {
      for (const prod of Object.keys(c.productBreakdown ?? {})) {
        counts.set(prod, (counts.get(prod) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));
  }, [campaigns]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return campaigns.filter((c) => {
      if (statusFilter === "orderable" && !c.canOrderNow) return false;
      if (statusFilter === "full" && c.availableCount > 0) return false;
      if (
        statusFilter === "active" &&
        !["ACTIVE", "MNO_PROVISIONED", "TCR_ACCEPTED", "APPROVED"].includes(
          c.status
        )
      ) {
        return false;
      }
      if (
        productFilter !== "all" &&
        !(c.productBreakdown && c.productBreakdown[productFilter] > 0)
      ) {
        return false;
      }

      if (!needle) return true;
      const assignedMeta = (c.assignedNumbers ?? [])
        .map((num) => {
          const row = numberByE164.get(num);
          if (!row) return "";
          return [
            row.product,
            row.assignedOwnerLabel,
            row.purposeNote,
            ...getMergedDisplayTags(row.telnyxTags, row.customTags),
          ]
            .filter(Boolean)
            .join(" ");
        })
        .join(" ");

      const hay = [
        c.campaignId,
        c.tcrCampaignId,
        c.campaignName,
        c.brandName,
        c.brandId,
        c.usecase,
        c.businessDetails?.companyName,
        c.businessDetails?.ein,
        ...(c.assignedNumbers ?? []),
        assignedMeta,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(needle);
    });
  }, [campaigns, search, statusFilter, productFilter, numberByE164]);

  const activeDrawerCampaign = useMemo(() => {
    if (!drawerCamp) return null;
    return (
      campaigns.find((c) => c.campaignId === drawerCamp.campaignId) ??
      drawerCamp
    );
  }, [campaigns, drawerCamp]);

  const unassignedNumbers = useMemo(() => {
    return (numbersQ.data?.rows ?? []).filter((n) => !n.campaignId);
  }, [numbersQ.data?.rows]);

  const copyId = async (id: string) => {
    await navigator.clipboard.writeText(id);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            10DLC Campaigns & Slot Capacity
          </h1>
          <p className="mt-1 text-sm font-medium text-muted-foreground">
            All US carrier 10DLC Campaign IDs, 49-number slot limits, Used vs
            Available capacity, and assigned phone numbers.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              downloadCsv(
                `telnyx-10dlc-campaigns-${new Date().toISOString().slice(0, 10)}.csv`,
                [
                  "Campaign ID",
                  "TCR ID",
                  "Campaign Name",
                  "Brand",
                  "Use Case",
                  "Status",
                  "Used Numbers",
                  "Max Capacity",
                  "Available Slots",
                  "Monthly Fee (USD)",
                  "Next Renewal Date",
                  "Can Order Now",
                  "Assigned Numbers",
                ],
                filtered.map((c) => [
                  c.campaignId,
                  c.tcrCampaignId,
                  c.campaignName,
                  c.brandName,
                  c.usecase,
                  c.status,
                  c.assignedCount,
                  c.maxCapacity,
                  c.availableCount,
                  (c.monthlyFee ?? 10).toFixed(2),
                  c.nextRenewalDate ?? "",
                  c.canOrderNow ? "YES" : "NO",
                  c.assignedNumbers.join("; "),
                ])
              )
            }
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </Button>
          <Button size="sm" onClick={() => setRegOpen(true)}>
            <Plus className="h-3.5 w-3.5" />
            Register / Track Campaign
          </Button>
        </div>
      </div>

      {/* Capacity KPI Strip */}
      {s ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          <KpiStatCard
            label="Total Campaigns"
            value={formatNumber(s.totalCampaigns)}
            sublabel={`${s.activeCampaigns} active · ${formatUsd(s.totalMonthlyFee ?? 0)}/mo`}
            icon={ShieldCheck}
          />
          <KpiStatCard
            label="Orderable Campaigns"
            value={formatNumber(s.orderableCampaigns)}
            sublabel={`${s.fullOrBlockedCampaigns} full or blocked`}
            tone="success"
          />
          <KpiStatCard
            label="Total Max Slots"
            value={formatNumber(s.totalMaxSlots)}
            sublabel="49 numbers per US campaign"
            tone="purple"
          />
          <KpiStatCard
            label="Used Number Slots"
            value={formatNumber(s.totalUsedSlots)}
            sublabel="Assigned across campaigns"
            tone="info"
          />
          <KpiStatCard
            label="Available Number Slots"
            value={formatNumber(s.totalAvailableSlots)}
            sublabel="Free capacity for new numbers"
            tone="success"
          />
        </div>
      ) : null}

      {/* Project / Product Switch Bar */}
      {campaignProductItems.length > 0 ? (
        <ProductSwitchBar
          value={productFilter}
          onChange={setProductFilter}
          products={campaignProductItems}
          totalCount={campaigns.length}
          allLabel="All Campaigns"
          label="Project"
        />
      ) : null}

      {/* Filter Row */}
      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Label>Search Campaigns & Assigned Numbers</Label>
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Campaign ID, TCR ID, Brand, Use Case, Company EIN, or +1 Phone Number…"
            />
          </div>
          <div>
            <Label>Capacity / Status Filter</Label>
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">All Campaigns</option>
              <option value="orderable">Has Available Slots (Orderable)</option>
              <option value="full">Full (49 / 49)</option>
              <option value="active">Active Status Only</option>
            </Select>
          </div>
        </div>
      </Card>

      {/* Campaigns Table */}
      {campQ.isLoading ? (
        <Skeleton className="h-80 w-full" />
      ) : (
        <Card className="overflow-hidden">
          {filtered.length === 0 ? (
            <p className="p-10 text-center text-xs text-muted-foreground">
              No 10DLC campaigns found. Click “Sync Telnyx” in the header or
              register a Campaign ID manually.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-[1080px] w-full text-left text-sm">
                <thead className="border-b border-border bg-muted/70 text-xs font-semibold uppercase tracking-wider text-foreground/80">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">
                      Campaign Name & ID
                    </th>
                    <th className="px-4 py-2.5 font-medium">
                      Brand & Use Case
                    </th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 font-medium w-56">
                      Slot Capacity (Used / 49)
                    </th>
                    <th className="px-4 py-2.5 font-medium">Available</th>
                    <th className="px-4 py-2.5 font-medium">
                      Monthly Fee & Renewal
                    </th>
                    <th className="px-4 py-2.5 font-medium">Products</th>
                    <th className="px-4 py-2.5 text-right font-medium">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filtered.map((c) => {
                    const pct = Math.min(
                      100,
                      Math.round((c.assignedCount / Math.max(1, c.maxCapacity)) * 100)
                    );
                    const barTone =
                      c.availableCount === 0
                        ? "bg-rose-500"
                        : c.availableCount <= 5
                          ? "bg-amber-500"
                          : "bg-emerald-500";
                    return (
                      <tr
                        key={c.campaignId}
                        onClick={() => setDrawerCamp(c)}
                        className="cursor-pointer hover:bg-accent/45"
                      >
                        <td className="px-4 py-3.5">
                          <div className="font-semibold text-foreground">
                            {c.campaignName}
                          </div>
                          <div
                            className="mt-1 inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-primary"
                            onClick={(e) => {
                              e.stopPropagation();
                              void copyId(c.campaignId);
                            }}
                          >
                            <span>{c.campaignId}</span>
                            {copiedId === c.campaignId ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="h-3.5 w-3.5 opacity-80" />
                            )}
                          </div>
                        </td>

                        <td className="px-4 py-3.5">
                          <div className="font-semibold">
                            {c.brandName ||
                              c.businessDetails?.companyName ||
                              "—"}
                          </div>
                          <div className="text-xs font-medium text-muted-foreground">
                            {c.usecase || "10DLC Standard"}
                            {c.tcrCampaignId ? ` · TCR: ${c.tcrCampaignId}` : ""}
                          </div>
                        </td>

                        <td className="px-4 py-3">
                          <Badge
                            variant={
                              [
                                "ACTIVE",
                                "MNO_PROVISIONED",
                                "TCR_ACCEPTED",
                                "APPROVED",
                              ].includes(c.status)
                                ? "success"
                                : "warning"
                            }
                          >
                            {c.status}
                          </Badge>
                        </td>

                        <td className="px-4 py-3.5">
                          <div className="mb-1.5 flex items-center justify-between font-mono text-xs font-semibold">
                            <span>
                              {c.assignedCount} / {c.maxCapacity} used
                            </span>
                            <span>{pct}%</span>
                          </div>
                          <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                            <div
                              className={`h-full rounded-full ${barTone}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </td>

                        <td className="px-4 py-3">
                          <Badge
                            variant={
                              c.availableCount === 0
                                ? "danger"
                                : c.availableCount <= 5
                                  ? "warning"
                                  : "success"
                            }
                          >
                            {c.availableCount} slots free
                          </Badge>
                        </td>

                        <td className="px-4 py-3">
                          <div className="font-mono font-semibold text-foreground">
                            {formatUsd(c.monthlyFee ?? 10)}/mo
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {c.nextRenewalDate
                              ? `Renews ${c.nextRenewalDate}`
                              : c.autoRenewal
                                ? "Auto-renew ON"
                                : "Manual renew"}
                          </div>
                        </td>

                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            {Object.entries(c.productBreakdown).length > 0 ? (
                              Object.entries(c.productBreakdown).map(
                                ([prod, cnt]) => (
                                  <Badge key={prod} variant="outline">
                                    {prod}: {cnt}
                                  </Badge>
                                )
                              )
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </div>
                        </td>

                        <td
                          className="px-4 py-3 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setDrawerCamp(c)}
                          >
                            View Numbers ({c.assignedCount})
                          </Button>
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

      {/* Campaign Assigned Numbers Drawer */}
      <Sheet
        open={Boolean(activeDrawerCampaign)}
        onClose={() => setDrawerCamp(null)}
        title={
          activeDrawerCampaign
            ? `${activeDrawerCampaign.campaignName}`
            : "Campaign Details"
        }
        subtitle={
          activeDrawerCampaign
            ? `Campaign ID: ${activeDrawerCampaign.campaignId} · ${activeDrawerCampaign.assignedCount}/${activeDrawerCampaign.maxCapacity} used (${activeDrawerCampaign.availableCount} available)`
            : ""
        }
        widthClass="max-w-2xl"
      >
        {activeDrawerCampaign ? (
          <div className="space-y-5 text-xs">
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-muted/20 p-3.5 sm:grid-cols-3">
              <div>
                <p className="text-muted-foreground">Campaign ID</p>
                <p className="mt-0.5 font-mono font-semibold">
                  {activeDrawerCampaign.campaignId}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">Status</p>
                <p className="mt-0.5 font-semibold">
                  {activeDrawerCampaign.status}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">Capacity</p>
                <p className="mt-0.5 font-mono font-semibold">
                  {activeDrawerCampaign.assignedCount} used /{" "}
                  {activeDrawerCampaign.availableCount} free
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">Monthly Recurring Fee</p>
                <p className="mt-0.5 font-mono font-semibold">
                  {formatUsd(activeDrawerCampaign.monthlyFee ?? 10)}/mo
                  {activeDrawerCampaign.nextRenewalDate
                    ? ` (renews ${activeDrawerCampaign.nextRenewalDate})`
                    : ""}
                </p>
              </div>
              {activeDrawerCampaign.businessDetails?.companyName ? (
                <div>
                  <p className="text-muted-foreground">Company</p>
                  <p className="mt-0.5">
                    {activeDrawerCampaign.businessDetails.companyName}
                  </p>
                </div>
              ) : null}
              {activeDrawerCampaign.businessDetails?.ein ? (
                <div>
                  <p className="text-muted-foreground">EIN</p>
                  <p className="mt-0.5 font-mono">
                    {activeDrawerCampaign.businessDetails.ein}
                  </p>
                </div>
              ) : null}
            </div>

            {/* Assign Unassigned Number */}
            {activeDrawerCampaign.availableCount > 0 &&
            unassignedNumbers.length > 0 ? (
              <div className="rounded-xl border border-border p-3.5">
                <Label>Assign Unassigned Phone Number to This Campaign</Label>
                <div className="flex gap-2">
                  <Select
                    value={assignPhone}
                    onChange={(e) => setAssignPhone(e.target.value)}
                  >
                    <option value="">Select owned number…</option>
                    {unassignedNumbers.map((n) => (
                      <option key={n.phoneNumber} value={n.phoneNumber}>
                        {formatPhoneDisplay(n.phoneNumber)} — {n.product}
                      </option>
                    ))}
                  </Select>
                  <Button
                    size="sm"
                    disabled={!assignPhone || linkMut.isPending}
                    onClick={() =>
                      linkMut.mutate({
                        cid: activeDrawerCampaign.campaignId,
                        phoneNumber: assignPhone,
                        action: "assign",
                      })
                    }
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    Assign
                  </Button>
                </div>
              </div>
            ) : null}

            {/* Assigned Numbers List */}
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Assigned Phone Numbers ({activeDrawerCampaign.assignedNumbers.length})
              </h3>
              {activeDrawerCampaign.assignedNumbers.length === 0 ? (
                <p className="rounded-xl border border-border bg-muted/20 p-6 text-center text-muted-foreground">
                  No phone numbers assigned to this campaign yet.
                </p>
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border">
                  {activeDrawerCampaign.assignedNumbers.map((num) => {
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
                            <button
                              type="button"
                              onClick={() => inspectNumber(num)}
                              className="font-mono font-semibold text-primary hover:underline cursor-pointer"
                            >
                              {formatPhoneDisplay(num)}
                            </button>
                            {numRow ? (
                              <Badge variant="outline">{numRow.product}</Badge>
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
                          {numRow ? (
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
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-rose-600"
                            disabled={linkMut.isPending}
                            onClick={() =>
                              linkMut.mutate({
                                cid: activeDrawerCampaign.campaignId,
                                phoneNumber: num,
                                action: "unassign",
                              })
                            }
                          >
                            <Unlink className="h-3.5 w-3.5" />
                            Unassign
                          </Button>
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

      {/* Register / Track Campaign Modal */}
      <Dialog
        open={regOpen}
        onClose={() => setRegOpen(false)}
        title="Register / Track 10DLC Campaign"
        description="Save business registration details or register a Telnyx 10DLC Campaign ID in the Control Center."
      >
        <div className="space-y-3.5">
          <div>
            <Label>Telnyx Campaign ID *</Label>
            <Input
              value={campaignId}
              onChange={(e) => setCampaignId(e.target.value)}
              placeholder="e.g. C4A92B1F-xxxx or CAMxxxxxxxx"
            />
          </div>
          <div>
            <Label>Campaign Display Name *</Label>
            <Input
              value={campaignName}
              onChange={(e) => setCampaignName(e.target.value)}
              placeholder="e.g. Convoia Transactional Alerts #3"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label>Company Legal Name</Label>
              <Input
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Convoia Inc."
              />
            </div>
            <div>
              <Label>EIN</Label>
              <Input
                value={ein}
                onChange={(e) => setEin(e.target.value)}
                placeholder="12-3456789"
              />
            </div>
          </div>
          <div>
            <Label>Registered Address</Label>
            <Input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Street, City, State, ZIP"
            />
          </div>
          <div>
            <Label>Notes</Label>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional carrier registration notes…"
              rows={2}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setRegOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={
                !campaignId.trim() ||
                !campaignName.trim() ||
                registerMut.isPending
              }
              onClick={() => registerMut.mutate()}
            >
              {registerMut.isPending ? "Saving…" : "Save Campaign"}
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

export default function CampaignsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <CampaignsContent />
    </Suspense>
  );
}
