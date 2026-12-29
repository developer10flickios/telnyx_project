"use client";

import type { LucideIcon } from "lucide-react";
import { Lock } from "lucide-react";
import { Badge, Card } from "@/components/ui/surface";
import { cn } from "@/lib/utils";
import type { UsageStatus } from "@/types/telnyx";

export function KpiStatCard({
  label,
  value,
  sublabel,
  icon: Icon,
  tone = "default",
  onClick,
}: {
  label: string;
  value: string | number;
  sublabel?: string;
  icon?: LucideIcon;
  tone?: "default" | "success" | "warning" | "danger" | "info" | "purple";
  onClick?: () => void;
}) {
  const iconTone: Record<string, string> = {
    default: "bg-primary/10 text-primary",
    success:
      "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
    warning: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
    danger: "bg-rose-500/12 text-rose-600 dark:text-rose-400",
    info: "bg-sky-500/12 text-sky-600 dark:text-sky-400",
    purple: "bg-violet-500/12 text-violet-600 dark:text-violet-400",
  };

  return (
    <Card
      onClick={onClick}
      className={cn(
        "p-4 transition-all",
        onClick && "cursor-pointer hover:border-primary/40 hover:shadow-sm"
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">{label}</p>
          <p className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums text-foreground">
            {value}
          </p>
          {sublabel ? (
            <p className="mt-1 truncate text-xs text-muted-foreground">
              {sublabel}
            </p>
          ) : null}
        </div>
        {Icon ? (
          <div
            className={cn(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
              iconTone[tone]
            )}
          >
            <Icon className="h-4 w-4" />
          </div>
        ) : null}
      </div>
    </Card>
  );
}

export function UsageStatusBadge({
  status,
  override,
}: {
  status: UsageStatus;
  override?: "used" | "available" | null;
}) {
  if (status === "used") {
    return (
      <Badge variant="info">
        Used{override === "used" ? " (Pinned)" : ""}
      </Badge>
    );
  }
  if (status === "available") {
    return (
      <Badge variant="success">
        Available{override === "available" ? " (Pinned)" : ""}
      </Badge>
    );
  }
  return <Badge variant="warning">Idle 30d+</Badge>;
}

export function ProtectedBadge() {
  return (
    <Badge variant="warning" title="Protected — Locked from accidental release">
      <Lock className="h-3 w-3" />
      Protected
    </Badge>
  );
}

export function DeliveryStatusBadge({ status }: { status: string | null }) {
  const s = (status || "unknown").toLowerCase();
  if (s === "delivered" || s === "received" || s === "completed") {
    return <Badge variant="success">{s.replace(/_/g, " ")}</Badge>;
  }
  if (s === "sent" || s === "queued" || s === "sending") {
    return <Badge variant="info">{s.replace(/_/g, " ")}</Badge>;
  }
  if (
    s.includes("fail") ||
    s === "expired" ||
    s === "gw_timeout" ||
    s === "rejected"
  ) {
    return <Badge variant="danger">{s.replace(/_/g, " ")}</Badge>;
  }
  return <Badge variant="secondary">{s.replace(/_/g, " ")}</Badge>;
}

export function DirectionBadge({
  direction,
}: {
  direction: "inbound" | "outbound" | string | null;
}) {
  const isIn = String(direction || "").toLowerCase() === "inbound";
  return isIn ? (
    <Badge variant="success">Inbound</Badge>
  ) : (
    <Badge variant="info">Outbound</Badge>
  );
}
