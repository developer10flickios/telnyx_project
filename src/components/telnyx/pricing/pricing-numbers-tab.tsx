"use client";

import { Download, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { CopyablePhone } from "@/components/telnyx/copyable-phone";
import {
  ProtectedBadge,
  UsageStatusBadge,
} from "@/components/telnyx/status-pills";
import { NumberTagBadge } from "@/components/telnyx/tag-pills";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import {
  Badge,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/surface";
import { downloadCsv, formatUsd } from "@/lib/utils";
import type {
  BillingCostCategoryFilter,
  BillingNumberChargeRow,
  PricingUnitMode,
} from "@/types/telnyx";
import {
  getNumberCategorySpend,
  unitSuffix,
} from "./pricing-filter-logic";

type QuickAddonPill = "all" | "cnam" | "cf" | "otc" | "idle";

export function PricingNumbersTab({
  periodLabel,
  monthKey,
  monthsCount,
  numbers,
  totalUnfilteredCount,
  unitMode,
  costCategory,
  onInspectNumber,
  onSelectTag,
}: {
  periodLabel: string;
  monthKey: string;
  monthsCount: number;
  numbers: BillingNumberChargeRow[];
  totalUnfilteredCount: number;
  unitMode: PricingUnitMode;
  costCategory: BillingCostCategoryFilter;
  onInspectNumber: (phoneNumber: string) => void;
  onSelectTag: (tag: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [quickPill, setQuickPill] = useState<QuickAddonPill>("all");

  const visibleRows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return numbers.filter((r) => {
      if (quickPill === "cnam" && r.cnamMrc <= 0 && !r.cnamListingEnabled)
        return false;
      if (
        quickPill === "cf" &&
        r.callForwardingMrc <= 0 &&
        !r.voiceForwardingEnabled
      )
        return false;
      if (quickPill === "otc" && r.otcCost <= 0) return false;
      if (quickPill === "idle" && r.usageStatus !== "idle_30d") return false;

      if (!needle) return true;
      const hay = [
        r.phoneNumber,
        r.phoneDigits,
        r.product,
        r.assignedOwnerLabel,
        r.purposeNote,
        ...(r.tags ?? []),
        r.chargeType,
        r.campaignId,
        r.campaignName,
        r.profileName,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(needle);
    });
  }, [numbers, search, quickPill]);

  const handleExportCsv = () => {
    downloadCsv(
      `telnyx-number-costs-${monthKey}-${monthsCount}m.csv`,
      [
        "Phone Number",
        "Project",
        "Status",
        "Months Billed",
        "Monthly Fixed Rate (USD)",
        "Yearly Fixed Rate (USD)",
        "Period Numbers Rent (USD)",
        "Period SMS Feature (USD)",
        "Period Call Forwarding (USD)",
        "Period CNAM Caller ID (USD)",
        "Period Setup OTC (USD)",
        "Period Fixed Total (USD)",
        "30d Traffic Cost (USD)",
        "Period Total Spend (USD)",
      ],
      visibleRows.map((r) => [
        r.phoneNumber,
        r.product,
        r.usageStatus,
        r.monthsBilled,
        r.avgMonthlyMrc.toFixed(2),
        r.annualizedMrc.toFixed(2),
        r.baseDidMrc.toFixed(2),
        r.smsMrc.toFixed(2),
        r.callForwardingMrc.toFixed(2),
        r.cnamMrc.toFixed(2),
        r.otcCost.toFixed(2),
        r.totalMrc.toFixed(2),
        r.usage30dCost.toFixed(4),
        r.totalMonthlyWithUsage.toFixed(4),
      ])
    );
  };

  return (
    <Card className="overflow-hidden">
      <CardHeader className="space-y-3.5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>
              Phone Number Cost Explorer ({visibleRows.length} of{" "}
              {totalUnfilteredCount} numbers — {periodLabel})
            </CardTitle>
            <CardDescription>
              See exact line rent, paid add-ons (CNAM $0.40/mo, Call Forwarding
              $0.20/mo, SMS $0.10/mo), and traffic usage per phone number. Click
              any row to open Number Details.
            </CardDescription>
          </div>
          <Button size="sm" variant="outline" onClick={handleExportCsv}>
            <Download className="h-3.5 w-3.5" />
            Export Filtered CSV ({visibleRows.length})
          </Button>
        </div>

        {/* Local Search + Quick Feature Filter Pills */}
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search +1 phone, owner, campaign, profile, note, tag…"
              className="h-9 pl-9 text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", label: "All Matching" },
                { id: "cnam", label: "Paying CNAM ($0.40/mo)" },
                { id: "cf", label: "Paying Call Fwd ($0.20/mo)" },
                { id: "otc", label: "New Setup OTC" },
                { id: "idle", label: "Idle 30d+ Wasted" },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setQuickPill(pill.id)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                  quickPill === pill.id
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground"
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>
      </CardHeader>

      <div className="overflow-x-auto">
        <table className="min-w-[1160px] w-full text-left text-sm">
          <thead className="border-b border-border bg-muted/70 text-xs font-semibold uppercase tracking-wider text-foreground/80">
            <tr>
              <th className="px-4 py-2.5">Phone Number</th>
              <th className="px-3 py-2.5">Project & Health</th>
              <th className="px-3 py-2.5">Paid Add-ons</th>
              {monthsCount > 1 ? (
                <th className="px-3 py-2.5 text-right">Billed Cycles</th>
              ) : null}
              <th className="px-3 py-2.5 text-right">
                Unit Rate ({unitSuffix(unitMode)})
              </th>
              <th className="px-3 py-2.5 text-right">Line Rent</th>
              <th className="px-3 py-2.5 text-right">Add-ons + OTC</th>
              <th className="px-3 py-2.5 text-right">30d Traffic</th>
              <th className="px-4 py-2.5 text-right">Period Spend</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {visibleRows.length === 0 ? (
              <tr>
                <td
                  colSpan={monthsCount > 1 ? 9 : 8}
                  className="px-4 py-10 text-center text-sm text-muted-foreground"
                >
                  No phone numbers match the active filters.
                </td>
              </tr>
            ) : (
              visibleRows.map((r) => {
                const addonsPlusOtc =
                  r.smsMrc +
                  r.callForwardingMrc +
                  r.cnamMrc +
                  r.otherMrc +
                  r.otcCost;
                const unitRate =
                  unitMode === "yearly" ? r.annualizedMrc : r.avgMonthlyMrc;
                const displayedTotal = getNumberCategorySpend(r, costCategory);

                return (
                  <tr
                    key={r.phoneDigits}
                    onClick={() => onInspectNumber(r.phoneNumber)}
                    className="cursor-pointer transition-colors hover:bg-accent/45"
                  >
                    <td className="whitespace-nowrap px-4 py-3">
                      <div className="font-mono font-semibold text-foreground">
                        <CopyablePhone value={r.phoneNumber} />
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <span>
                          {r.chargeType.includes("vanity")
                            ? "Vanity ($2/mo)"
                            : "Local ($1/mo)"}
                        </span>
                        {r.doNotRelease ? <ProtectedBadge /> : null}
                      </div>
                    </td>

                    <td className="max-w-[270px] px-3 py-3">
                      <div className="font-semibold text-foreground">
                        {r.product}
                      </div>
                      {r.assignedOwnerLabel ? (
                        <div className="truncate text-xs font-medium text-foreground/80">
                          {r.assignedOwnerLabel}
                        </div>
                      ) : null}
                      {r.purposeNote ? (
                        <div
                          title={r.purposeNote}
                          className="truncate text-xs text-muted-foreground"
                        >
                          {r.purposeNote}
                        </div>
                      ) : null}
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {r.usageStatus === "released" ? (
                          <Badge variant="secondary">Released</Badge>
                        ) : (
                          <UsageStatusBadge status={r.usageStatus} />
                        )}
                        {(r.tags ?? []).slice(0, 3).map((tg) => (
                          <NumberTagBadge
                            key={tg}
                            tag={tg}
                            size="xs"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectTag(tg);
                            }}
                          />
                        ))}
                      </div>
                    </td>

                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1">
                        {r.cnamMrc > 0 || r.cnamListingEnabled ? (
                          <Badge variant="warning">CNAM $0.40/mo</Badge>
                        ) : null}
                        {r.callForwardingMrc > 0 || r.voiceForwardingEnabled ? (
                          <Badge variant="purple">Call Fwd $0.20/mo</Badge>
                        ) : null}
                        {r.smsMrc > 0 ? (
                          <Badge variant="info">SMS $0.10/mo</Badge>
                        ) : null}
                        {r.otcCost > 0 ? (
                          <Badge variant="secondary">
                            OTC {formatUsd(r.otcCost)}
                          </Badge>
                        ) : null}
                        {r.cnamMrc <= 0 &&
                        !r.cnamListingEnabled &&
                        r.callForwardingMrc <= 0 &&
                        !r.voiceForwardingEnabled &&
                        r.smsMrc <= 0 &&
                        r.otcCost <= 0 ? (
                          <span className="text-xs text-muted-foreground">
                            Base line only
                          </span>
                        ) : null}
                      </div>
                    </td>

                    {monthsCount > 1 ? (
                      <td className="px-3 py-3 text-right font-mono text-xs font-semibold">
                        {r.monthsBilled} mo
                      </td>
                    ) : null}

                    <td className="px-3 py-3 text-right font-mono text-xs font-semibold text-primary">
                      {formatUsd(unitRate)}
                      {unitSuffix(unitMode)}
                    </td>

                    <td className="px-3 py-3 text-right font-mono">
                      {formatUsd(r.baseDidMrc)}
                    </td>

                    <td className="px-3 py-3 text-right font-mono">
                      {addonsPlusOtc > 0 ? formatUsd(addonsPlusOtc) : "—"}
                    </td>

                    <td className="px-3 py-3 text-right font-mono text-xs">
                      <div>{formatUsd(r.usage30dCost, 3)}</div>
                      <div className="text-[11px] text-muted-foreground">
                        {r.outbound30d + r.inbound30d} sms · {r.calls30d} calls
                      </div>
                    </td>

                    <td className="px-4 py-3 text-right font-mono font-bold text-foreground">
                      {formatUsd(displayedTotal)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
