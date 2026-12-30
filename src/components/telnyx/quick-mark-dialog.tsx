"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Lock, Plus, Save, Tag } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CopyablePhone } from "@/components/telnyx/copyable-phone";
import {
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
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { Dialog } from "@/components/ui/overlays";
import { Badge } from "@/components/ui/surface";
import { cn, formatPhoneDisplay } from "@/lib/utils";
import type { TelnyxNumberRow } from "@/types/telnyx";

const NEW_PRODUCT_SENTINEL = "__new_product__";
const AUTO_PRODUCT_SENTINEL = "__auto_product__";
const UNCHANGED_SENTINEL = "__unchanged__";
const CLEAR_FIELD_SENTINEL = "__clear__";
const SET_FIELD_SENTINEL = "__set__";

function SingleQuickMarkForm({
  target,
  knownProducts,
  existingWorkspaceTags,
  onClose,
  onSuccess,
}: {
  target: TelnyxNumberRow;
  knownProducts: string[];
  existingWorkspaceTags: string[];
  onClose: () => void;
  onSuccess?: () => void;
}) {
  const queryClient = useQueryClient();

  const initialProductMode = target.productOverride?.trim()
    ? knownProducts.includes(target.productOverride.trim())
      ? target.productOverride.trim()
      : NEW_PRODUCT_SENTINEL
    : AUTO_PRODUCT_SENTINEL;

  const [productSelection, setProductSelection] =
    useState<string>(initialProductMode);
  const [customProductName, setCustomProductName] = useState<string>(
    initialProductMode === NEW_PRODUCT_SENTINEL
      ? target.productOverride?.trim() ?? ""
      : ""
  );
  const [assignedOwner, setAssignedOwner] = useState<string>(
    target.assignedOwnerLabel ?? ""
  );
  const [purposeNote, setPurposeNote] = useState<string>(
    target.purposeNote ?? ""
  );
  const [tags, setTags] = useState<string[]>(() =>
    getMergedDisplayTags(target.telnyxTags, target.customTags)
  );
  const [tagDraft, setTagDraft] = useState<string>("");
  const [usageOverride, setUsageOverride] = useState<string>(
    target.usageStatusOverride ?? "auto"
  );
  const [doNotRelease, setDoNotRelease] = useState<boolean>(
    Boolean(target.doNotRelease)
  );

  const suggestedTags = useMemo(() => {
    const presetNames = PRESET_NUMBER_TAGS.map((p) => p.tag);
    const seen = new Set(presetNames.map((t) => t.toLowerCase()));
    const extras: string[] = [];
    for (const wt of existingWorkspaceTags) {
      const lower = wt.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        extras.push(wt);
      }
    }
    return { presets: PRESET_NUMBER_TAGS, extras: extras.slice(0, 12) };
  }, [existingWorkspaceTags]);

  const toggleTag = (raw: string) => {
    const norm = normalizeTagValue(raw);
    if (!norm) return;
    setTags((prev) => {
      const exists = prev.some((t) => t.toLowerCase() === norm.toLowerCase());
      if (exists) {
        return prev.filter((t) => t.toLowerCase() !== norm.toLowerCase());
      }
      return [...prev, norm].slice(0, 15);
    });
  };

  const addDraftTags = () => {
    const parts = tagDraft
      .split(",")
      .map((p) => normalizeTagValue(p))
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
      const pendingDraft = tagDraft
        .split(",")
        .map((p) => normalizeTagValue(p))
        .filter(Boolean);
      const finalTags = [...tags];
      const seen = new Set(finalTags.map((t) => t.toLowerCase()));
      for (const p of pendingDraft) {
        if (!seen.has(p.toLowerCase())) {
          seen.add(p.toLowerCase());
          finalTags.push(p);
        }
      }

      const resolvedProductOverride =
        productSelection === AUTO_PRODUCT_SENTINEL
          ? null
          : productSelection === NEW_PRODUCT_SENTINEL
            ? customProductName.trim() || null
            : productSelection.trim() || null;

      if (
        productSelection === NEW_PRODUCT_SENTINEL &&
        !customProductName.trim()
      ) {
        throw new Error("Enter a Product / Project name or choose Auto-Detect.");
      }

      const res = await fetch(
        `/api/telnyx/numbers/${encodeURIComponent(target.phoneNumber)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            productOverride: resolvedProductOverride,
            assignedOwnerLabel: assignedOwner.trim() || null,
            purposeNote: purposeNote.trim() || null,
            customTags: finalTags.slice(0, 15),
            usageStatusOverride:
              usageOverride === "used" || usageOverride === "available"
                ? usageOverride
                : null,
            doNotRelease,
          }),
        }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to save mark");
      return json;
    },
    onSuccess: async () => {
      toast.success(
        `Saved tags, project & usage note for ${formatPhoneDisplay(target.phoneNumber)}`
      );
      await queryClient.invalidateQueries({ queryKey: ["telnyx"] });
      onSuccess?.();
      onClose();
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to save number mark");
    },
  });

  return (
    <div className="space-y-4 text-sm">
      {/* Quick Summary Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <CopyablePhone
            value={target.phoneNumber}
            className="text-sm font-bold"
          />
          <UsageStatusBadge
            status={target.usageStatus}
            override={target.usageStatusOverride}
          />
          <Badge variant="default">Current: {target.product}</Badge>
          {target.doNotRelease ? <ProtectedBadge /> : null}
        </div>
        {target.profileName ? (
          <span className="text-xs font-medium text-muted-foreground">
            Profile: {target.profileName}
          </span>
        ) : null}
      </div>

      {/* Product & Owner */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <Label>Project / Product</Label>
          <Select
            value={productSelection}
            onChange={(e) => setProductSelection(e.target.value)}
          >
            <option value={AUTO_PRODUCT_SENTINEL}>
              Auto-Detected ({target.autoProduct})
            </option>
            {knownProducts.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
            <option value={NEW_PRODUCT_SENTINEL}>
              + Create New Project / Product…
            </option>
          </Select>
          {productSelection === NEW_PRODUCT_SENTINEL ? (
            <Input
              className="mt-2"
              autoFocus
              value={customProductName}
              onChange={(e) => setCustomProductName(e.target.value)}
              placeholder="e.g. NWFace Clinic, Convoia Voice AI"
            />
          ) : null}
        </div>

        <div>
          <Label>Client / Sub-Project / Owner</Label>
          <Input
            value={assignedOwner}
            onChange={(e) => setAssignedOwner(e.target.value)}
            placeholder="e.g. NWFace Seattle, QA Team, Prod Bot"
          />
        </div>
      </div>

      {/* Usage Note */}
      <div>
        <Label>Usage Note (Where &amp; How This Number Is Used)</Label>
        <Textarea
          rows={3}
          value={purposeNote}
          onChange={(e) => setPurposeNote(e.target.value)}
          placeholder="Add manual usage note: which client, project, webhook, or forwarding flow uses this number…"
        />
      </div>

      {/* Color-Coded Tags */}
      <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <Label className="mb-0 flex items-center gap-1.5">
            <Tag className="h-3.5 w-3.5 text-primary" />
            Tags ({tags.length}/15)
          </Label>
          {tags.length > 0 ? (
            <button
              type="button"
              onClick={() => setTags([])}
              className="text-xs font-medium text-muted-foreground hover:text-rose-600 cursor-pointer"
            >
              Clear all
            </button>
          ) : null}
        </div>

        {/* Active Tags */}
        <div className="flex min-h-[32px] flex-wrap items-center gap-1.5 rounded-lg border border-border/80 bg-card px-2.5 py-2">
          {tags.length === 0 ? (
            <span className="text-xs text-muted-foreground">
              No tags applied — click presets below or type a custom tag.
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

        {/* Custom Tag Input */}
        <div className="flex gap-2">
          <Input
            value={tagDraft}
            onChange={(e) => setTagDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addDraftTags();
              }
            }}
            placeholder="Type custom tag (e.g. nwface, otp, vip) & press Enter…"
            className="h-9 text-xs"
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!tagDraft.trim()}
            onClick={addDraftTags}
          >
            <Plus className="h-3.5 w-3.5" />
            Add Tag
          </Button>
        </div>

        {/* Preset Tag Chips */}
        <div>
          <p className="mb-1.5 text-[11.5px] font-semibold text-muted-foreground">
            Quick Toggle Presets:
          </p>
          <div className="flex flex-wrap gap-1.5">
            {suggestedTags.presets.map((p) => {
              const selected = tags.some(
                (t) => t.toLowerCase() === p.tag.toLowerCase()
              );
              return (
                <button
                  key={p.tag}
                  type="button"
                  title={p.description}
                  onClick={() => toggleTag(p.tag)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-semibold transition cursor-pointer",
                    selected
                      ? "border-primary bg-primary/12 text-primary"
                      : "border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground"
                  )}
                >
                  {selected ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3 opacity-70" />}
                  {p.tag}
                </button>
              );
            })}
            {suggestedTags.extras.map((et) => {
              const selected = tags.some(
                (t) => t.toLowerCase() === et.toLowerCase()
              );
              return (
                <button
                  key={et}
                  type="button"
                  onClick={() => toggleTag(et)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-semibold transition cursor-pointer",
                    selected
                      ? "border-primary bg-primary/12 text-primary"
                      : "border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground"
                  )}
                >
                  {selected ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3 opacity-70" />}
                  {et}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Status & Release Lock */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <Label>Usage Status</Label>
          <Select
            value={usageOverride}
            onChange={(e) => setUsageOverride(e.target.value)}
          >
            <option value="auto">Auto ({target.usageStatus})</option>
            <option value="used">Pin as Used (Assigned)</option>
            <option value="available">Pin as Available (Spare Pool)</option>
          </Select>
        </div>

        <div className="flex items-end">
          <label className="flex h-10 w-full cursor-pointer items-center gap-2.5 rounded-lg border border-amber-600/35 bg-amber-500/12 px-3.5 text-[13px] font-semibold text-amber-900 dark:text-amber-200">
            <input
              type="checkbox"
              checked={doNotRelease}
              onChange={(e) => setDoNotRelease(e.target.checked)}
            />
            <Lock className="h-3.5 w-3.5" />
            Protected (Do Not Release)
          </label>
        </div>
      </div>

      {/* Footer Actions */}
      <div className="flex justify-end gap-2 border-t border-border pt-3.5">
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          disabled={saveMut.isPending}
          onClick={() => saveMut.mutate()}
        >
          <Save className="h-3.5 w-3.5" />
          {saveMut.isPending ? "Saving…" : "Save Mark & Tags"}
        </Button>
      </div>
    </div>
  );
}

function BulkQuickMarkForm({
  targets,
  knownProducts,
  existingWorkspaceTags,
  onClose,
  onSuccess,
}: {
  targets: TelnyxNumberRow[];
  knownProducts: string[];
  existingWorkspaceTags: string[];
  onClose: () => void;
  onSuccess?: () => void;
}) {
  const queryClient = useQueryClient();

  const [productAction, setProductAction] = useState<string>(UNCHANGED_SENTINEL);
  const [customProductName, setCustomProductName] = useState<string>("");

  const [ownerAction, setOwnerAction] = useState<string>(UNCHANGED_SENTINEL);
  const [assignedOwner, setAssignedOwner] = useState<string>("");

  const [noteAction, setNoteAction] = useState<string>(UNCHANGED_SENTINEL);
  const [purposeNote, setPurposeNote] = useState<string>("");

  const [addTags, setAddTags] = useState<string[]>([]);
  const [removeTags, setRemoveTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState<string>("");

  const [usageAction, setUsageAction] = useState<string>(UNCHANGED_SENTINEL);
  const [lockAction, setLockAction] = useState<string>(UNCHANGED_SENTINEL);

  const tagsOnSelectedNumbers = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of targets) {
      for (const tg of getMergedDisplayTags(r.telnyxTags, r.customTags)) {
        counts.set(tg, (counts.get(tg) ?? 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [targets]);

  const toggleAddTag = (raw: string) => {
    const norm = normalizeTagValue(raw);
    if (!norm) return;
    setRemoveTags((prev) =>
      prev.filter((t) => t.toLowerCase() !== norm.toLowerCase())
    );
    setAddTags((prev) => {
      const exists = prev.some((t) => t.toLowerCase() === norm.toLowerCase());
      return exists
        ? prev.filter((t) => t.toLowerCase() !== norm.toLowerCase())
        : [...prev, norm];
    });
  };

  const toggleRemoveTag = (raw: string) => {
    const norm = normalizeTagValue(raw);
    if (!norm) return;
    setAddTags((prev) =>
      prev.filter((t) => t.toLowerCase() !== norm.toLowerCase())
    );
    setRemoveTags((prev) => {
      const exists = prev.some((t) => t.toLowerCase() === norm.toLowerCase());
      return exists
        ? prev.filter((t) => t.toLowerCase() !== norm.toLowerCase())
        : [...prev, norm];
    });
  };

  const addDraftTags = () => {
    const parts = tagDraft
      .split(",")
      .map((p) => normalizeTagValue(p))
      .filter(Boolean);
    if (parts.length === 0) return;
    setAddTags((prev) => {
      const next = [...prev];
      const seen = new Set(next.map((t) => t.toLowerCase()));
      for (const p of parts) {
        if (!seen.has(p.toLowerCase())) {
          seen.add(p.toLowerCase());
          next.push(p);
        }
      }
      return next;
    });
    setTagDraft("");
  };

  const bulkMut = useMutation({
    mutationFn: async () => {
      const pendingDraft = tagDraft
        .split(",")
        .map((p) => normalizeTagValue(p))
        .filter(Boolean);
      const finalAddTags = [...addTags];
      const seen = new Set(finalAddTags.map((t) => t.toLowerCase()));
      for (const p of pendingDraft) {
        if (!seen.has(p.toLowerCase())) {
          seen.add(p.toLowerCase());
          finalAddTags.push(p);
        }
      }

      if (
        productAction === NEW_PRODUCT_SENTINEL &&
        !customProductName.trim()
      ) {
        throw new Error("Enter a new Product / Project name.");
      }

      const payload: Record<string, any> = {
        phoneNumbers: targets.map((t) => t.phoneNumber),
      };

      if (productAction === AUTO_PRODUCT_SENTINEL) {
        payload.clearProductOverride = true;
      } else if (productAction === NEW_PRODUCT_SENTINEL) {
        payload.productOverride = customProductName.trim();
      } else if (productAction !== UNCHANGED_SENTINEL) {
        payload.productOverride = productAction;
      }

      if (ownerAction === CLEAR_FIELD_SENTINEL) {
        payload.clearAssignedOwner = true;
      } else if (ownerAction === SET_FIELD_SENTINEL) {
        payload.assignedOwnerLabel = assignedOwner.trim() || null;
      }

      if (noteAction === CLEAR_FIELD_SENTINEL) {
        payload.clearPurposeNote = true;
      } else if (noteAction === SET_FIELD_SENTINEL) {
        payload.purposeNote = purposeNote.trim() || null;
      }

      if (finalAddTags.length > 0) payload.addTags = finalAddTags;
      if (removeTags.length > 0) payload.removeTags = removeTags;

      if (
        usageAction === "auto" ||
        usageAction === "used" ||
        usageAction === "available"
      ) {
        payload.usageStatusOverride = usageAction;
      }

      if (lockAction === "lock") payload.doNotRelease = true;
      if (lockAction === "unlock") payload.doNotRelease = false;

      const res = await fetch("/api/telnyx/numbers/bulk-mark", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Bulk mark failed");
      return json as { updatedCount: number };
    },
    onSuccess: async (out) => {
      toast.success(`Updated ${out.updatedCount} selected phone numbers!`);
      await queryClient.invalidateQueries({ queryKey: ["telnyx"] });
      onSuccess?.();
      onClose();
    },
    onError: (err: any) => {
      toast.error(err?.message || "Bulk update failed");
    },
  });

  const allPresetAndExtraTags = useMemo(() => {
    const out = PRESET_NUMBER_TAGS.map((p) => p.tag);
    const seen = new Set(out.map((t) => t.toLowerCase()));
    for (const wt of existingWorkspaceTags) {
      if (!seen.has(wt.toLowerCase())) {
        seen.add(wt.toLowerCase());
        out.push(wt);
      }
    }
    return out.slice(0, 20);
  }, [existingWorkspaceTags]);

  return (
    <div className="space-y-4 text-sm">
      {/* Selected Numbers Preview */}
      <div className="rounded-xl border border-border bg-muted/30 px-3.5 py-2.5">
        <p className="text-xs font-semibold text-foreground">
          Applying changes to {targets.length} selected phone numbers:
        </p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {targets.slice(0, 6).map((t) => (
            <Badge key={t.phoneNumber} variant="outline" className="font-mono">
              <CopyablePhone value={t.phoneNumber} iconSize="xs" />
            </Badge>
          ))}
          {targets.length > 6 ? (
            <Badge variant="secondary">+{targets.length - 6} more</Badge>
          ) : null}
        </div>
      </div>

      {/* Product & Owner */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <Label>Assign Project / Product</Label>
          <Select
            value={productAction}
            onChange={(e) => setProductAction(e.target.value)}
          >
            <option value={UNCHANGED_SENTINEL}>— Keep Current Product —</option>
            <option value={AUTO_PRODUCT_SENTINEL}>
              Reset All to Auto-Detected
            </option>
            {knownProducts.map((p) => (
              <option key={p} value={p}>
                Set to: {p}
              </option>
            ))}
            <option value={NEW_PRODUCT_SENTINEL}>
              + Create &amp; Assign New Project…
            </option>
          </Select>
          {productAction === NEW_PRODUCT_SENTINEL ? (
            <Input
              className="mt-2"
              autoFocus
              value={customProductName}
              onChange={(e) => setCustomProductName(e.target.value)}
              placeholder="New Project / Product name…"
            />
          ) : null}
        </div>

        <div>
          <Label>Client / Sub-Project / Owner</Label>
          <Select
            value={ownerAction}
            onChange={(e) => setOwnerAction(e.target.value)}
          >
            <option value={UNCHANGED_SENTINEL}>— Keep Current Owner —</option>
            <option value={SET_FIELD_SENTINEL}>Set Owner for Selected…</option>
            <option value={CLEAR_FIELD_SENTINEL}>Clear Owner on Selected</option>
          </Select>
          {ownerAction === SET_FIELD_SENTINEL ? (
            <Input
              className="mt-2"
              value={assignedOwner}
              onChange={(e) => setAssignedOwner(e.target.value)}
              placeholder="e.g. NWFace Clinic, QA Team"
            />
          ) : null}
        </div>
      </div>

      {/* Usage Note */}
      <div>
        <Label>Usage Note</Label>
        <Select
          value={noteAction}
          onChange={(e) => setNoteAction(e.target.value)}
        >
          <option value={UNCHANGED_SENTINEL}>— Keep Current Notes —</option>
          <option value={SET_FIELD_SENTINEL}>
            Set Same Usage Note on Selected…
          </option>
          <option value={CLEAR_FIELD_SENTINEL}>Clear Notes on Selected</option>
        </Select>
        {noteAction === SET_FIELD_SENTINEL ? (
          <Textarea
            className="mt-2"
            rows={2}
            value={purposeNote}
            onChange={(e) => setPurposeNote(e.target.value)}
            placeholder="Where & how these numbers are used…"
          />
        ) : null}
      </div>

      {/* Bulk Add / Remove Tags */}
      <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-3">
        <Label className="mb-0 flex items-center gap-1.5">
          <Tag className="h-3.5 w-3.5 text-primary" />
          Add Tags to Selected Numbers
        </Label>

        {addTags.length > 0 ? (
          <div className="flex flex-wrap gap-1.5 rounded-lg border border-border bg-card px-2.5 py-2">
            {addTags.map((tg) => (
              <NumberTagBadge
                key={tg}
                tag={tg}
                size="sm"
                onRemove={() => toggleAddTag(tg)}
              />
            ))}
          </div>
        ) : null}

        <div className="flex gap-2">
          <Input
            value={tagDraft}
            onChange={(e) => setTagDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addDraftTags();
              }
            }}
            placeholder="Type tag(s) to add & press Enter…"
            className="h-9 text-xs"
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!tagDraft.trim()}
            onClick={addDraftTags}
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </Button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {allPresetAndExtraTags.map((tg) => {
            const active = addTags.some(
              (a) => a.toLowerCase() === tg.toLowerCase()
            );
            return (
              <button
                key={tg}
                type="button"
                onClick={() => toggleAddTag(tg)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-semibold transition cursor-pointer",
                  active
                    ? "border-primary bg-primary/12 text-primary"
                    : "border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground"
                )}
              >
                {active ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3 opacity-70" />}
                {tg}
              </button>
            );
          })}
        </div>

        {tagsOnSelectedNumbers.length > 0 ? (
          <div className="border-t border-border/70 pt-2.5">
            <p className="mb-1.5 text-[11.5px] font-semibold text-muted-foreground">
              Click Existing Tag to Remove from Selected:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {tagsOnSelectedNumbers.map(([tg, cnt]) => {
                const markedRemove = removeTags.some(
                  (r) => r.toLowerCase() === tg.toLowerCase()
                );
                return (
                  <button
                    key={tg}
                    type="button"
                    onClick={() => toggleRemoveTag(tg)}
                    className={cn(
                      "rounded-md border px-2 py-0.5 text-xs font-semibold transition cursor-pointer",
                      markedRemove
                        ? "border-rose-600/50 bg-rose-500/15 text-rose-700 line-through dark:text-rose-300"
                        : "border-border bg-card text-foreground hover:border-rose-500/40"
                    )}
                  >
                    {tg} ({cnt})
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      {/* Bulk Usage Status & Lock */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <Label>Usage Status Override</Label>
          <Select
            value={usageAction}
            onChange={(e) => setUsageAction(e.target.value)}
          >
            <option value={UNCHANGED_SENTINEL}>— Keep Current Status —</option>
            <option value="auto">Reset All to Auto</option>
            <option value="used">Pin All as Used</option>
            <option value="available">Pin All as Available Pool</option>
          </Select>
        </div>

        <div>
          <Label>Release Protection Lock</Label>
          <Select
            value={lockAction}
            onChange={(e) => setLockAction(e.target.value)}
          >
            <option value={UNCHANGED_SENTINEL}>— Keep Current Lock —</option>
            <option value="lock">Lock All (Protected — Do Not Release)</option>
            <option value="unlock">Unlock All (Allow Release)</option>
          </Select>
        </div>
      </div>

      <div className="flex justify-end gap-2 border-t border-border pt-3.5">
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          disabled={bulkMut.isPending}
          onClick={() => bulkMut.mutate()}
        >
          <Save className="h-3.5 w-3.5" />
          {bulkMut.isPending
            ? "Applying…"
            : `Apply to ${targets.length} Numbers`}
        </Button>
      </div>
    </div>
  );
}

export function QuickMarkDialog({
  targets,
  onClose,
  knownProducts = [],
  existingWorkspaceTags = [],
  onSuccess,
}: {
  targets: TelnyxNumberRow[] | null;
  onClose: () => void;
  knownProducts?: string[];
  existingWorkspaceTags?: string[];
  onSuccess?: () => void;
}) {
  const open = Boolean(targets && targets.length > 0);
  const isBulk = Boolean(targets && targets.length > 1);
  const single = targets && targets.length === 1 ? targets[0] : null;

  const formKey = useMemo(() => {
    if (!targets || targets.length === 0) return "closed";
    return targets
      .map(
        (t) =>
          `${t.phoneDigits}:${t.product}:${t.assignedOwnerLabel ?? ""}:${t.purposeNote ?? ""}:${t.customTags.join(",")}:${t.telnyxTags.join(",")}:${t.doNotRelease}:${t.usageStatusOverride ?? "auto"}`
      )
      .join("|");
  }, [targets]);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidthClass="max-w-2xl"
      title={
        isBulk
          ? `Bulk Mark & Tag (${targets?.length ?? 0} Phone Numbers)`
          : single
            ? `Mark & Tag: ${formatPhoneDisplay(single.phoneNumber)}`
            : "Mark Phone Number"
      }
      titleContent={
        !isBulk && single ? (
          <>
            <span>Mark &amp; Tag:</span>
            <CopyablePhone value={single.phoneNumber} />
          </>
        ) : undefined
      }
      description={
        isBulk
          ? "Assign Project/Product, add or remove color-coded tags, update usage notes, or lock/unlock selected numbers in one shot."
          : "Quickly mark Project/Product, add color-coded tags, and document where & how this number is used."
      }
    >
      {single ? (
        <SingleQuickMarkForm
          key={formKey}
          target={single}
          knownProducts={knownProducts}
          existingWorkspaceTags={existingWorkspaceTags}
          onClose={onClose}
          onSuccess={onSuccess}
        />
      ) : targets && targets.length > 1 ? (
        <BulkQuickMarkForm
          key={formKey}
          targets={targets}
          knownProducts={knownProducts}
          existingWorkspaceTags={existingWorkspaceTags}
          onClose={onClose}
          onSuccess={onSuccess}
        />
      ) : null}
    </Dialog>
  );
}
