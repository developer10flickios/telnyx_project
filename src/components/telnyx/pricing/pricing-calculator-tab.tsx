"use client";

import {
  AlertTriangle,
  Calculator,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Sparkles,
  Tag,
  TrendingUp,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/surface";
import { formatNumber, formatUsd } from "@/lib/utils";
import type {
  PricingUnitMode,
  TelnyxBillingOverviewResponse,
} from "@/types/telnyx";

interface SimulatorInputs {
  localNumbers: number;
  vanityNumbers: number;
  campaigns10Dlc: number;
  cnamNumbers: number;
  callForwardingNumbers: number;
  monthlySmsSegments: number;
  monthlyVoiceMinutes: number;
}

export function PricingCalculatorTab({
  data,
  unitMode,
}: {
  data: TelnyxBillingOverviewResponse;
  unitMode: PricingUnitMode;
}) {
  const snap = data.liveInventorySnapshot;
  const m = data.selectedMonthSummary;

  const liveDefaults: SimulatorInputs = useMemo(
    () => ({
      localNumbers: snap.localNumbers,
      vanityNumbers: snap.vanityNumbers,
      campaigns10Dlc: Math.max(1, snap.activeCampaigns),
      cnamNumbers: snap.cnamEnabledNumbers,
      callForwardingNumbers: snap.callForwardingNumbers,
      monthlySmsSegments: snap.avgMonthlySmsSegments,
      monthlyVoiceMinutes: Math.round(snap.avgMonthlyVoiceMinutes),
    }),
    [snap]
  );

  const [sim, setSim] = useState<SimulatorInputs>(liveDefaults);
  const [activePreset, setActivePreset] = useState<
    "current" | "optimized" | "growth" | "custom"
  >("current");
  const [showRawLedger, setShowRawLedger] = useState(false);

  const applyCurrentPreset = () => {
    setSim(liveDefaults);
    setActivePreset("current");
  };

  const applyOptimizedPreset = () => {
    const idleDrop = data.optimizer.idleUnlockedNumbers.count;
    const nextLocal = Math.max(0, liveDefaults.localNumbers - idleDrop);
    const nextCnam = Math.max(
      0,
      liveDefaults.cnamNumbers - data.optimizer.unusedCnam.count
    );
    const nextCf = Math.max(
      0,
      liveDefaults.callForwardingNumbers -
        data.optimizer.unusedCallForwarding.count
    );
    setSim({
      ...liveDefaults,
      localNumbers: nextLocal,
      cnamNumbers: Math.min(nextLocal + liveDefaults.vanityNumbers, nextCnam),
      callForwardingNumbers: Math.min(
        nextLocal + liveDefaults.vanityNumbers,
        nextCf
      ),
    });
    setActivePreset("optimized");
  };

  const applyGrowthPreset = () => {
    const nextLocal = liveDefaults.localNumbers + 25;
    const totalNums = nextLocal + liveDefaults.vanityNumbers;
    const neededCampaigns = Math.max(
      liveDefaults.campaigns10Dlc,
      Math.ceil(totalNums / 49)
    );
    setSim({
      ...liveDefaults,
      localNumbers: nextLocal,
      campaigns10Dlc: neededCampaigns,
      monthlySmsSegments: liveDefaults.monthlySmsSegments + 50_000,
      monthlyVoiceMinutes: liveDefaults.monthlyVoiceMinutes + 1_000,
    });
    setActivePreset("growth");
  };

  const updateSimField = <K extends keyof SimulatorInputs>(
    key: K,
    raw: number
  ) => {
    const safe = Math.max(0, Math.round(Number.isFinite(raw) ? raw : 0));
    setSim((prev) => ({ ...prev, [key]: safe }));
    setActivePreset("custom");
  };

  // Pull live observed unit rates from rate card (fallback to standard Telnyx rates)
  const rateById = useMemo(
    () => new Map(data.rateCard.map((r) => [r.id, r])),
    [data.rateCard]
  );
  const localRateMo = rateById.get("local-did")?.unitRateMonthly ?? 1.0;
  const vanityRateMo = rateById.get("vanity-did")?.unitRateMonthly ?? 2.0;
  const dlcRateMo = rateById.get("10dlc-campaign")?.unitRateMonthly ?? 10.0;
  const cnamRateMo = rateById.get("cnam-listing")?.unitRateMonthly ?? 0.4;
  const cfRateMo = rateById.get("call-forwarding")?.unitRateMonthly ?? 0.2;
  const smsFeatRateMo = rateById.get("sms-capability")?.unitRateMonthly ?? 0.1;

  const calc = useMemo(() => {
    const totalNums = sim.localNumbers + sim.vanityNumbers;
    const numbersRentMo =
      sim.localNumbers * localRateMo + sim.vanityNumbers * vanityRateMo;
    const smsFeatureMo = totalNums * smsFeatRateMo;
    const dlcMo = sim.campaigns10Dlc * dlcRateMo;
    const addonsMo =
      sim.cnamNumbers * cnamRateMo + sim.callForwardingNumbers * cfRateMo;

    const fixedMonthly = numbersRentMo + smsFeatureMo + dlcMo + addonsMo;
    const smsBaseMo = sim.monthlySmsSegments * snap.effectiveSmsBaseRate;
    const smsCarrierMo = sim.monthlySmsSegments * snap.effectiveSmsCarrierRate;
    const smsTotalMo =
      sim.monthlySmsSegments * snap.effectiveSmsRatePerSegment;
    const voiceTotalMo =
      sim.monthlyVoiceMinutes * snap.effectiveVoiceRatePerMin;
    const meteredMonthly = smsTotalMo + voiceTotalMo;

    const estimatedMonthly = fixedMonthly + meteredMonthly;
    const estimatedYearly = estimatedMonthly * 12;

    // Baseline comparison against live setup
    const baselineMonthly =
      (liveDefaults.localNumbers * localRateMo +
        liveDefaults.vanityNumbers * vanityRateMo +
        (liveDefaults.localNumbers + liveDefaults.vanityNumbers) *
          smsFeatRateMo +
        liveDefaults.campaigns10Dlc * dlcRateMo +
        liveDefaults.cnamNumbers * cnamRateMo +
        liveDefaults.callForwardingNumbers * cfRateMo) +
      liveDefaults.monthlySmsSegments * snap.effectiveSmsRatePerSegment +
      liveDefaults.monthlyVoiceMinutes * snap.effectiveVoiceRatePerMin;

    const deltaMonthly = estimatedMonthly - baselineMonthly;
    const deltaYearly = deltaMonthly * 12;

    const netNewNumbers = Math.max(0, totalNums - snap.totalNumbers);
    const oneTimeSetupOtc = netNewNumbers * 0.89;
    const max10DlcCapacity = sim.campaigns10Dlc * 49;
    const capacityShortfall = Math.max(0, totalNums - max10DlcCapacity);

    return {
      totalNums,
      numbersRentMo,
      smsFeatureMo,
      dlcMo,
      addonsMo,
      fixedMonthly,
      smsBaseMo,
      smsCarrierMo,
      smsTotalMo,
      voiceTotalMo,
      meteredMonthly,
      estimatedMonthly,
      estimatedYearly,
      deltaMonthly,
      deltaYearly,
      netNewNumbers,
      oneTimeSetupOtc,
      max10DlcCapacity,
      capacityShortfall,
    };
  }, [
    sim,
    localRateMo,
    vanityRateMo,
    dlcRateMo,
    cnamRateMo,
    cfRateMo,
    smsFeatRateMo,
    snap,
    liveDefaults,
  ]);

  const fixedSharePct =
    calc.estimatedMonthly > 0
      ? Math.round((calc.fixedMonthly / calc.estimatedMonthly) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {/* SECTION 1: VISUAL TELNYX UNIT PRICING GUIDE */}
      <div className="space-y-3">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-foreground">
              <Tag className="h-4 w-4 text-primary" />
              Telnyx Plain-English Pricing Rate Guide ({m.label})
            </h2>
            <p className="text-xs font-medium text-muted-foreground">
              Every charge type on your Telnyx account explained simply, showing
              both <strong>Monthly (/mo)</strong> and{" "}
              <strong>Yearly (/yr)</strong> prices.
            </p>
          </div>
          <Badge variant="default">
            Primary Rate View:{" "}
            {unitMode === "yearly" ? "Yearly (/yr)" : "Monthly (/mo)"}
          </Badge>
        </div>

        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          {data.rateCard.map((rc) => {
            const primaryRate =
              unitMode === "yearly" ? rc.rateYearlyDisplay : rc.rateDisplay;
            const secondaryRate =
              unitMode === "yearly" ? rc.rateDisplay : rc.rateYearlyDisplay;
            const primarySpend =
              unitMode === "yearly" && m.monthsCount === 1
                ? rc.annualizedSpend
                : rc.periodSpend;

            return (
              <Card
                key={rc.id}
                className="flex flex-col justify-between p-4 transition-colors hover:border-primary/40"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <Badge
                      variant={
                        rc.billingModel === "usage"
                          ? "info"
                          : rc.category.includes("Compliance")
                            ? "purple"
                            : rc.isOptionalAddon
                              ? "warning"
                              : rc.billingModel === "one_time"
                                ? "secondary"
                                : "default"
                      }
                    >
                      {rc.isOptionalAddon
                        ? "Optional Add-on"
                        : rc.billingModel === "usage"
                          ? "Pay-As-You-Go"
                          : rc.billingModel === "one_time"
                            ? "One-Time Fee"
                            : "Monthly Rent"}
                    </Badge>
                    <span className="font-mono text-xs font-semibold text-muted-foreground">
                      {rc.activeUnitsDisplay}
                    </span>
                  </div>

                  <h3 className="mt-2.5 text-[15px] font-bold text-foreground">
                    {rc.plainTitle}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {rc.plainDescription}
                  </p>
                </div>

                <div className="mt-4 space-y-2 border-t border-border/80 pt-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-muted-foreground">
                      Unit Price:
                    </span>
                    <span className="font-mono text-xs font-bold text-primary">
                      {primaryRate}
                    </span>
                  </div>

                  {rc.billingModel === "recurring" ? (
                    <div className="flex items-baseline justify-between gap-2 text-[11.5px] text-muted-foreground">
                      <span>
                        {unitMode === "yearly" ? "Monthly rate:" : "Yearly rate:"}
                      </span>
                      <span className="font-mono">{secondaryRate}</span>
                    </div>
                  ) : null}

                  <div className="flex items-baseline justify-between gap-2 rounded-lg bg-muted/55 px-2.5 py-1.5">
                    <span className="text-xs font-semibold text-foreground/85">
                      {unitMode === "yearly" && m.monthsCount === 1
                        ? "Annualized Spend:"
                        : `${m.label} Spend:`}
                    </span>
                    <span className="font-mono text-sm font-bold text-foreground">
                      {formatUsd(primarySpend)}
                    </span>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      </div>

      {/* SECTION 2: INTERACTIVE "WHAT-IF" MONTHLY & YEARLY COST CALCULATOR */}
      <Card className="overflow-hidden border-primary/30">
        <CardHeader className="bg-primary/[0.03] sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Calculator className="h-4 w-4 text-primary" />
              Interactive Monthly & Yearly Cost Estimator (&ldquo;What-If&rdquo;
              Simulator)
            </CardTitle>
            <CardDescription>
              Pre-loaded with your live Convoia inventory and observed unit
              rates. Adjust sliders or test presets to estimate Monthly & Yearly
              Telnyx bills.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              variant={activePreset === "current" ? "default" : "outline"}
              onClick={applyCurrentPreset}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Current Live Setup
            </Button>
            <Button
              size="sm"
              variant={activePreset === "optimized" ? "default" : "outline"}
              onClick={applyOptimizedPreset}
            >
              <Sparkles className="h-3.5 w-3.5" />
              After Cleanup Savings
            </Button>
            <Button
              size="sm"
              variant={activePreset === "growth" ? "default" : "outline"}
              onClick={applyGrowthPreset}
            >
              <TrendingUp className="h-3.5 w-3.5" />
              Scale +25 Nums / +50k SMS
            </Button>
          </div>
        </CardHeader>

        <CardContent className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* LEFT (7 COLS): INTERACTIVE SLIDERS & NUMERIC INPUTS */}
          <div className="space-y-4 lg:col-span-7">
            {[
              {
                key: "localNumbers" as const,
                label: "Standard Local Phone Numbers",
                rateNote: `$${localRateMo.toFixed(2)}/mo ($${(localRateMo * 12).toFixed(2)}/yr) + $${smsFeatRateMo.toFixed(2)} SMS feature`,
                max: Math.max(250, liveDefaults.localNumbers * 3),
                step: 1,
              },
              {
                key: "vanityNumbers" as const,
                label: "Custom / Vanity Phone Numbers",
                rateNote: `$${vanityRateMo.toFixed(2)}/mo ($${(vanityRateMo * 12).toFixed(2)}/yr)`,
                max: Math.max(50, liveDefaults.vanityNumbers * 3 + 10),
                step: 1,
              },
              {
                key: "campaigns10Dlc" as const,
                label: "10DLC Carrier SMS Campaigns (49 numbers / campaign)",
                rateNote: `$${dlcRateMo.toFixed(2)}/mo ($${(dlcRateMo * 12).toFixed(2)}/yr) per campaign`,
                max: 25,
                step: 1,
              },
              {
                key: "cnamNumbers" as const,
                label: "Numbers with CNAM Caller ID Name Display (Optional)",
                rateNote: `$${cnamRateMo.toFixed(2)}/mo ($${(cnamRateMo * 12).toFixed(2)}/yr) per number`,
                max: Math.max(150, calc.totalNums),
                step: 1,
              },
              {
                key: "callForwardingNumbers" as const,
                label: "Numbers with Incoming Call Forwarding (Optional)",
                rateNote: `$${cfRateMo.toFixed(2)}/mo ($${(cfRateMo * 12).toFixed(2)}/yr) per number`,
                max: Math.max(150, calc.totalNums),
                step: 1,
              },
              {
                key: "monthlySmsSegments" as const,
                label: "Monthly SMS Text Volume (Segments)",
                rateNote: `~$${snap.effectiveSmsRatePerSegment.toFixed(4)}/seg ($${(snap.effectiveSmsRatePerSegment * 1000).toFixed(2)} per 1k segs)`,
                max: Math.max(250_000, liveDefaults.monthlySmsSegments * 4),
                step: 500,
              },
              {
                key: "monthlyVoiceMinutes" as const,
                label: "Monthly Voice & Call Forwarding Minutes",
                rateNote: `~$${snap.effectiveVoiceRatePerMin.toFixed(4)}/min ($${(snap.effectiveVoiceRatePerMin * 1000).toFixed(2)} per 1k mins)`,
                max: Math.max(25_000, liveDefaults.monthlyVoiceMinutes * 4 + 2000),
                step: 50,
              },
            ].map((item) => (
              <div
                key={item.key}
                className="rounded-xl border border-border/80 bg-muted/20 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <label
                      htmlFor={`sim-${item.key}`}
                      className="text-[13px] font-bold text-foreground"
                    >
                      {item.label}
                    </label>
                    <p className="text-[11.5px] text-muted-foreground">
                      {item.rateNote}
                    </p>
                  </div>
                  <Input
                    id={`sim-${item.key}`}
                    type="number"
                    min={0}
                    step={item.step}
                    value={sim[item.key]}
                    onChange={(e) =>
                      updateSimField(item.key, Number(e.target.value))
                    }
                    className="h-8 w-28 text-right font-mono text-sm font-bold"
                  />
                </div>
                <input
                  type="range"
                  min={0}
                  max={item.max}
                  step={item.step}
                  value={Math.min(item.max, sim[item.key])}
                  onChange={(e) =>
                    updateSimField(item.key, Number(e.target.value))
                  }
                  aria-label={item.label}
                  className="mt-2.5 h-1.5 w-full accent-primary cursor-pointer"
                />
              </div>
            ))}
          </div>

          {/* RIGHT (5 COLS): LIVE MONTHLY & YEARLY ESTIMATE OUTPUT */}
          <div className="flex flex-col justify-between rounded-2xl border border-primary/25 bg-primary/[0.03] p-5 lg:col-span-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-primary">
                  Simulated Telnyx Bill
                </span>
                <Badge variant="default" className="capitalize">
                  {activePreset} Scenario
                </Badge>
              </div>

              {/* Dual Monthly + Yearly Callout */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div
                  className={`rounded-xl border p-3.5 ${
                    unitMode === "monthly"
                      ? "border-primary bg-card shadow-xs"
                      : "border-border bg-card/70"
                  }`}
                >
                  <p className="text-xs font-semibold text-muted-foreground">
                    Estimated Monthly
                  </p>
                  <p className="mt-1 font-mono text-2xl font-bold text-foreground">
                    {formatUsd(calc.estimatedMonthly)}
                    <span className="text-xs font-normal text-muted-foreground">
                      /mo
                    </span>
                  </p>
                </div>

                <div
                  className={`rounded-xl border p-3.5 ${
                    unitMode === "yearly"
                      ? "border-primary bg-card shadow-xs"
                      : "border-border bg-card/70"
                  }`}
                >
                  <p className="text-xs font-semibold text-muted-foreground">
                    Estimated Yearly (×12)
                  </p>
                  <p className="mt-1 font-mono text-2xl font-bold text-foreground">
                    {formatUsd(calc.estimatedYearly)}
                    <span className="text-xs font-normal text-muted-foreground">
                      /yr
                    </span>
                  </p>
                </div>
              </div>

              {/* Delta vs Current Live Inventory */}
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                  Math.abs(calc.deltaMonthly) < 0.01
                    ? "border-border bg-card text-muted-foreground"
                    : calc.deltaMonthly < 0
                      ? "border-emerald-600/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
                      : "border-sky-600/35 bg-sky-500/10 text-sky-900 dark:text-sky-200"
                }`}
              >
                {Math.abs(calc.deltaMonthly) < 0.01 ? (
                  "Matches your current live inventory & monthly traffic pace."
                ) : calc.deltaMonthly < 0 ? (
                  <>
                    Saves{" "}
                    <strong>
                      {formatUsd(Math.abs(calc.deltaMonthly))}/month
                    </strong>{" "}
                    (<strong>{formatUsd(Math.abs(calc.deltaYearly))}/year</strong>
                    ) compared to current live setup!
                  </>
                ) : (
                  <>
                    Adds <strong>+{formatUsd(calc.deltaMonthly)}/month</strong>{" "}
                    (<strong>+{formatUsd(calc.deltaYearly)}/year</strong>) above
                    current live setup.
                  </>
                )}
              </div>

              {/* 10DLC 49-number Capacity Helper */}
              {calc.capacityShortfall > 0 ? (
                <div className="flex items-start gap-2 rounded-xl border border-amber-600/35 bg-amber-500/12 p-3 text-xs text-amber-950 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <p className="font-bold">
                      10DLC 49-Number Slot Limit Reached
                    </p>
                    <p className="mt-0.5">
                      {sim.campaigns10Dlc} campaign(s) hold up to{" "}
                      {calc.max10DlcCapacity} numbers, so {calc.capacityShortfall}{" "}
                      of your {calc.totalNums} numbers would need{" "}
                      {Math.ceil(calc.totalNums / 49)} total campaigns.
                    </p>
                  </div>
                </div>
              ) : null}

              {/* Itemized Simulated Breakdown */}
              <div className="space-y-2 rounded-xl border border-border bg-card p-3.5 text-xs">
                <div className="mb-1 flex justify-between text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  <span>Cost Component</span>
                  <span>
                    {unitMode === "yearly" ? "Yearly (/yr)" : "Monthly (/mo)"}
                  </span>
                </div>

                {[
                  {
                    label: `Phone Numbers (${calc.totalNums} DIDs + SMS feat)`,
                    mo: calc.numbersRentMo + calc.smsFeatureMo,
                  },
                  {
                    label: `10DLC Campaigns (${sim.campaigns10Dlc} × $${dlcRateMo.toFixed(0)})`,
                    mo: calc.dlcMo,
                  },
                  {
                    label: `Optional Add-ons (${sim.cnamNumbers} CNAM · ${sim.callForwardingNumbers} CF)`,
                    mo: calc.addonsMo,
                  },
                  {
                    label: `SMS Traffic (${formatNumber(sim.monthlySmsSegments)} segs/mo)`,
                    mo: calc.smsTotalMo,
                  },
                  {
                    label: `Voice Minutes (${formatNumber(sim.monthlyVoiceMinutes)} mins/mo)`,
                    mo: calc.voiceTotalMo,
                  },
                ].map((line) => (
                  <div
                    key={line.label}
                    className="flex items-center justify-between gap-2 border-b border-border/60 pb-1.5 last:border-b-0 last:pb-0"
                  >
                    <span className="text-foreground/85">{line.label}</span>
                    <span className="font-mono font-semibold text-foreground">
                      {formatUsd(
                        unitMode === "yearly" ? line.mo * 12 : line.mo
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-4 space-y-2 border-t border-border pt-3 text-xs">
              <div className="flex justify-between font-medium text-muted-foreground">
                <span>Fixed Rent vs Traffic Ratio:</span>
                <span className="font-mono text-foreground">
                  {fixedSharePct}% Fixed / {100 - fixedSharePct}% Traffic
                </span>
              </div>
              {calc.netNewNumbers > 0 ? (
                <div className="flex justify-between font-medium text-amber-800 dark:text-amber-300">
                  <span>
                    First-Month Setup Fee (+{calc.netNewNumbers} new numbers):
                  </span>
                  <span className="font-mono font-bold">
                    +{formatUsd(calc.oneTimeSetupOtc)} one-time
                  </span>
                </div>
              ) : null}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* SECTION 3: COLLAPSIBLE OFFICIAL TELNYX COMPARATIVE LEDGER LINES */}
      <Card className="overflow-hidden">
        <button
          type="button"
          onClick={() => setShowRawLedger((v) => !v)}
          className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-accent/50 cursor-pointer"
        >
          <div>
            <p className="text-sm font-bold text-foreground">
              Raw Telnyx Ledger Lines (/v2/charges_summary — {m.startDate} to{" "}
              {m.endDate})
            </p>
            <p className="text-xs text-muted-foreground">
              Accounting audit view distinguishing existing recurring inventory
              vs newly added items in {m.label}.
            </p>
          </div>
          {showRawLedger ? (
            <ChevronUp className="h-4 w-4 text-muted-foreground" />
          ) : (
            <ChevronDown className="h-4 w-4 text-muted-foreground" />
          )}
        </button>

        {showRawLedger ? (
          <div className="overflow-x-auto border-t border-border">
            <table className="min-w-[880px] w-full text-left text-sm">
              <thead className="border-b border-border bg-muted/70 text-xs font-semibold uppercase tracking-wider text-foreground/80">
                <tr>
                  <th className="px-4 py-2.5">Ledger Line</th>
                  <th className="px-4 py-2.5">Category</th>
                  <th className="px-4 py-2.5 text-right">
                    {m.monthsCount > 1 ? "Avg Active Qty" : "Existing Qty"}
                  </th>
                  <th className="px-4 py-2.5 text-right">Existing MRC</th>
                  <th className="px-4 py-2.5 text-right">New Ordered</th>
                  <th className="px-4 py-2.5 text-right">New Prorated MRC</th>
                  <th className="px-4 py-2.5 text-right">New OTC</th>
                  <th className="px-4 py-2.5 text-right">Period Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.categoryLines.map((line) => (
                  <tr key={line.alias} className="hover:bg-accent/30">
                    <td className="px-4 py-3 font-semibold">{line.name}</td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          line.category === "payment"
                            ? "success"
                            : line.category === "compliance"
                              ? "purple"
                              : line.category === "addon"
                                ? "warning"
                                : "secondary"
                        }
                        className="capitalize"
                      >
                        {line.category}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right font-mono">
                      {line.existingQuantity}
                    </td>
                    <td className="px-4 py-3 text-right font-mono">
                      {line.existingMrc > 0
                        ? formatUsd(line.existingMrc)
                        : "—"}
                    </td>
                    <td className="px-4 py-3 text-right font-mono">
                      {line.newQuantity > 0 ? `+${line.newQuantity}` : "0"}
                    </td>
                    <td className="px-4 py-3 text-right font-mono">
                      {line.newMrc > 0 ? formatUsd(line.newMrc) : "—"}
                    </td>
                    <td className="px-4 py-3 text-right font-mono">
                      {line.newOtc > 0 ? formatUsd(line.newOtc) : "—"}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold">
                      {formatUsd(line.totalAmount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
