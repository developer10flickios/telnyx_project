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
    default: "bg-blue-600/10 text-blue-700 dark:text-blue-300",
    success: "bg-emerald-500/14 text-emerald-700 dark:text-emerald-300",
    warning: "bg-amber-500/16 text-amber-800 dark:text-amber-300",
    danger: "bg-rose-500/14 text-rose-700 dark:text-rose-300",
    info: "bg-sky-500/14 text-sky-800 dark:text-sky-300",
    purple: "bg-violet-500/14 text-violet-800 dark:text-violet-300",
  };

  return (
    <Card
      onClick={onClick}
      className={cn(
        "p-4 sm:p-5 transition-all",
        onClick &&
          "cursor-pointer hover:border-primary/50 hover:shadow-md"
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-muted-foreground">
            {label}
          </p>
          <p className="mt-1.5 text-2xl sm:text-[26px] font-bold tracking-tight tabular-nums text-foreground">
            {value}
          </p>
          {sublabel ? (
            <p className="mt-1.5 truncate text-[12.5px] font-medium text-muted-foreground">
              {sublabel}
            </p>
          ) : null}
        </div>
        {Icon ? (
          <div
            className={cn(
              "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
              iconTone[tone]
            )}
          >
            <Icon className="h-5 w-5" />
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
      <Lock className="h-3.5 w-3.5" />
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
