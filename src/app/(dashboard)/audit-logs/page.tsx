"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  KeyRound,
  ShieldAlert,
  UserCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
  CopyablePhone,
  isSinglePhoneNumber,
} from "@/components/telnyx/copyable-phone";
import { KpiStatCard } from "@/components/telnyx/status-pills";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { Dialog, Sheet } from "@/components/ui/overlays";
import {
  Badge,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Skeleton,
} from "@/components/ui/surface";
import {
  downloadCsv,
  formatDateTime,
  formatNumber,
  formatRelativeAge,
} from "@/lib/utils";

const PRESETS = [
  { id: "24h", label: "24h" },
  { id: "7d", label: "7 Days" },
  { id: "30d", label: "30 Days" },
  { id: "90d", label: "90 Days" },
  { id: "365d", label: "1 Year" },
  { id: "custom", label: "Custom" },
];

interface AccountSummaryRow {
  id: string;
  email: string;
  name: string;
  role: "ADMIN" | "VIEWER";
  isActive: boolean;
  lastLoginAt: string | null;
  lastLoginIp: string | null;
  lastActiveAt: string | null;
  createdByEmail: string | null;
  createdAt: string;
  stats: {
    totalEvents: number;
    loginCount: number;
    mutationCount: number;
    exportCount: number;
    inspectionCount: number;
    lastActivitySummary: string | null;
    lastAction: string | null;
  };
}

