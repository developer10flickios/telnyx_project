"use client";

import { useQuery } from "@tanstack/react-query";
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { CopyablePhone } from "@/components/telnyx/copyable-phone";
import {
  DeliveryStatusBadge,
  DirectionBadge,
} from "@/components/telnyx/status-pills";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/overlays";
import { Badge, Skeleton } from "@/components/ui/surface";
import { formatDateTime, formatUsd } from "@/lib/utils";

export function MessageInspectorSheet({
  messageId,
  onClose,
}: {
  messageId: string | null;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const q = useQuery({
    queryKey: ["telnyx", "message-inspect", messageId],
    queryFn: async () => {
      const res = await fetch(
        `/api/telnyx/messages/${encodeURIComponent(messageId!)}`
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Message not found");
      return data;
    },
    enabled: Boolean(messageId?.trim()),
  });

  const archived = q.data?.archived;
  const payload = q.data?.payload;

  const handleCopy = async () => {
    if (!payload) return;
    await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <Sheet
      open={Boolean(messageId)}
      onClose={onClose}
      title="Telnyx Message Inspector"
      subtitle={messageId ?? ""}
      widthClass="max-w-2xl"
    >
      {q.isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-44 w-full" />
          <Skeleton className="h-56 w-full" />
        </div>
      ) : q.isError ? (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-700 dark:text-rose-300">
          <p className="font-semibold">{(q.error as Error)?.message}</p>
          <p className="mt-1 text-xs opacity-90">
            Telnyx retains live `/v2/messages/:id` payloads for ~10 days after
            creation. Older messages appear once synced via MDRs.
          </p>
        </div>
      ) : q.data ? (
        <div className="space-y-5 text-sm">
          {q.data.note ? (
            <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-[13.5px] font-medium text-sky-900 dark:text-sky-200">
              {q.data.note}
            </div>
          ) : null}

          {archived ? (
            <div className="rounded-xl border border-border bg-muted/35 p-4 space-y-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <DirectionBadge direction={archived.direction} />
                <DeliveryStatusBadge status={archived.deliveryStatus} />
                <Badge variant="outline">{archived.messageType || "SMS"}</Badge>
                {archived.parts ? (
                  <Badge variant="secondary">
                    {archived.parts} segment{archived.parts === 1 ? "" : "s"}
                  </Badge>
                ) : null}
                <Badge variant="secondary">
                  Cost: {formatUsd(archived.cost, 4)}
                </Badge>
              </div>

              <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-semibold text-muted-foreground">From</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-foreground">
                    <CopyablePhone value={archived.from} />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold text-muted-foreground">To</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-foreground">
                    <CopyablePhone value={archived.to} />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold text-muted-foreground">Sent / Received At</dt>
                  <dd className="mt-0.5 font-medium">{formatDateTime(archived.sentAt)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold text-muted-foreground">Carrier / Encoding</dt>
                  <dd className="mt-0.5 font-medium">
                    {[archived.carrier, archived.encoding]
                      .filter(Boolean)
                      .join(" · ") || "—"}
                  </dd>
                </div>
                {archived.messagingProfileId ? (
                  <div className="sm:col-span-2">
                    <dt className="text-xs font-semibold text-muted-foreground">Messaging Profile ID</dt>
                    <dd className="mt-0.5 font-mono text-[13px] font-medium">
                      {archived.messagingProfileId}
                    </dd>
                  </div>
                ) : null}
                {archived.errorCode || archived.errorDetail ? (
                  <div className="sm:col-span-2 rounded-lg border border-rose-500/25 bg-rose-500/10 p-2.5 text-rose-700 dark:text-rose-300">
                    <dt className="font-semibold">
                      Carrier / Delivery Error
                      {archived.errorCode ? ` (${archived.errorCode})` : ""}
                    </dt>
                    <dd className="mt-0.5">
                      {archived.errorTitle || archived.errorDetail || "Failed"}
                    </dd>
                  </div>
                ) : null}
              </dl>

              <div>
                <p className="mb-1.5 text-xs font-semibold text-muted-foreground">
                  Message Text Body
                </p>
                <div className="rounded-lg border border-border bg-card p-3.5 text-sm">
                  {archived.text ? (
                    <p className="whitespace-pre-wrap break-words">
                      {archived.text}
                    </p>
                  ) : (
                    <p className="italic text-muted-foreground">
                      Message text unavailable ({archived.textStatus.replace(/_/g, " ")}).
                    </p>
                  )}
                </div>
              </div>
            </div>
          ) : null}

          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Raw Telnyx Payload
              </p>
              <Button size="sm" variant="outline" onClick={() => void handleCopy()}>
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy JSON
                  </>
                )}
              </Button>
            </div>
            <pre className="max-h-96 overflow-auto rounded-xl border border-border bg-muted/40 p-3.5 font-mono text-xs">
              {JSON.stringify(payload, null, 2)}
            </pre>
          </div>
        </div>
      ) : null}
    </Sheet>
  );
}
