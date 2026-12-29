"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  DollarSign,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareMore,
  Moon,
  Phone,
  PhoneCall,
  Radio,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Sun,
  Waypoints,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { useTheme } from "next-themes";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { InspectorContext } from "@/components/telnyx/inspector-context";
import { MessageInspectorSheet } from "@/components/telnyx/message-inspector-sheet";
import { NumberDetailSheet } from "@/components/telnyx/number-detail-sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { cn, formatRelativeAge, toE164 } from "@/lib/utils";
import type { SyncStatusInfo } from "@/types/telnyx";

const NAV_SECTIONS = [
  {
    label: "Overview",
    items: [
      {
        href: "/dashboard",
        title: "Overview Dashboard",
        icon: LayoutDashboard,
      },
      {
        href: "/billing",
        title: "Pricing & Billing Flow",
        icon: DollarSign,
      },
    ],
  },
  {
    label: "Telnyx & SMS",
    items: [
      {
        href: "/phone-numbers",
        title: "Active Phone Numbers",
        icon: Phone,
      },
      {
        href: "/messaging-profiles",
        title: "Messaging Profiles",
        icon: Waypoints,
      },
      {
        href: "/campaigns",
        title: "10DLC Campaigns",
        icon: ShieldCheck,
      },
      {
        href: "/sms-analytics",
        title: "SMS Analytics & Explorer",
        icon: BarChart3,
      },
      {
        href: "/incoming-sms",
        title: "Incoming SMS Logs",
        icon: MessageSquareMore,
      },
      {
        href: "/calls",
        title: "Voice & Call Logs",
        icon: PhoneCall,
      },
    ],
  },
  {
    label: "Administration",
    items: [
      {
        href: "/audit-logs",
        title: "Accounts & Activity Audit",
        icon: ClipboardList,
      },
      {
        href: "/settings",
        title: "Rules & Sync Settings",
        icon: Settings2,
      },
    ],
  },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: session } = useSession();
  const { theme, setTheme } = useTheme();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState("");
  const [activeNumber, setActiveNumber] = useState<string | null>(null);
  const [activeMessageId, setActiveMessageId] = useState<string | null>(null);

  const syncStatusQ = useQuery<SyncStatusInfo>({
    queryKey: ["telnyx", "sync-status"],
    queryFn: async () => {
      const res = await fetch("/api/telnyx/sync");
      if (!res.ok) throw new Error("Failed to fetch sync status");
      return res.json();
    },
    refetchInterval: 45_000,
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
      return data as SyncStatusInfo;
    },
    onSuccess: async (data) => {
      toast.success(
        `Telnyx synced: ${data.counts.liveNumbers} numbers, ${data.counts.campaigns} campaigns, ${data.counts.messages} SMS, ${data.counts.calls} calls`
      );
      await queryClient.invalidateQueries({ queryKey: ["telnyx"] });
    },
    onError: (err: any) => {
      toast.error(err?.message || "Telnyx sync failed");
    },
  });

  const handleGlobalLookup = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = quickQuery.trim();
    if (!raw) return;

    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) {
      setActiveMessageId(raw);
      return;
    }

    const digitsOnly = raw.replace(/\D/g, "");
    if (digitsOnly.length >= 10 && digitsOnly.length <= 15) {
      const e164 = toE164(raw);
      if (e164) {
        setActiveNumber(e164);
        return;
      }
    }

    if (raw.toUpperCase().startsWith("C") && raw.length <= 24) {
      router.push(`/campaigns?q=${encodeURIComponent(raw)}`);
    } else {
      router.push(`/phone-numbers?q=${encodeURIComponent(raw)}`);
    }
  };

  const renderSidebarContent = (isMobile = false) => (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      {/* Brand */}
      <div className="flex h-16 items-center justify-between border-b border-sidebar-border px-4">
        <Link
          href="/dashboard"
          onClick={() => isMobile && setMobileOpen(false)}
          className="flex items-center gap-3 overflow-hidden"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs">
            <Radio className="h-5 w-5" />
          </div>
          {(!collapsed || isMobile) && (
            <div className="min-w-0">
              <p className="truncate text-[15px] font-bold tracking-tight text-foreground">
                Convoia Telnyx
              </p>
              <p className="truncate text-xs font-medium text-muted-foreground">
                Unified Control Center
              </p>
            </div>
          )}
        </Link>
        {isMobile ? (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-accent"
          >
            <X className="h-5 w-5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label="Toggle sidebar"
            className="hidden rounded-lg p-1.5 text-muted-foreground hover:bg-accent lg:inline-flex cursor-pointer"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-6 overflow-y-auto px-3.5 py-5">
        {NAV_SECTIONS.map((section) => (
          <div key={section.label}>
            {(!collapsed || isMobile) && (
              <p className="mb-2 px-2.5 text-[11.5px] font-bold uppercase tracking-wider text-muted-foreground">
                {section.label}
              </p>
            )}
            <ul className="space-y-1">
              {section.items.map((item) => {
                const Icon = item.icon;
                const active =
                  pathname === item.href ||
                  pathname.startsWith(`${item.href}/`);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      title={collapsed && !isMobile ? item.title : undefined}
                      onClick={() => isMobile && setMobileOpen(false)}
                      className={cn(
                        "flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] transition-colors",
                        active
                          ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                          : "font-medium text-foreground/80 hover:bg-sidebar-accent hover:text-foreground",
                        collapsed && !isMobile && "justify-center px-2"
                      )}
                    >
                      <Icon className="h-[18px] w-[18px] shrink-0" />
                      {(!collapsed || isMobile) && (
                        <span className="truncate">{item.title}</span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Footer User */}
      <div className="border-t border-sidebar-border p-3.5">
        <div
          className={cn(
            "flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/60 px-3 py-2.5",
            collapsed && !isMobile && "flex-col px-1.5"
          )}
        >
          {(!collapsed || isMobile) && (
            <div className="min-w-0">
              <p className="truncate text-[13.5px] font-bold text-foreground">
                {session?.user?.name || "Platform Admin"}
              </p>
              <p className="truncate font-mono text-xs font-medium text-muted-foreground">
                {session?.user?.email || "admin@convoia.com"}
              </p>
            </div>
          )}
          <button
            type="button"
            title="Sign out"
            onClick={() => void signOut({ callbackUrl: "/login" })}
            className="rounded-lg p-2 text-muted-foreground hover:bg-accent hover:text-rose-600 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <InspectorContext.Provider
      value={{
        inspectNumber: (phone) => setActiveNumber(phone),
        inspectMessage: (uuid) => setActiveMessageId(uuid),
      }}
    >
      <div className="flex min-h-screen bg-background">
        {/* Desktop Sidebar */}
        <aside
          className={cn(
            "sticky top-0 hidden h-screen shrink-0 border-r border-sidebar-border transition-all duration-200 lg:block",
            collapsed ? "w-[72px]" : "w-[272px]"
          )}
        >
          {renderSidebarContent(false)}
        </aside>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div
            className="fixed inset-0 z-50 flex bg-slate-950/45 lg:hidden"
            onClick={() => setMobileOpen(false)}
          >
            <div
              className="h-full w-[272px] shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              {renderSidebarContent(true)}
            </div>
          </div>
        )}

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top Header */}
          <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-border bg-card/95 px-4 backdrop-blur sm:px-6">
            <div className="flex flex-1 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="rounded-lg border border-border p-2 text-foreground hover:bg-accent lg:hidden"
                aria-label="Open navigation"
              >
                <Menu className="h-5 w-5" />
              </button>

              <form
                onSubmit={handleGlobalLookup}
                className="relative w-full max-w-lg"
              >
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={quickQuery}
                  onChange={(e) => setQuickQuery(e.target.value)}
                  placeholder="Quick inspect: paste +1 Phone Number, Message UUID, or Campaign ID…"
                  className="h-10 pl-10 text-sm"
                />
              </form>
            </div>

            <div className="flex items-center gap-2.5">
              {syncStatusQ.data?.lastFullSyncAt ? (
                <span className="hidden text-[13px] font-medium text-muted-foreground md:inline">
                  Synced {formatRelativeAge(syncStatusQ.data.lastFullSyncAt)}
                </span>
              ) : null}

              <Button
                size="sm"
                variant="outline"
                disabled={syncMut.isPending || syncStatusQ.data?.syncInProgress}
                onClick={() => syncMut.mutate("quick")}
                title="Sync latest Telnyx numbers, 10DLC campaigns, SMS MDRs & Voice CDRs"
              >
                <RefreshCw
                  className={cn(
                    "h-4 w-4",
                    (syncMut.isPending || syncStatusQ.data?.syncInProgress) &&
                      "animate-spin"
                  )}
                />
                <span className="hidden sm:inline">
                  {syncMut.isPending ? "Syncing…" : "Sync Telnyx"}
                </span>
              </Button>

              <button
                type="button"
                onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                aria-label="Toggle theme"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-input bg-card text-foreground hover:bg-accent cursor-pointer"
              >
                {theme === "dark" ? (
                  <Sun className="h-4 w-4" />
                ) : (
                  <Moon className="h-4 w-4" />
                )}
              </button>
            </div>
          </header>

          {/* Page Content */}
          <main className="mx-auto w-full max-w-[1640px] flex-1 p-5 sm:p-7">
            {children}
          </main>
        </div>
      </div>

      {/* Global Slide-over Drawers */}
      <NumberDetailSheet
        phoneNumber={activeNumber}
        onClose={() => setActiveNumber(null)}
        onInspectMessage={(uuid) => setActiveMessageId(uuid)}
      />
      <MessageInspectorSheet
        messageId={activeMessageId}
        onClose={() => setActiveMessageId(null)}
      />
    </InspectorContext.Provider>
  );
}
