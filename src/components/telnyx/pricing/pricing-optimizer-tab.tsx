"use client";

import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Info,
  Lock,
  PhoneForwarded,
  Sparkles,
  Trash2,
  TrendingDown,
} from "lucide-react";
import { CopyablePhone } from "@/components/telnyx/copyable-phone";
import { Button } from "@/components/ui/button";
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/surface";
import { formatUsd } from "@/lib/utils";
import type {
  CostOptimizationSummary,
  PricingUnitMode,
} from "@/types/telnyx";
import { scaleByUnitMode, unitSuffix } from "./pricing-filter-logic";

export function PricingOptimizerTab({
  optimizer,
  unitMode,
  isAdmin,
  activeProjectFilter,
  onClearProjectFilter,
  onInspectNumber,
  onRequestDisableAction,
  onRequestReleaseNumbers,
  onNavigateIdlePool,
}: {
  optimizer: CostOptimizationSummary;
  unitMode: PricingUnitMode;
  isAdmin: boolean;
  activeProjectFilter: string;
  onClearProjectFilter: () => void;
  onInspectNumber: (phoneNumber: string) => void;
  onRequestDisableAction: (payload: {
    action: "disable_cnam" | "disable_call_forwarding";
    phoneNumbers: string[];
    monthlySavings: number;
  }) => void;
  onRequestReleaseNumbers: (phoneDigitsList: string[]) => void;
  onNavigateIdlePool: () => void;
}) {
  const sfx = unitSuffix(unitMode);
  const totalPrimary = scaleByUnitMode(
    optimizer.totalPotentialMonthlySavings,
    unitMode
  );
  const totalSecondary =
    unitMode === "yearly"
      ? optimizer.totalPotentialMonthlySavings
      : optimizer.totalPotentialAnnualSavings;

  const cnamPrimary = scaleByUnitMode(
    optimizer.unusedCnam.monthlySavings,
    unitMode
  );
  const cfPrimary = scaleByUnitMode(
    optimizer.unusedCallForwarding.monthlySavings,
    unitMode
  );
  const idlePrimary = scaleByUnitMode(
    optimizer.idleUnlockedNumbers.monthlySavings,
    unitMode
  );

  return (
    <Card className="border-emerald-600/30">
      <CardHeader className="bg-emerald-500/[0.04] sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <TrendingDown className="h-4 w-4 text-emerald-600" />
            Telnyx Cost Savings Optimizer & Wasted-Spend Cleanup
            {activeProjectFilter !== "all" ? (
              <Badge variant="default">Project: {activeProjectFilter}</Badge>
            ) : null}
          </CardTitle>
          <CardDescription>
            Deduplicated recurring savings from unused CNAM Caller ID ($0.40/mo
            · $4.80/yr), idle Call Forwarding ($0.20/mo · $2.40/yr), and
            unlocked numbers with 0 traffic in 30+ days.
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeProjectFilter !== "all" ? (
            <Button size="sm" variant="outline" onClick={onClearProjectFilter}>
              Show All Projects
            </Button>
          ) : null}
          <Badge variant="success" className="px-3 py-1 text-sm">
            Save {formatUsd(totalPrimary)}
            {sfx} ({formatUsd(totalSecondary)}
            {unitMode === "yearly" ? "/mo" : "/yr"})
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        {/* Billing Advisories */}
        {optimizer.advisories.length > 0 ? (
          <div className="space-y-2.5">
            {optimizer.advisories.map((adv) => (
              <div
                key={adv.id}
                className={`flex items-start gap-3 rounded-xl border p-3.5 text-[13.5px] ${
                  adv.severity === "warn"
                    ? "border-amber-600/35 bg-amber-500/10 text-amber-950 dark:text-amber-200"
                    : "border-sky-600/30 bg-sky-500/10 text-sky-950 dark:text-sky-200"
                }`}
              >
                {adv.severity === "warn" ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <Info className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <div>
                  <p className="font-semibold">{adv.title}</p>
                  <p className="mt-0.5 opacity-90">{adv.description}</p>
                </div>
              </div>
            ))}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Bucket 1: Unused CNAM Caller ID */}
          <div className="flex flex-col justify-between rounded-xl border border-border bg-muted/20 p-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-bold text-foreground">
                  Unused CNAM Caller ID
                </h4>
                <Badge variant="warning">
                  Save {formatUsd(cnamPrimary)}
                  {sfx}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {optimizer.unusedCnam.count} number(s) paying $0.40/mo
                ($4.80/yr) for outbound voice Caller ID Name despite 0 voice
                calls in the last 30 days.
              </p>

              {optimizer.unusedCnam.items.length > 0 ? (
                <ul className="mt-3 max-h-52 space-y-1.5 overflow-y-auto pr-1 text-xs">
                  {optimizer.unusedCnam.items.map((item) => (
                    <li
                      key={item.phoneDigits}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-2.5 py-2"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <CopyablePhone
                          value={item.phoneNumber}
                          onClickNumber={() =>
                            onInspectNumber(item.phoneNumber)
                          }
                          textClassName="font-semibold text-primary"
                          iconSize="xs"
                        />
                        <span className="font-sans font-normal text-muted-foreground">
                          ({item.product})
                        </span>
                      </div>
                      {isAdmin ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          onClick={() =>
                            onRequestDisableAction({
                              action: "disable_cnam",
                              phoneNumbers: [item.phoneNumber],
                              monthlySavings: item.monthlySavings,
                            })
                          }
                        >
                          Disable (-
                          {formatUsd(
                            scaleByUnitMode(item.monthlySavings, unitMode)
                          )}
                          {sfx})
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-4 flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  No wasted CNAM charges detected!
                </p>
              )}
            </div>

            {optimizer.unusedCnam.count > 0 ? (
              <div className="mt-4 pt-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full"
                  disabled={!isAdmin}
                  onClick={() =>
                    onRequestDisableAction({
                      action: "disable_cnam",
                      phoneNumbers: optimizer.unusedCnam.items.map(
                        (i) => i.phoneNumber
                      ),
                      monthlySavings: optimizer.unusedCnam.monthlySavings,
                    })
                  }
                >
                  {isAdmin ? (
                    <Sparkles className="h-3.5 w-3.5" />
                  ) : (
                    <Lock className="h-3.5 w-3.5" />
                  )}
                  Disable All {optimizer.unusedCnam.count} (Save{" "}
                  {formatUsd(cnamPrimary)}
                  {sfx})
                </Button>
              </div>
            ) : null}
          </div>

          {/* Bucket 2: Idle Call Forwarding */}
          <div className="flex flex-col justify-between rounded-xl border border-border bg-muted/20 p-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-bold text-foreground">
                  Idle Call Forwarding
                </h4>
                <Badge variant="purple">
                  Save {formatUsd(cfPrimary)}
                  {sfx}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {optimizer.unusedCallForwarding.count} idle/spare number(s)
                paying $0.20/mo ($2.40/yr) for Call Forwarding with 0 calls in
                30+ days.
              </p>

              {optimizer.unusedCallForwarding.items.length > 0 ? (
                <ul className="mt-3 max-h-52 space-y-1.5 overflow-y-auto pr-1 text-xs">
                  {optimizer.unusedCallForwarding.items.map((item) => (
                    <li
                      key={item.phoneDigits}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-2.5 py-2"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <CopyablePhone
                          value={item.phoneNumber}
                          onClickNumber={() =>
                            onInspectNumber(item.phoneNumber)
                          }
                          textClassName="font-semibold text-primary"
                          iconSize="xs"
                        />
                        <span className="font-sans font-normal text-muted-foreground">
                          ({item.product})
                        </span>
                      </div>
                      {isAdmin ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          onClick={() =>
                            onRequestDisableAction({
                              action: "disable_call_forwarding",
                              phoneNumbers: [item.phoneNumber],
                              monthlySavings: item.monthlySavings,
                            })
                          }
                        >
                          Turn Off (-
                          {formatUsd(
                            scaleByUnitMode(item.monthlySavings, unitMode)
                          )}
                          {sfx})
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-4 flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  No idle call forwarding add-ons found!
                </p>
              )}
            </div>

            {optimizer.unusedCallForwarding.count > 0 ? (
              <div className="mt-4 pt-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full"
                  disabled={!isAdmin}
                  onClick={() =>
                    onRequestDisableAction({
                      action: "disable_call_forwarding",
                      phoneNumbers: optimizer.unusedCallForwarding.items.map(
                        (i) => i.phoneNumber
                      ),
                      monthlySavings:
                        optimizer.unusedCallForwarding.monthlySavings,
                    })
                  }
                >
                  {isAdmin ? (
                    <PhoneForwarded className="h-3.5 w-3.5" />
                  ) : (
                    <Lock className="h-3.5 w-3.5" />
                  )}
                  Disable All {optimizer.unusedCallForwarding.count} (Save{" "}
                  {formatUsd(cfPrimary)}
                  {sfx})
                </Button>
              </div>
            ) : null}
          </div>

          {/* Bucket 3: Idle 30d+ Unlocked Numbers */}
          <div className="flex flex-col justify-between rounded-xl border border-border bg-muted/20 p-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-bold text-foreground">
                  Idle 30d+ Unlocked Numbers
                </h4>
                <Badge variant="info">
                  Save {formatUsd(idlePrimary)}
                  {sfx}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {optimizer.idleUnlockedNumbers.count} unlocked number(s) with 0
                SMS & 0 voice calls in 30+ days burning full line + add-on rent.
              </p>

              {optimizer.idleUnlockedNumbers.items.length > 0 ? (
                <ul className="mt-3 max-h-52 space-y-1.5 overflow-y-auto pr-1 text-xs">
                  {optimizer.idleUnlockedNumbers.items.map((item) => (
                    <li
                      key={item.phoneDigits}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-2.5 py-2"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <CopyablePhone
                          value={item.phoneNumber}
                          onClickNumber={() =>
                            onInspectNumber(item.phoneNumber)
                          }
                          textClassName="font-semibold text-primary"
                          iconSize="xs"
                        />
                        <span className="font-sans font-normal text-muted-foreground">
                          (
                          {formatUsd(
                            scaleByUnitMode(item.monthlySavings, unitMode)
                          )}
                          {sfx})
                        </span>
                      </div>
                      {isAdmin ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs text-rose-600 hover:text-rose-700"
                          onClick={() =>
                            onRequestReleaseNumbers([item.phoneDigits])
                          }
                        >
                          Release…
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-4 flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  No unlocked idle numbers wasting rent!
                </p>
              )}
            </div>

            {optimizer.idleUnlockedNumbers.count > 0 ? (
              <div className="mt-4 flex gap-2 pt-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="flex-1"
                  onClick={onNavigateIdlePool}
                >
                  Review Idle Pool
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
                {isAdmin ? (
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() =>
                      onRequestReleaseNumbers(
                        optimizer.idleUnlockedNumbers.items
                          .slice(0, 25)
                          .map((i) => i.phoneDigits)
                      )
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Safe Release
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
