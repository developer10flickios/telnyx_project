"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Lock, Plus, RefreshCw, Save, Trash2 } from "lucide-react";
import { useSession } from "next-auth/react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CopyablePhone } from "@/components/telnyx/copyable-phone";
import { ReleaseNumberDialog } from "@/components/telnyx/release-number-dialog";
import {
  DeliveryStatusBadge,
  DirectionBadge,
  ProtectedBadge,
  UsageStatusBadge,
} from "@/components/telnyx/status-pills";
import {
  getMergedDisplayTags,
  normalizeTagValue,
  NumberTagBadge,
  PRESET_NUMBER_TAGS,
} from "@/components/telnyx/tag-pills";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { Sheet } from "@/components/ui/overlays";
import { Badge, Skeleton } from "@/components/ui/surface";
import {
  formatDateTime,
  formatDurationSec,
  formatPhoneDisplay,
  formatRelativeAge,
  formatUsd,
} from "@/lib/utils";
import type {
  TelnyxCallRow,
  TelnyxCampaignRow,
  TelnyxMessageRow,
  TelnyxNumberRow,
  TelnyxProfileRow,
} from "@/types/telnyx";

const PROTECTED_TAG_TOKENS = new Set(["protected", "do-not-release", "locked"]);

function hasProtectedTagToken(list?: string[] | null): boolean {
  return (list ?? []).some((t) =>
    PROTECTED_TAG_TOKENS.has(String(t).trim().toLowerCase())
  );
}