interface AuditLogEntry {
  id: string;
  actorId: string | null;
  actorEmail: string;
  actorName: string | null;
  actorRole: string;
  category: string;
  action: string;
  summary: string;
  status: "success" | "failed";
  targetType: string;
  targetId: string | null;
  reason: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

function CategoryBadge({ category }: { category: string }) {
  const map: Record<
    string,
    "default" | "info" | "success" | "warning" | "purple" | "secondary"
  > = {
    auth: "purple",
    numbers: "info",
    campaigns: "default",
    sms: "success",
    billing: "success",
    sync: "warning",
    export: "warning",
    inspection: "secondary",
    accounts: "purple",
    profiles: "info",
    settings: "secondary",
  };
  return (
    <Badge variant={map[category] ?? "secondary"} className="capitalize">
      {category}
    </Badge>
  );
}

export default function AccountsAndAuditLogsPage() {
  const queryClient = useQueryClient();

  const [preset, setPreset] = useState("30d");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [actorFilter, setActorFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);

  const [selectedLog, setSelectedLog] = useState<AuditLogEntry | null>(null);

  // Add account modal
  const [addOpen, setAddOpen] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [newName, setNewName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<"ADMIN" | "VIEWER">("ADMIN");

  // Edit / Password reset modal
  const [editAcc, setEditAcc] = useState<AccountSummaryRow | null>(null);
  const [resetPwd, setResetPwd] = useState("");

  const accountsQ = useQuery<{ accounts: AccountSummaryRow[] }>({
    queryKey: ["telnyx", "accounts"],
    queryFn: async () => {
      const res = await fetch("/api/telnyx/accounts");
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to load accounts");
      return json;
    },
  });

  const auditQ = useQuery({
    queryKey: [
      "telnyx",
      "audit",
      preset,
      from,
      to,
      actorFilter,
      categoryFilter,
      statusFilter,
      q,
      page,
    ],
    queryFn: async () => {
      const sp = new URLSearchParams({
        preset,
        actor: actorFilter,
        category: categoryFilter,
        status: statusFilter,
        page: String(page),
        pageSize: "40",
      });
      if (preset === "custom" && from && to) {
        sp.set("from", from);
        sp.set("to", to);
      }
      if (q.trim()) sp.set("q", q.trim());
      const res = await fetch(`/api/telnyx/audit?${sp.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to load audit logs");
      return json;
    },
    enabled: preset !== "custom" || Boolean(from && to),
  });

  const createAccMut = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/telnyx/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: newEmail.trim(),
          name: newName.trim(),
          password: newPassword,
          role: newRole,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to create account");
      return json;
    },
    onSuccess: async () => {
      toast.success(`Created account ${newEmail.trim()}`);
      setAddOpen(false);
      setNewEmail("");
      setNewName("");
      setNewPassword("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["telnyx", "accounts"] }),
        queryClient.invalidateQueries({ queryKey: ["telnyx", "audit"] }),
      ]);
    },
    onError: (err: any) => toast.error(err?.message || "Failed to add account"),
  });

  const updateAccMut = useMutation({
    mutationFn: async (payload: {
      email: string;
      isActive?: boolean;
      role?: "ADMIN" | "VIEWER";
      newPassword?: string;
    }) => {
      const res = await fetch("/api/telnyx/accounts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to update account");
      return json;
    },
    onSuccess: async () => {
      toast.success("Account updated & logged to audit trail");
      setEditAcc(null);
      setResetPwd("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["telnyx", "accounts"] }),
        queryClient.invalidateQueries({ queryKey: ["telnyx", "audit"] }),
      ]);
    },
    onError: (err: any) => toast.error(err?.message || "Update failed"),
  });

  const accounts = accountsQ.data?.accounts ?? [];
  const d = auditQ.data;
  const logs: AuditLogEntry[] = d?.logs ?? [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Accounts & Activity Audit
          </h1>
          <p className="mt-1 text-sm font-medium text-muted-foreground">
            Manage team accounts and track every sign-in, configuration edit,
            number buy/release, campaign change, inspection, and CSV export per
            account.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {logs.length > 0 ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                downloadCsv(
                  `telnyx-account-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`,
                  [
                    "Timestamp",
                    "Account Email",
                    "Account Name",
                    "Role",
                    "Category",
                    "Action",
                    "Status",
                    "Summary",
                    "Target Type",
                    "Target ID",
                    "Reason",
                    "IP Address",
                  ],
                  logs.map((l) => [
                    l.createdAt,
                    l.actorEmail,
                    l.actorName,
                    l.actorRole,
                    l.category,
                    l.action,
                    l.status,
                    l.summary,
                    l.targetType,
                    l.targetId,
                    l.reason,
                    l.ipAddress,
                  ])
                )
              }
            >
              <Download className="h-3.5 w-3.5" />
              Export Audit CSV
            </Button>
          ) : null}
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <UserPlus className="h-3.5 w-3.5" />
            Add Account
          </Button>
        </div>
      </div>

      {/* Top Summary KPIs */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiStatCard
          label="Team Accounts"
          value={formatNumber(accounts.length)}
          sublabel={`${accounts.filter((a) => a.isActive).length} active accounts`}
          icon={Users}
        />
        <KpiStatCard
          label="Audited Activities"
          value={formatNumber(d?.summary?.totalEvents ?? 0)}
          sublabel="Matching current filters"
          icon={ClipboardList}
          tone="info"
        />
        <KpiStatCard
          label="Active Actors in Window"
          value={formatNumber(d?.summary?.activeAccountsCount ?? 0)}
          sublabel="Distinct accounts with activity"
          icon={UserCheck}
          tone="success"
        />
        <KpiStatCard
          label="Failed / Blocked Events"
          value={formatNumber(d?.summary?.failedEvents ?? 0)}
          sublabel="Failed logins or blocked actions"
          icon={ShieldAlert}
          tone={(d?.summary?.failedEvents ?? 0) > 0 ? "danger" : "success"}
        />
      </div>

      {/* Per-Account Scorecard Cards */}
      <div>
        <div className="mb-2.5 flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Portal Accounts — Click Any Account to Filter Its Activity
          </h2>
          {actorFilter !== "all" ? (
            <button
              type="button"
              onClick={() => {
                setActorFilter("all");
                setPage(1);
              }}
              className="text-xs font-medium text-primary hover:underline cursor-pointer"
            >
              Show All Accounts
            </button>
          ) : null}
        </div>

        {accountsQ.isLoading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Skeleton className="h-36" />
            <Skeleton className="h-36" />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {accounts.map((acc) => {
              const selected = actorFilter === acc.email;
              return (
                <Card
                  key={acc.id}
                  onClick={() => {
                    setActorFilter(selected ? "all" : acc.email);
                    setPage(1);
                  }}
                  className={`cursor-pointer p-4 transition-all ${
                    selected
                      ? "border-primary ring-2 ring-primary/20"
                      : "hover:border-primary/40"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-base font-bold text-foreground">
                          {acc.name}
                        </p>
                        <Badge
                          variant={acc.isActive ? "success" : "danger"}
                        >
                          {acc.isActive ? "Active" : "Disabled"}
                        </Badge>
                        <Badge variant="outline">{acc.role}</Badge>
                      </div>
                      <p className="mt-0.5 truncate font-mono text-[13.5px] font-semibold text-primary">
                        {acc.email}
                      </p>
                    </div>

                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditAcc(acc);
                      }}
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      Manage
                    </Button>
                  </div>

                  <div className="mt-3 grid grid-cols-4 gap-2 rounded-lg bg-muted/60 p-2.5 text-center text-xs">
                    <div>
                      <p className="font-mono text-sm font-bold text-foreground">
                        {acc.stats.totalEvents}
                      </p>
                      <p className="font-medium text-muted-foreground">Total</p>
                    </div>
                    <div>
                      <p className="font-mono text-sm font-bold text-violet-700 dark:text-violet-300">
                        {acc.stats.loginCount}
                      </p>
                      <p className="font-medium text-muted-foreground">Logins</p>
                    </div>
                    <div>
                      <p className="font-mono text-sm font-bold text-sky-700 dark:text-sky-300">
                        {acc.stats.mutationCount}
                      </p>
                      <p className="font-medium text-muted-foreground">Changes</p>
                    </div>
                    <div>
                      <p className="font-mono text-sm font-bold text-amber-700 dark:text-amber-300">
                        {acc.stats.exportCount}
                      </p>
                      <p className="font-medium text-muted-foreground">Exports</p>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                    <span>
                      Last Login:{" "}
                      <strong className="text-foreground">
                        {acc.lastLoginAt
                          ? formatRelativeAge(acc.lastLoginAt)
                          : "Never"}
                      </strong>
                      {acc.lastLoginIp ? ` (${acc.lastLoginIp})` : ""}
                    </span>
                    <span>
                      Active:{" "}
                      {acc.lastActiveAt
                        ? formatRelativeAge(acc.lastActiveAt)
                        : "—"}
                    </span>
                  </div>
                  {acc.stats.lastActivitySummary ? (
                    <p className="mt-1.5 truncate text-[11px] text-muted-foreground">
                      Latest: {acc.stats.lastActivitySummary}
                    </p>
                  ) : null}
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Filters Toolbar */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-border bg-muted/30 p-1">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setPreset(p.id);
                  setPage(1);
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  preset === p.id
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {preset === "custom" ? (
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="w-44"
            />
            <span className="text-xs text-muted-foreground">to</span>
            <Input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="w-44"
            />
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <Label>Search Activity / Phone / Target / IP</Label>
            <Input
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Search summary, email, +1 phone, campaign ID, IP address…"
            />
          </div>

          <div>
            <Label>Account (Who)</Label>
            <Select
              value={actorFilter}
              onChange={(e) => {
                setActorFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All Accounts</option>
              {accounts.map((a) => (
                <option key={a.email} value={a.email}>
                  {a.email} ({a.name})
                </option>
              ))}
            </Select>
          </div>

          <div>
            <Label>Activity Category</Label>
            <Select
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All Activities</option>
              <option value="mutations_only">All Changes & Actions Only</option>
              <option value="auth">Logins & Sign-Outs</option>
              <option value="numbers">Phone Numbers (Buy/Edit/Release)</option>
              <option value="campaigns">10DLC Campaigns</option>
              <option value="billing">
                Billing, Invoices & Cost Optimizer
              </option>
              <option value="sms">SMS & Test Sends</option>
              <option value="sync">Telnyx Sync & Hydration</option>
              <option value="export">CSV Exports</option>
              <option value="inspection">Number / Message Inspections</option>
              <option value="accounts">Account Management</option>
              <option value="profiles">Profiles & Settings</option>
            </Select>
          </div>

          <div>
            <Label>Outcome</Label>
            <Select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All Outcomes</option>
              <option value="success">Success</option>
              <option value="failed">Failed / Blocked</option>
            </Select>
          </div>
        </div>
      </Card>

      {/* Audit Logs Table */}
      {auditQ.isLoading ? (
        <Skeleton className="h-96 w-full" />
      ) : (
        <Card className="overflow-hidden">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>
                Activity Audit Log ({formatNumber(d?.pagination?.total ?? 0)})
              </CardTitle>
              <CardDescription>
                Click any row to inspect IP address, browser User-Agent, and
                exact change payload.
              </CardDescription>
            </div>
            {d?.pagination ? (
              <div className="flex items-center gap-2 text-xs">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </Button>
                <span>
                  Page {d.pagination.page} of {d.pagination.totalPages}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page >= d.pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            ) : null}
          </CardHeader>

          {logs.length === 0 ? (
            <p className="p-10 text-center text-xs text-muted-foreground">
              No audit events match the selected filters.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-[1080px] w-full text-left text-sm">
                <thead className="border-b border-border bg-muted/70 text-xs font-semibold uppercase tracking-wider text-foreground/80">
                  <tr>
                    <th className="px-4 py-3 font-semibold">When</th>
                    <th className="px-4 py-3 font-semibold">Account (Who)</th>
                    <th className="px-4 py-3 font-semibold">Category</th>
                    <th className="px-4 py-3 font-semibold">
                      Activity Summary (What)
                    </th>
                    <th className="px-4 py-3 font-semibold">Target</th>
                    <th className="px-4 py-3 font-semibold">IP Address</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {logs.map((l) => (
                    <tr
                      key={l.id}
                      onClick={() => setSelectedLog(l)}
                      className="cursor-pointer hover:bg-primary/[0.04]"
                    >
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <div className="font-semibold">
                          {formatDateTime(l.createdAt)}
                        </div>
                        <div className="text-xs font-medium text-muted-foreground">
                          {formatRelativeAge(l.createdAt)}
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="font-mono font-semibold text-foreground">
                          {l.actorEmail}
                        </div>
                        {l.actorName ? (
                          <div className="text-xs font-medium text-muted-foreground">
                            {l.actorName}
                          </div>
                        ) : null}
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-1.5">
                          <CategoryBadge category={l.category} />
                          {l.status === "failed" ? (
                            <Badge variant="danger">Failed</Badge>
                          ) : null}
                        </div>
                      </td>

                      <td className="max-w-md px-4 py-3.5">
                        <p className="font-semibold text-foreground">
                          {l.summary}
                        </p>
                        <p className="mt-0.5 font-mono text-xs font-medium text-muted-foreground">
                          {l.action}
                          {l.reason ? ` · Reason: ${l.reason}` : ""}
                        </p>
                      </td>

                      <td className="whitespace-nowrap px-4 py-3.5 font-mono text-xs font-medium">
                        {isSinglePhoneNumber(l.targetId) ? (
                          <CopyablePhone value={l.targetId} iconSize="xs" />
                        ) : (
                          l.targetId || l.targetType
                        )}
                      </td>

                      <td className="px-4 py-3.5 font-mono text-xs font-medium text-muted-foreground">
                        {l.ipAddress || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Audit Event Inspector Sheet */}
      <Sheet
        open={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        title="Audit Activity Details"
        subtitle={selectedLog ? `${selectedLog.action} · ${selectedLog.id}` : ""}
        widthClass="max-w-xl"
      >
        {selectedLog ? (
          <div className="space-y-4 text-xs">
            <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-2.5">
              <div className="flex items-center gap-2">
                <CategoryBadge category={selectedLog.category} />
                <Badge
                  variant={
                    selectedLog.status === "failed" ? "danger" : "success"
                  }
                >
                  {selectedLog.status}
                </Badge>
                <span className="text-muted-foreground">
                  {formatDateTime(selectedLog.createdAt)}
                </span>
              </div>

              <p className="text-sm font-semibold text-foreground">
                {selectedLog.summary}
              </p>

              <dl className="grid grid-cols-1 gap-2 pt-2 sm:grid-cols-2">
                <div>
                  <dt className="text-muted-foreground">Account Email</dt>
                  <dd className="mt-0.5 font-mono font-semibold">
                    {selectedLog.actorEmail}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Account Name & Role</dt>
                  <dd className="mt-0.5">
                    {selectedLog.actorName || "—"} ({selectedLog.actorRole})
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Action Key</dt>
                  <dd className="mt-0.5 font-mono">{selectedLog.action}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Target Resource</dt>
                  <dd className="mt-0.5 flex flex-wrap items-center gap-1 font-mono">
                    <span>{selectedLog.targetType}</span>
                    {selectedLog.targetId ? (
                      isSinglePhoneNumber(selectedLog.targetId) ? (
                        <CopyablePhone
                          value={selectedLog.targetId}
                          iconSize="xs"
                        />
                      ) : (
                        <span>({selectedLog.targetId})</span>
                      )
                    ) : null}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">IP Address</dt>
                  <dd className="mt-0.5 font-mono">
                    {selectedLog.ipAddress || "—"}
                  </dd>
                </div>
                {selectedLog.reason ? (
                  <div>
                    <dt className="text-muted-foreground">Audit Reason</dt>
                    <dd className="mt-0.5">{selectedLog.reason}</dd>
                  </div>
                ) : null}
                {selectedLog.userAgent ? (
                  <div className="sm:col-span-2">
                    <dt className="text-muted-foreground">
                      Browser / Device User-Agent
                    </dt>
                    <dd className="mt-0.5 break-all font-mono text-[11px]">
                      {selectedLog.userAgent}
                    </dd>
                  </div>
                ) : null}
              </dl>
            </div>

            {selectedLog.metadata ? (
              <div>
                <p className="mb-1.5 font-semibold uppercase tracking-wider text-muted-foreground">
                  Activity Metadata & Change Payload
                </p>
                <pre className="max-h-96 overflow-auto rounded-xl border border-border bg-muted/40 p-3.5 font-mono text-xs">
                  {JSON.stringify(selectedLog.metadata, null, 2)}
                </pre>
              </div>
            ) : null}
          </div>
        ) : null}
      </Sheet>

      {/* Add Account Modal */}
      <Dialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add Portal Account"
        description="Create a new login account. Every login and action by this user will be tracked separately in the Audit Log."
      >
        <div className="space-y-3.5">
          <div>
            <Label>Display Name *</Label>
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Convoia Projects Team"
            />
          </div>
          <div>
            <Label>Email Address *</Label>
            <Input
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="user@convoia.com"
            />
          </div>
          <div>
            <Label>Password *</Label>
            <Input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Minimum 6 characters"
            />
          </div>
          <div>
            <Label>Role</Label>
            <Select
              value={newRole}
              onChange={(e) =>
                setNewRole(e.target.value as "ADMIN" | "VIEWER")
              }
            >
              <option value="ADMIN">ADMIN (Full Control + Actions)</option>
              <option value="VIEWER">VIEWER (Read-Only + Exports)</option>
            </Select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={
                !newName.trim() ||
                !newEmail.trim() ||
                newPassword.length < 6 ||
                createAccMut.isPending
              }
              onClick={() => createAccMut.mutate()}
            >
              {createAccMut.isPending ? "Creating…" : "Create Account"}
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Manage Account Modal */}
      <Dialog
        open={Boolean(editAcc)}
        onClose={() => {
          setEditAcc(null);
          setResetPwd("");
        }}
        title={editAcc ? `Manage Account: ${editAcc.email}` : "Manage Account"}
        description="Reset password, switch role, or enable/disable sign-in access."
      >
        {editAcc ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-xl border border-border p-3 text-xs">
              <div>
                <p className="font-semibold">Account Status</p>
                <p className="text-muted-foreground">
                  {editAcc.isActive
                    ? "User can currently sign in"
                    : "Sign-in is blocked"}
                </p>
              </div>
              <Button
                size="sm"
                variant={editAcc.isActive ? "destructive" : "default"}
                disabled={updateAccMut.isPending}
                onClick={() =>
                  updateAccMut.mutate({
                    email: editAcc.email,
                    isActive: !editAcc.isActive,
                  })
                }
              >
                {editAcc.isActive ? "Deactivate" : "Activate"}
              </Button>
            </div>

            <div>
              <Label>Reset Password (optional)</Label>
              <div className="flex gap-2">
                <Input
                  type="password"
                  value={resetPwd}
                  onChange={(e) => setResetPwd(e.target.value)}
                  placeholder="Enter new password (min 6 chars)"
                />
                <Button
                  size="sm"
                  disabled={resetPwd.length < 6 || updateAccMut.isPending}
                  onClick={() =>
                    updateAccMut.mutate({
                      email: editAcc.email,
                      newPassword: resetPwd,
                    })
                  }
                >
                  Update Password
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
