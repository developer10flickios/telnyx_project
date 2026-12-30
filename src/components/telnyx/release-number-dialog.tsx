"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Sparkles, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CopyablePhone } from "@/components/telnyx/copyable-phone";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/form-controls";
import { Dialog } from "@/components/ui/overlays";
import { formatPhoneDisplay, formatRelativeAge, formatUsd } from "@/lib/utils";
import type { TelnyxNumberRow } from "@/types/telnyx";

function buildSuggestedReleaseReason(numbers: TelnyxNumberRow[] | null): string {
  if (!numbers?.length) return "";
  if (numbers.length === 1) {
    const n = numbers[0];
    const head =
      !n.product || n.product === "Unassigned"
        ? "Unassigned"
        : `Unused ${n.product} number`;
    const configParts: string[] = [];
    if (!n.messagingProfileId) configParts.push("no profile");
    else if (n.profileName) configParts.push(`profile ${n.profileName}`);
    if (!n.campaignId) configParts.push("no 10DLC");
    const hasFwd = Boolean(n.voiceForwardingEnabled && n.voiceForwardsTo);
    const hasConn = Boolean(n.connectionId || n.connectionName);
    if (!hasFwd && !hasConn) configParts.push("no voice/forwarding");
    else if (hasFwd && n.voiceForwardsTo) {
      configParts.push(`CF -> ${n.voiceForwardsTo}`);
    }

    const totalSms = (n.outboundCountTotal ?? 0) + (n.inboundCountTotal ?? 0);
    const smsText =
      totalSms === 0
        ? "0 SMS"
        : n.outboundCountTotal === 0
          ? "0 outbound SMS"
          : `${totalSms} SMS`;
    const callText =
      (n.callCountTotal ?? 0) === 0
        ? "0 calls"
        : n.activityBucket === "idle_30d_plus"
          ? "idle 30+ days"
          : `${n.callCountTotal} calls`;
    const mrc = formatUsd(n.monthlyCost ?? 1);
    const configStr =
      configParts.length > 0 ? ` — ${configParts.join(", ")}` : "";
    return `${head}${configStr}; ${smsText} & ${callText} (${mrc}/mo).`;
  }

  const totalMrc = numbers.reduce((acc, n) => acc + (n.monthlyCost ?? 1), 0);
  const products = [...new Set(numbers.map((n) => n.product || "Unassigned"))];
  const prodLabel =
    products.length === 1 && products[0] === "Unassigned"
      ? "Unassigned numbers"
      : `Unused numbers (${products.join(", ")})`;
  return `${prodLabel} — no active traffic; released ${numbers.length} lines (${formatUsd(totalMrc)}/mo total).`;
}

export function ReleaseNumberDialog({
  numbers,
  onClose,
  onSuccess,
}: {
  numbers: TelnyxNumberRow[] | null;
  onClose: () => void;
  onSuccess?: () => void;
}) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const [token, setToken] = useState("");

  const suggestedReason = useMemo(
    () => buildSuggestedReleaseReason(numbers),
    [numbers]
  );

  const riskWarnings = useMemo(() => {
    if (!numbers?.length) return [];
    const list: Array<{ phone: string; warnings: string[] }> = [];
    for (const n of numbers) {
      const w: string[] = [];
      if (
        n.activityBucket === "used_24h" ||
        n.activityBucket === "used_7d" ||
        n.activityBucket === "used_30d"
      ) {
        w.push(`Recent traffic (${formatRelativeAge(n.lastUsedAt)})`);
      }
      if (n.voiceForwardingEnabled && n.voiceForwardsTo) {
        w.push(`Call forwarding active → ${formatPhoneDisplay(n.voiceForwardsTo)}`);
      }
      if (n.product && n.product !== "Unassigned") {
        w.push(`Routed to ${n.product}`);
      }
      if (n.assignedOwnerLabel || n.purposeNote) {
        w.push(
          `Assigned note: ${[n.assignedOwnerLabel, n.purposeNote]
            .filter(Boolean)
            .join(" — ")}`
        );
      }
      if (w.length > 0) list.push({ phone: n.phoneNumber, warnings: w });
    }
    return list;
  }, [numbers]);

  const releaseMut = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/telnyx/numbers/release", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phoneNumbers: (numbers ?? []).map((n) => n.phoneNumber),
          reason: reason.trim(),
          confirmToken: token.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Release failed");
      return data;
    },
    onSuccess: async (data) => {
      const results: Array<{
        phoneNumber: string;
        success: boolean;
        error?: string;
      }> = Array.isArray(data?.results) ? data.results : [];
      const okCount = results.filter((r) => r.success).length;
      const failed = results.filter((r) => !r.success);
      if (okCount > 0) {
        toast.success(
          `Released ${okCount} number(s) and archived snapshot in Released History.`
        );
      }
      if (failed.length > 0) {
        const detail = failed[0]?.error ? `: ${failed[0].error}` : ".";
        toast.error(
          `${failed.length} number(s) could not be released${detail}`
        );
      }
      await queryClient.invalidateQueries({ queryKey: ["telnyx"] });
      if (okCount > 0) {
        setReason("");
        setToken("");
        onSuccess?.();
        onClose();
      }
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to release number(s)");
    },
  });

  const canSubmit =
    Boolean(numbers?.length) &&
    reason.trim().length >= 3 &&
    token.trim() === "RELEASE" &&
    !releaseMut.isPending;

  return (
    <Dialog
      open={Boolean(numbers?.length)}
      onClose={() => !releaseMut.isPending && onClose()}
      title={`Release ${numbers?.length ?? 0} Phone Number(s) from Telnyx?`}
      description="This unassigns each number from its 10DLC campaign, permanently deletes it from your Telnyx account, and saves a full snapshot to Released History."
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-4">
        {riskWarnings.length > 0 ? (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
            <p className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Active Routing / Traffic Warning ({riskWarnings.length})
            </p>
            <ul className="mt-1.5 max-h-32 list-disc space-y-1 overflow-y-auto pl-4">
              {riskWarnings.map((rw) => (
                <li key={rw.phone}>
                  <CopyablePhone
                    value={rw.phone}
                    iconSize="xs"
                    className="font-semibold"
                  />
                  : {rw.warnings.join("; ")}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="max-h-32 overflow-y-auto rounded-lg border border-border bg-muted/40 p-2.5 font-mono text-xs">
          {(numbers ?? []).map((n) => (
            <div
              key={n.phoneNumber}
              className="flex flex-wrap items-center gap-1.5 py-0.5"
            >
              <CopyablePhone value={n.phoneNumber} iconSize="xs" />
              <span>— {n.product}</span>
            </div>
          ))}
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <Label className="mb-0">Audit Reason *</Label>
            {suggestedReason ? (
              <button
                type="button"
                onClick={() => setReason(suggestedReason)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline cursor-pointer"
              >
                <Sparkles className="h-3 w-3" />
                Auto-fill clear reason
              </button>
            ) : null}
          </div>
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={
              suggestedReason ||
              "e.g. Unassigned — no profile, no 10DLC, no voice/forwarding; 0 SMS & 0 calls ($1.00/mo)."
            }
          />
        </div>

        <div>
          <Label>
            Type <span className="font-mono font-bold text-foreground">RELEASE</span> to
            confirm *
          </Label>
          <Input
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="RELEASE"
            autoComplete="off"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button
            variant="outline"
            disabled={releaseMut.isPending}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={!canSubmit}
            onClick={() => releaseMut.mutate()}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {releaseMut.isPending
              ? "Releasing…"
              : `Release ${numbers?.length ?? 0}`}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