function NumberGovernanceForm({
  phoneNumber,
  row,
  profiles,
  campaigns,
  isAdmin,
  onRequestRelease,
}: {
  phoneNumber: string;
  row: TelnyxNumberRow | null;
  profiles: TelnyxProfileRow[];
  campaigns: TelnyxCampaignRow[];
  isAdmin: boolean;
  onRequestRelease: () => void;
}) {
  const queryClient = useQueryClient();

  const [usageOverride, setUsageOverride] = useState<string>(
    row?.usageStatusOverride ?? "auto"
  );
  const [doNotRelease, setDoNotRelease] = useState(
    Boolean(row?.doNotRelease)
  );
  const [assignedOwner, setAssignedOwner] = useState(
    row?.assignedOwnerLabel ?? ""
  );
  const [productOverride, setProductOverride] = useState(
    row?.productOverride ?? ""
  );
  const [purposeNote, setPurposeNote] = useState(row?.purposeNote ?? "");
  const [tags, setTags] = useState<string[]>(() =>
    getMergedDisplayTags(row?.telnyxTags, row?.customTags)
  );
  const [tagDraft, setTagDraft] = useState("");
  const [profileId, setProfileId] = useState(row?.messagingProfileId ?? "");
  const [campaignId, setCampaignId] = useState(row?.campaignId ?? "");
  const [voiceEnabled, setVoiceEnabled] = useState(
    Boolean(row?.voiceForwardingEnabled)
  );
  const [voiceForwardsTo, setVoiceForwardsTo] = useState(
    row?.voiceForwardsTo ?? ""
  );
  const [cnamEnabled, setCnamEnabled] = useState(
    Boolean(row?.cnamListingEnabled)
  );
  const [cnamDetails, setCnamDetails] = useState(
    row?.cnamListingDetails ?? ""
  );

  const toggleTag = (raw: string) => {
    const norm = normalizeTagValue(raw);
    if (!norm) return;
    setTags((prev) => {
      const exists = prev.some((t) => t.toLowerCase() === norm.toLowerCase());
      return exists
        ? prev.filter((t) => t.toLowerCase() !== norm.toLowerCase())
        : [...prev, norm].slice(0, 15);
    });
  };

  const addDraftTag = () => {
    const parts = tagDraft
      .split(",")
      .map((t) => normalizeTagValue(t))
      .filter(Boolean);
    if (parts.length === 0) return;
    setTags((prev) => {
      const next = [...prev];
      const seen = new Set(next.map((t) => t.toLowerCase()));
      for (const p of parts) {
        if (!seen.has(p.toLowerCase())) {
          seen.add(p.toLowerCase());
          next.push(p);
        }
      }
      return next.slice(0, 15);
    });
    setTagDraft("");
  };

  const saveMut = useMutation({
    mutationFn: async () => {
      const pending = tagDraft
        .split(",")
        .map((t) => normalizeTagValue(t))
        .filter(Boolean);
      const customTags = [...tags];
      const seen = new Set(customTags.map((t) => t.toLowerCase()));
      for (const p of pending) {
        if (!seen.has(p.toLowerCase())) {
          seen.add(p.toLowerCase());
          customTags.push(p);
        }
      }
      const res = await fetch(
        `/api/telnyx/numbers/${encodeURIComponent(phoneNumber)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            usageStatusOverride:
              usageOverride === "used" || usageOverride === "available"
                ? usageOverride
                : null,
            doNotRelease,
            assignedOwnerLabel: assignedOwner.trim() || null,
            productOverride: productOverride.trim() || null,
            purposeNote: purposeNote.trim() || null,
            customTags,
            messagingProfileId: profileId || null,
            campaignId: campaignId || null,
            voiceForwardingEnabled: voiceEnabled,
            voiceForwardsTo: voiceForwardsTo.trim() || null,
            cnamListingEnabled: cnamEnabled,
            cnamListingDetails: cnamDetails.trim() || null,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to save settings");
      return data;
    },
    onSuccess: async () => {
      toast.success("Number settings saved & synced with Telnyx");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["telnyx", "numbers"] }),
        queryClient.invalidateQueries({
          queryKey: ["telnyx", "number-details", phoneNumber],
        }),
        queryClient.invalidateQueries({ queryKey: ["telnyx", "campaigns"] }),
        queryClient.invalidateQueries({ queryKey: ["telnyx", "overview"] }),
        queryClient.invalidateQueries({ queryKey: ["telnyx", "billing"] }),
      ]);
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to update number");
    },
  });

  return (
    <section className="rounded-xl border border-border bg-muted/20 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[13px] font-bold uppercase tracking-wider text-foreground">
            Governance, Routing & Call Forwarding
          </h3>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            Update usage status, lock against accidental release, link 10DLC
            campaign / profile, or configure voice forwarding.
          </p>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-amber-600/35 bg-amber-500/12 px-3.5 py-2 text-[13px] font-semibold text-amber-900 dark:text-amber-200">
          <input
            type="checkbox"
            checked={doNotRelease}
            onChange={(e) => setDoNotRelease(e.target.checked)}
          />
          Protected (Do Not Release)
        </label>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <Label>Usage Status</Label>
          <Select
            value={usageOverride}
            onChange={(e) => setUsageOverride(e.target.value)}
          >
            <option value="auto">Auto ({row?.usageStatus || "smart"})</option>
            <option value="used">Pin as Used (Assigned)</option>
            <option value="available">Pin as Available (Spare Pool)</option>
          </Select>
        </div>

        <div>
          <Label>Assigned Owner / Project</Label>
          <Input
            value={assignedOwner}
            onChange={(e) => setAssignedOwner(e.target.value)}
            placeholder="e.g. Convoia Chat Prod, QA Team"
          />
        </div>

        <div>
          <Label>Product Override</Label>
          <Input
            value={productOverride}
            onChange={(e) => setProductOverride(e.target.value)}
            placeholder={
              row?.autoProduct
                ? `Auto: ${row.autoProduct}`
                : "Leave blank for auto"
            }
          />
        </div>

        <div>
          <Label>Messaging Profile</Label>
          <Select
            value={profileId}
            onChange={(e) => setProfileId(e.target.value)}
          >
            <option value="">— Unassigned (No Profile) —</option>
            {profiles.map((p) => (
              <option key={p.profileId} value={p.profileId}>
                {p.name} ({p.autoProduct})
              </option>
            ))}
          </Select>
        </div>

        <div>
          <Label>10DLC Campaign</Label>
          <Select
            value={campaignId}
            onChange={(e) => setCampaignId(e.target.value)}
          >
            <option value="">— Unassigned (No Campaign) —</option>
            {campaigns.map((c) => (
              <option key={c.campaignId} value={c.campaignId}>
                {c.campaignName} ({c.assignedCount}/{c.maxCapacity}) —{" "}
                {c.campaignId}
              </option>
            ))}
          </Select>
        </div>

        <div>
          <Label className="flex items-center justify-between">
            <span>Voice Call Forwarding</span>
            <input
              type="checkbox"
              checked={voiceEnabled}
              onChange={(e) => setVoiceEnabled(e.target.checked)}
              title="Enable call forwarding"
            />
          </Label>
          <Input
            value={voiceForwardsTo}
            disabled={!voiceEnabled}
            onChange={(e) => setVoiceForwardsTo(e.target.value)}
            placeholder="+1 (206) 555-0199"
          />
        </div>

        <div className="sm:col-span-2">
          <Label>Purpose / Usage Note</Label>
          <Input
            value={purposeNote}
            onChange={(e) => setPurposeNote(e.target.value)}
            placeholder="Where and how this number is used…"
          />
        </div>

        <div className="sm:col-span-3 space-y-2 rounded-lg border border-border/80 bg-card/70 p-3">
          <Label className="mb-0">Tags (Presets &amp; Custom)</Label>
          <div className="flex flex-wrap items-center gap-1.5">
            {tags.length === 0 ? (
              <span className="text-xs text-muted-foreground">
                No tags yet — pick a preset or type below.
              </span>
            ) : (
              tags.map((tg) => (
                <NumberTagBadge
                  key={tg}
                  tag={tg}
                  size="sm"
                  onRemove={() => toggleTag(tg)}
                />
              ))
            )}
          </div>
          <div className="flex gap-2">
            <Input
              value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addDraftTag();
                }
              }}
              placeholder="Add custom tag & press Enter…"
              className="h-9 text-xs"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!tagDraft.trim()}
              onClick={addDraftTag}
            >
              <Plus className="h-3.5 w-3.5" />
              Add
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {PRESET_NUMBER_TAGS.map((p) => {
              const active = tags.some(
                (t) => t.toLowerCase() === p.tag.toLowerCase()
              );
              return (
                <button
                  key={p.tag}
                  type="button"
                  title={p.description}
                  onClick={() => toggleTag(p.tag)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11.5px] font-semibold transition cursor-pointer ${
                    active
                      ? "border-primary bg-primary/12 text-primary"
                      : "border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground"
                  }`}
                >
                  {active ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3 opacity-70" />}
                  {p.tag}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <Label className="flex items-center justify-between">
            <span>CNAM Caller ID ($0.40/mo)</span>
            <input
              type="checkbox"
              checked={cnamEnabled}
              onChange={(e) => setCnamEnabled(e.target.checked)}
              title="Enable outbound Caller ID Name listing ($0.40/mo)"
            />
          </Label>
          <Input
            value={cnamDetails}
            disabled={!cnamEnabled}
            maxLength={15}
            onChange={(e) => setCnamDetails(e.target.value)}
            placeholder="CONVOIA AI (max 15 chars)"
          />
        </div>
      </div>

      {row?.webhookUrl ? (
        <p className="mt-2.5 truncate font-mono text-[11px] text-muted-foreground">
          Active Webhook: {row.webhookUrl}
        </p>
      ) : null}

      {(() => {
        const savedProtected =
          Boolean(row?.doNotRelease) ||
          hasProtectedTagToken(row?.telnyxTags) ||
          hasProtectedTagToken(row?.customTags);
        const draftProtected = doNotRelease || hasProtectedTagToken(tags);
        const isReleaseLocked = savedProtected || draftProtected;
        const needsSaveToUnlock = savedProtected && !draftProtected;

        return (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              {row && isAdmin ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isReleaseLocked || saveMut.isPending}
                  title={
                    needsSaveToUnlock
                      ? "Click 'Save & Sync Telnyx' first to persist unlocking before releasing"
                      : isReleaseLocked
                        ? "Protected number — uncheck 'Protected (Do Not Release)' and click Save & Sync Telnyx first"
                        : "Unassign 10DLC campaign, release number from Telnyx, and archive snapshot"
                  }
                  onClick={onRequestRelease}
                  className={
                    isReleaseLocked
                      ? "border-amber-500/40 bg-amber-500/8 text-amber-800 dark:text-amber-300"
                      : "border-rose-500/40 bg-rose-500/8 text-rose-600 hover:border-rose-600 hover:bg-rose-600 hover:text-white dark:border-rose-400/40 dark:bg-rose-500/12 dark:text-rose-300 dark:hover:border-rose-500 dark:hover:bg-rose-600 dark:hover:text-white"
                  }
                >
                  {isReleaseLocked ? (
                    <Lock className="h-3.5 w-3.5" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  {needsSaveToUnlock
                    ? "Save First to Unlock Release"
                    : isReleaseLocked
                      ? "Protected (Unlock to Release)"
                      : "Release Number"}
                </Button>
              ) : null}
            </div>

            {isAdmin ? (
              <Button
                size="sm"
                disabled={saveMut.isPending}
                onClick={() => saveMut.mutate()}
              >
                <Save className="h-3.5 w-3.5" />
                {saveMut.isPending
                  ? "Saving & Syncing…"
                  : "Save & Sync Telnyx"}
              </Button>
            ) : null}
          </div>
        );
      })()}
    </section>
  );
}

export function NumberDetailSheet({
  phoneNumber,
  onClose,
  onInspectMessage,
}: {
  phoneNumber: string | null;
  onClose: () => void;
  onInspectMessage: (uuid: string) => void;
}) {
  const { data: session } = useSession();
  const isAdmin = session?.user?.role !== "VIEWER";
  const [tab, setTab] = useState<"sms" | "calls">("sms");
  const [smsDir, setSmsDir] = useState<"all" | "inbound" | "outbound">("all");
  const [releasePhone, setReleasePhone] = useState<string | null>(null);

  const detailsQ = useQuery<{
    row: TelnyxNumberRow | null;
    messages: TelnyxMessageRow[];
    calls: TelnyxCallRow[];
  }>({
    queryKey: ["telnyx", "number-details", phoneNumber],
    queryFn: async () => {
      const res = await fetch(
        `/api/telnyx/numbers/${encodeURIComponent(phoneNumber!)}`
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to load number");
      return data;
    },
    enabled: Boolean(phoneNumber?.trim()),
  });

  const profilesQ = useQuery<{ profiles: TelnyxProfileRow[] }>({
    queryKey: ["telnyx", "profiles"],
    queryFn: async () => {
      const res = await fetch("/api/telnyx/profiles");
      return res.json();
    },
    enabled: Boolean(phoneNumber),
  });

  const campaignsQ = useQuery<{ campaigns: TelnyxCampaignRow[] }>({
    queryKey: ["telnyx", "campaigns"],
    queryFn: async () => {
      const res = await fetch("/api/telnyx/campaigns");
      return res.json();
    },
    enabled: Boolean(phoneNumber),
  });

  const row = detailsQ.data?.row ?? null;
  const messages = useMemo(
    () => detailsQ.data?.messages ?? [],
    [detailsQ.data?.messages]
  );
  const calls = detailsQ.data?.calls ?? [];

  const filteredMessages = useMemo(() => {
    if (smsDir === "all") return messages;
    return messages.filter((m) => m.direction === smsDir);
  }, [messages, smsDir]);

  const formKey = row
    ? `${row.phoneDigits}:${row.usageStatusOverride ?? "auto"}:${row.doNotRelease}:${row.messagingProfileId ?? ""}:${row.campaignId ?? ""}:${row.voiceForwardsTo ?? ""}:${row.cnamListingEnabled}:${row.cnamListingDetails ?? ""}:${row.assignedOwnerLabel ?? ""}:${row.purposeNote ?? ""}:${row.customTags.join(",")}:${row.telnyxTags.join(",")}`
    : phoneNumber ?? "empty";

  return (
    <>
      <Sheet
        open={Boolean(phoneNumber)}
        onClose={() => {
          setReleasePhone(null);
          onClose();
        }}
      title={
        phoneNumber
          ? `Phone Number: ${formatPhoneDisplay(phoneNumber)}`
          : "Phone Number Details"
      }
      titleContent={
        phoneNumber ? (
          <>
            <span>Phone Number:</span>
            <CopyablePhone value={phoneNumber} />
          </>
        ) : undefined
      }
      subtitle={
        row
          ? `${row.product} · ${row.phoneNumberType || "local"} · ${row.status || "active"}`
          : phoneNumber ?? ""
      }
      widthClass="max-w-4xl"
    >
      {detailsQ.isLoading && !row ? (
        <div className="space-y-4">
          <Skeleton className="h-10 w-2/3" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : (
        <div className="space-y-6 text-sm">
          {row ? (
            <div className="flex flex-wrap items-center gap-2">
              <UsageStatusBadge
                status={row.usageStatus}
                override={row.usageStatusOverride}
              />
              <Badge variant="default">Product: {row.product}</Badge>
              {row.doNotRelease ? <ProtectedBadge /> : null}
              {row.campaignId ? (
                <Badge variant="purple">Campaign: {row.campaignId}</Badge>
              ) : null}
              <Badge variant="outline">
                Fixed MRC: {formatUsd(row.monthlyCost ?? 1)}/mo (DID{" "}
                {formatUsd(row.costBreakdown?.baseDidMrc ?? 1)}
                {(row.costBreakdown?.smsMrc ?? 0) > 0
                  ? ` + SMS ${formatUsd(row.costBreakdown.smsMrc)}`
                  : ""}
                {(row.costBreakdown?.callForwardingMrc ?? 0) > 0
                  ? ` + CF ${formatUsd(row.costBreakdown.callForwardingMrc)}`
                  : ""}
                {(row.costBreakdown?.cnamMrc ?? 0) > 0
                  ? ` + CNAM ${formatUsd(row.costBreakdown.cnamMrc)}`
                  : ""}
                )
              </Badge>
              <Badge variant="secondary">
                30d Usage: {row.outboundCount30d} out · {row.inboundCount30d} in ·{" "}
                {row.callCount30d} calls ({formatUsd(row.cost30d, 3)})
              </Badge>
              {getMergedDisplayTags(row.telnyxTags, row.customTags).map((tg) => (
                <NumberTagBadge key={tg} tag={tg} size="sm" />
              ))}
            </div>
          ) : null}

          {row && (row.purposeNote || row.assignedOwnerLabel) ? (
            <div className="rounded-xl border border-primary/25 bg-primary/[0.04] px-3.5 py-2.5 text-xs">
              {row.assignedOwnerLabel ? (
                <span className="mr-2 font-bold text-foreground">
                  [{row.assignedOwnerLabel}]
                </span>
              ) : null}
              <span className="text-foreground/90">
                {row.purposeNote || "Assigned owner recorded."}
              </span>
            </div>
          ) : null}

          {row ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-emerald-600/25 bg-emerald-500/8 p-3.5">
                <div className="flex items-center justify-between text-xs font-bold uppercase text-emerald-800 dark:text-emerald-300">
                  <span>Last Inbound SMS</span>
                  <span>
                    {row.lastInbound?.at
                      ? formatRelativeAge(row.lastInbound.at)
                      : "Never"}
                  </span>
                </div>
                <p className="mt-1 text-[13.5px] font-semibold">
                  {row.lastInbound?.at
                    ? formatDateTime(row.lastInbound.at)
                    : "No inbound recorded"}
                </p>
                {row.lastInbound?.from ? (
                  <div className="mt-0.5 flex items-center gap-1 font-mono text-xs font-medium text-muted-foreground">
                    <span>From:</span>
                    <CopyablePhone value={row.lastInbound.from} iconSize="xs" />
                  </div>
                ) : null}
                {row.lastInbound?.text ? (
                  <p className="mt-2 line-clamp-2 rounded-lg border border-border/60 bg-card px-2.5 py-1.5 text-[13px]">
                    “{row.lastInbound.text}”
                  </p>
                ) : null}
              </div>

              <div className="rounded-xl border border-sky-600/25 bg-sky-500/8 p-3.5">
                <div className="flex items-center justify-between text-xs font-bold uppercase text-sky-900 dark:text-sky-300">
                  <span>Last Outbound SMS</span>
                  <span>
                    {row.lastOutbound?.at
                      ? formatRelativeAge(row.lastOutbound.at)
                      : "Never"}
                  </span>
                </div>
                <p className="mt-1 text-[13.5px] font-semibold">
                  {row.lastOutbound?.at
                    ? formatDateTime(row.lastOutbound.at)
                    : "No outbound recorded"}
                </p>
                {row.lastOutbound?.to ? (
                  <div className="mt-0.5 flex items-center gap-1 font-mono text-xs font-medium text-muted-foreground">
                    <span>To:</span>
                    <CopyablePhone value={row.lastOutbound.to} iconSize="xs" />
                  </div>
                ) : null}
                {row.lastOutbound?.text ? (
                  <p className="mt-2 line-clamp-2 rounded-lg border border-border/60 bg-card px-2.5 py-1.5 text-[13px]">
                    “{row.lastOutbound.text}”
                  </p>
                ) : null}
              </div>

              <div className="rounded-xl border border-violet-600/25 bg-violet-500/8 p-3.5">
                <div className="flex items-center justify-between text-xs font-bold uppercase text-violet-900 dark:text-violet-300">
                  <span>Voice & Forwarding</span>
                  <span>
                    {row.lastVoice?.at
                      ? formatRelativeAge(row.lastVoice.at)
                      : "No calls"}
                  </span>
                </div>
                <div className="mt-1 text-[13.5px] font-semibold">
                  {row.voiceForwardingEnabled && row.voiceForwardsTo ? (
                    <span className="inline-flex flex-wrap items-center gap-1">
                      <span>Forwards →</span>
                      <CopyablePhone
                        value={row.voiceForwardsTo}
                        iconSize="xs"
                      />
                    </span>
                  ) : (
                    "Call forwarding disabled"
                  )}
                </div>
                <p className="mt-0.5 text-xs font-medium text-muted-foreground">
                  Last call:{" "}
                  {row.lastVoice?.at
                    ? formatDateTime(row.lastVoice.at)
                    : "None in window"}
                </p>
              </div>
            </div>
          ) : null}

          {phoneNumber ? (
            <NumberGovernanceForm
              key={formKey}
              phoneNumber={phoneNumber}
              row={row}
              profiles={profilesQ.data?.profiles ?? []}
              campaigns={campaignsQ.data?.campaigns ?? []}
              isAdmin={isAdmin}
              onRequestRelease={() => setReleasePhone(phoneNumber)}
            />
          ) : null}

          <section>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant={tab === "sms" ? "default" : "outline"}
                  onClick={() => setTab("sms")}
                >
                  SMS History ({messages.length})
                </Button>
                <Button
                  size="sm"
                  variant={tab === "calls" ? "default" : "outline"}
                  onClick={() => setTab("calls")}
                >
                  Voice Calls ({calls.length})
                </Button>
              </div>

              <Button
                size="sm"
                variant="outline"
                disabled={detailsQ.isFetching}
                onClick={() => void detailsQ.refetch()}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${detailsQ.isFetching ? "animate-spin" : ""}`}
                />
                Refresh Live
              </Button>
            </div>

            {tab === "sms" ? (
              <div className="space-y-3">
                <div className="flex items-center gap-1.5">
                  {(["all", "inbound", "outbound"] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setSmsDir(d)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize cursor-pointer ${
                        smsDir === d
                          ? "bg-foreground text-background"
                          : "bg-muted text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>

                {filteredMessages.length === 0 ? (
                  <div className="rounded-xl border border-border bg-muted/20 py-8 text-center text-xs text-muted-foreground">
                    No {smsDir === "all" ? "" : `${smsDir} `}SMS messages found
                    for this number.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredMessages.map((m) => (
                      <div
                        key={m.messageUuid}
                        className="rounded-xl border border-border bg-card p-3.5 text-sm"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <DirectionBadge direction={m.direction} />
                            <DeliveryStatusBadge status={m.deliveryStatus} />
                            <span className="font-semibold">
                              {formatDateTime(m.sentAt)}
                            </span>
                            <span className="text-xs font-medium text-muted-foreground">
                              ({formatRelativeAge(m.sentAt)})
                            </span>
                          </div>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => onInspectMessage(m.messageUuid)}
                          >
                            Inspect JSON
                          </Button>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-xs font-medium text-muted-foreground">
                          <span>From:</span>
                          <CopyablePhone value={m.from} iconSize="xs" />
                          <span>→ To:</span>
                          <CopyablePhone value={m.to} iconSize="xs" />
                          <span>
                            {m.carrier ? `· ${m.carrier} ` : ""}
                            {`· ${m.parts} seg · ${formatUsd(m.cost, 4)}`}
                          </span>
                        </div>
                        <div className="mt-2 rounded-lg bg-muted/50 px-3.5 py-2.5 text-sm">
                          {m.text ? (
                            <p className="whitespace-pre-wrap break-words text-foreground">
                              {m.text}
                            </p>
                          ) : (
                            <p className="italic text-muted-foreground">
                              Message text unavailable (
                              {m.textStatus.replace(/_/g, " ")})
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : calls.length === 0 ? (
              <div className="rounded-xl border border-border bg-muted/20 py-8 text-center text-xs text-muted-foreground">
                No voice calls recorded for this number.
              </div>
            ) : (
              <div className="space-y-2.5">
                {calls.map((c) => (
                  <div
                    key={c.callRecordId}
                    className="rounded-xl border border-border bg-card p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <DirectionBadge direction={c.direction} />
                        <Badge variant="purple">{c.recordType}</Badge>
                        <span className="font-medium">
                          {formatDateTime(c.startedAt)}
                        </span>
                      </div>
                      <span className="font-mono text-muted-foreground">
                        Duration: {formatDurationSec(c.durationSec)} ·{" "}
                        {formatUsd(c.cost, 4)} · {c.status}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                      <span>From:</span>
                      <CopyablePhone value={c.from} iconSize="xs" />
                      <span>→ To:</span>
                      <CopyablePhone value={c.to} iconSize="xs" />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
      </Sheet>

      <ReleaseNumberDialog
        numbers={
          releasePhone && releasePhone === phoneNumber && row ? [row] : null
        }
        onClose={() => setReleasePhone(null)}
        onSuccess={() => {
          setReleasePhone(null);
          onClose();
        }}
      />
    </>
  );
}
