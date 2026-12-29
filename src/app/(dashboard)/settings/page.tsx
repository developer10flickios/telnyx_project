"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Plus, RefreshCw, Save, Trash2, Waypoints } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Skeleton,
} from "@/components/ui/surface";
import { formatDateTime, formatNumber, formatUsd } from "@/lib/utils";
import type { ProductClassificationRule } from "@/types/telnyx";

export default function SettingsPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"rules" | "sync" | "audit">("rules");

  // Rules draft state (falls back to loaded settings until edited)
  const [rulesDraft, setRulesDraft] = useState<
    ProductClassificationRule[] | null
  >(null);

  const settingsQ = useQuery({
    queryKey: ["telnyx", "settings"],
    queryFn: async () => {
      const res = await fetch("/api/telnyx/settings");
      if (!res.ok) throw new Error("Failed to load settings");
      return res.json();
    },
  });

  const rules: ProductClassificationRule[] =
    rulesDraft ?? settingsQ.data?.productRules ?? [];
  const setRules = (
    updater:
      | ProductClassificationRule[]
      | ((prev: ProductClassificationRule[]) => ProductClassificationRule[])
  ) => {
    const next = typeof updater === "function" ? updater(rules) : updater;
    setRulesDraft(next);
  };

  const saveRulesMut = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/telnyx/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productRules: rules }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to save rules");
      return data;
    },
    onSuccess: async () => {
      toast.success("Product classification rules saved!");
      await queryClient.invalidateQueries({ queryKey: ["telnyx"] });
    },
    onError: (err: any) => toast.error(err?.message || "Save failed"),
  });

  const syncMut = useMutation({
    mutationFn: async (mode: "quick" | "full") => {
      const res = await fetch("/api/telnyx/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Sync failed");
      return data;
    },
    onSuccess: async () => {
      toast.success("Telnyx sync finished!");
      await queryClient.invalidateQueries({ queryKey: ["telnyx"] });
    },
    onError: (err: any) => toast.error(err?.message || "Sync failed"),
  });

  const webhookUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/api/webhooks/telnyx`
      : "/api/webhooks/telnyx";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Rules, Sync & Webhook Settings
          </h1>
          <p className="mt-1 text-sm font-medium text-muted-foreground">
            Configure automatic Convoia product classification rules, run deep
            MDR/CDR syncs, and review recent admin audit history.
          </p>
        </div>

        <Link
          href="/messaging-profiles"
          className="inline-flex items-center gap-2 self-start rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground shadow-2xs transition hover:border-primary/40 hover:bg-accent sm:self-auto"
        >
          <Waypoints className="h-4 w-4 text-primary" />
          <span>Manage Messaging Profiles</span>
          <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
        </Link>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-border bg-card p-1.5">
        {(
          [
            { id: "rules", label: "Product Mapping Rules" },
            { id: "sync", label: "Sync Engine & Webhook" },
            { id: "audit", label: "Recent Audit Snapshot" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-lg px-3.5 py-2 text-[13.5px] font-semibold cursor-pointer ${
              tab === t.id
                ? "bg-primary text-primary-foreground shadow-xs"
                : "text-muted-foreground hover:bg-accent hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {settingsQ.isLoading ? (
        <Skeleton className="h-72 w-full" />
      ) : tab === "rules" ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Automatic Product Classification Rules</CardTitle>
              <CardDescription>
                Evaluated in priority order (lowest number first) to classify
                every Telnyx number, Messaging Profile, SMS, and call by Convoia
                product.
              </CardDescription>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setRules((prev) => [
                    ...prev,
                    {
                      id: `rule-${Date.now()}`,
                      productName: "New Product",
                      matchField: "webhook_url",
                      pattern: "",
                      priority: (prev.length + 1) * 10,
                      enabled: true,
                    },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" />
                Add Rule
              </Button>
              <Button
                size="sm"
                disabled={saveRulesMut.isPending}
                onClick={() => saveRulesMut.mutate()}
              >
                <Save className="h-3.5 w-3.5" />
                Save Rules
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {rules.map((r, idx) => (
              <div
                key={r.id}
                className="grid grid-cols-1 items-end gap-3 rounded-xl border border-border p-3 sm:grid-cols-12"
              >
                <div className="sm:col-span-3">
                  <Label>Product Name</Label>
                  <Input
                    value={r.productName}
                    onChange={(e) => {
                      const next = [...rules];
                      next[idx] = { ...r, productName: e.target.value };
                      setRules(next);
                    }}
                  />
                </div>
                <div className="sm:col-span-3">
                  <Label>Match Field</Label>
                  <Select
                    value={r.matchField}
                    onChange={(e) => {
                      const next = [...rules];
                      next[idx] = {
                        ...r,
                        matchField: e.target.value as any,
                      };
                      setRules(next);
                    }}
                  >
                    <option value="webhook_url">Webhook URL contains</option>
                    <option value="profile_name">Profile Name contains</option>
                    <option value="connection_name">
                      Voice / SIP Connection Name contains
                    </option>
                    <option value="tag">Telnyx Tag contains</option>
                    <option value="customer_reference">
                      Customer Reference contains
                    </option>
                  </Select>
                </div>
                <div className="sm:col-span-4">
                  <Label>Substring Pattern</Label>
                  <Input
                    value={r.pattern}
                    onChange={(e) => {
                      const next = [...rules];
                      next[idx] = { ...r, pattern: e.target.value };
                      setRules(next);
                    }}
                    placeholder="e.g. review-api.convoia.com"
                  />
                </div>
                <div className="sm:col-span-1">
                  <Label>Priority</Label>
                  <Input
                    type="number"
                    value={r.priority}
                    onChange={(e) => {
                      const next = [...rules];
                      next[idx] = {
                        ...r,
                        priority: Number(e.target.value) || 10,
                      };
                      setRules(next);
                    }}
                  />
                </div>
                <div className="sm:col-span-1 flex justify-end">
                  <Button
                    size="icon"
                    variant="ghost"
                    className="text-rose-600"
                    onClick={() =>
                      setRules((prev) => prev.filter((_, i) => i !== idx))
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : tab === "sync" ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Telnyx API & MongoDB Archive Status</CardTitle>
              <CardDescription>
                Database `/telnyx-portal` stores synced MDRs, 10-day message
                texts, and CDRs permanently.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="flex items-center justify-between rounded-lg border border-border p-3">
                <span>Telnyx API v2 Connection</span>
                {settingsQ.data?.telnyxConnected ? (
                  <Badge variant="success">
                    Connected · Balance{" "}
                    {formatUsd(settingsQ.data?.balance?.balance ?? 0)}
                  </Badge>
                ) : (
                  <Badge variant="warning">Check TELNYX_API_KEY</Badge>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {Object.entries(
                  settingsQ.data?.syncStatus?.counts ?? {}
                ).map(([k, v]) => (
                  <div
                    key={k}
                    className="rounded-lg border border-border bg-muted/20 p-3"
                  >
                    <p className="capitalize text-muted-foreground">
                      {k.replace(/([A-Z])/g, " $1")}
                    </p>
                    <p className="mt-1 font-mono text-lg font-semibold">
                      {formatNumber(Number(v))}
                    </p>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  size="sm"
                  disabled={syncMut.isPending}
                  onClick={() => syncMut.mutate("quick")}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${syncMut.isPending ? "animate-spin" : ""}`}
                  />
                  Run Quick Sync
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={syncMut.isPending}
                  onClick={() => syncMut.mutate("full")}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${syncMut.isPending ? "animate-spin" : ""}`}
                  />
                  Run Full 30-Day Deep Sync
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Optional Real-Time Webhook Receiver</CardTitle>
              <CardDescription>
                Add this endpoint as a webhook or failover URL on any Telnyx
                Messaging Profile to stream real-time SMS bodies & events.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="rounded-lg border border-border bg-muted/40 p-3 font-mono">
                {webhookUrl}
              </div>
              <p className="text-muted-foreground">
                Supports `message.received`, `message.sent`,
                `message.finalized`, and duplicate retry tracking without
                touching existing production app databases.
              </p>
              <Link
                href="/messaging-profiles"
                className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
              >
                <span>Open Messaging Profiles to attach webhook URL</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </CardContent>
          </Card>
        </div>
      ) : (
        <Card className="overflow-hidden">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Recent Admin Audit Trail</CardTitle>
              <CardDescription>
                Quick snapshot of recent actions. Open Accounts & Activity Audit
                for per-account scorecards, IP/device tracking, and full filters.
              </CardDescription>
            </div>
            <Link
              href="/audit-logs"
              className="text-xs font-medium text-primary hover:underline"
            >
              Open Full Activity Audit →
            </Link>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-muted/70 text-xs font-semibold uppercase tracking-wider text-foreground/80">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Timestamp</th>
                  <th className="px-4 py-2.5 font-medium">Admin</th>
                  <th className="px-4 py-2.5 font-medium">Action</th>
                  <th className="px-4 py-2.5 font-medium">Target</th>
                  <th className="px-4 py-2.5 font-medium">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(settingsQ.data?.auditLogs ?? []).map((a: any) => (
                  <tr key={a.id}>
                    <td className="whitespace-nowrap px-4 py-3">
                      {formatDateTime(a.createdAt)}
                    </td>
                    <td className="px-4 py-3">{a.actorEmail}</td>
                    <td className="px-4 py-3 font-mono font-medium">
                      {a.action}
                    </td>
                    <td className="px-4 py-3 font-mono">
                      {a.targetId || a.targetType}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {a.reason || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
