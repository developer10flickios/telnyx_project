import type {
  BillingCostCategoryFilter,
  BillingMonthTrendPoint,
  BillingNumberChargeRow,
  BillingNumberHealthFilter,
  BillingPeriodMode,
  CostOptimizationCandidate,
  CostOptimizationSummary,
  PricingUnitMode,
  ProductCostAttributionRow,
  TelnyxBillingOverviewResponse,
} from "@/types/telnyx";

export type PricingSortOrder =
  | "total_desc"
  | "fixed_desc"
  | "usage_desc"
  | "savings_desc";

export interface PricingHubFilterState {
  projectFilter: string;
  costCategory: BillingCostCategoryFilter;
  healthFilter: BillingNumberHealthFilter;
  tagFilter: string;
  profileFilter: string;
  sortBy: PricingSortOrder;
}

export const DEFAULT_PRICING_FILTERS: PricingHubFilterState = {
  projectFilter: "all",
  costCategory: "all",
  healthFilter: "all",
  tagFilter: "all",
  profileFilter: "all",
  sortBy: "total_desc",
};

export const COST_CATEGORY_OPTIONS: Array<{
  value: BillingCostCategoryFilter;
  label: string;
  shortLabel: string;
  plainHint: string;
}> = [
  {
    value: "all",
    label: "All Cost Categories",
    shortLabel: "All Costs",
    plainHint: "Fixed monthly rent + setup fees + SMS & voice traffic",
  },
  {
    value: "fixed",
    label: "Fixed Monthly Rent (All MRC + OTC)",
    shortLabel: "Fixed Rent",
    plainHint: "Numbers, 10DLC compliance, add-ons, and one-time setup",
  },
  {
    value: "usage",
    label: "Pay-As-You-Go Traffic (SMS + Voice)",
    shortLabel: "Traffic Usage",
    plainHint: "Metered SMS segments, carrier fees, and voice minutes",
  },
  {
    value: "dids",
    label: "Phone Numbers Line Rent Only",
    shortLabel: "Phone Numbers",
    plainHint: "Base monthly rent for Local ($1/mo) & Vanity ($2/mo) numbers",
  },
  {
    value: "addons",
    label: "Paid Add-ons (CNAM / Call Fwd / SMS)",
    shortLabel: "Paid Add-ons",
    plainHint: "CNAM Caller ID ($0.40), Call Forwarding ($0.20), SMS ($0.10)",
  },
  {
    value: "10dlc",
    label: "10DLC Carrier Compliance ($10/campaign)",
    shortLabel: "10DLC Compliance",
    plainHint: "US mobile carrier campaign registration monthly fees",
  },
  {
    value: "otc",
    label: "One-Time Number Setup Fees (OTC)",
    shortLabel: "Setup Fees",
    plainHint: "Upfront provisioning fee when buying new numbers",
  },
];

export const NUMBER_HEALTH_OPTIONS: Array<{
  value: BillingNumberHealthFilter;
  label: string;
}> = [
  { value: "all", label: "All Number Health" },
  { value: "used", label: "Active / In-Use Numbers" },
  { value: "idle_30d", label: "Idle 30d+ (Wasted Spend)" },
  { value: "available", label: "Available / Spare Pool" },
  { value: "protected", label: "Protected (Locked)" },
];

export const PERIOD_MODE_OPTIONS: Array<{
  value: BillingPeriodMode;
  label: string;
}> = [
  { value: "monthly", label: "Monthly" },
  { value: "quarterly", label: "3M Quarter" },
  { value: "semiannual", label: "6 Months" },
  { value: "yearly", label: "Yearly" },
  { value: "custom", label: "Custom" },
];

export function countActiveScopeFilters(f: PricingHubFilterState): number {
  let count = 0;
  if (f.projectFilter !== "all") count += 1;
  if (f.costCategory !== "all") count += 1;
  if (f.healthFilter !== "all") count += 1;
  if (f.tagFilter !== "all") count += 1;
  if (f.profileFilter !== "all") count += 1;
  return count;
}

export function getProductCategorySpend(
  row: ProductCostAttributionRow,
  cat: BillingCostCategoryFilter
): number {
  switch (cat) {
    case "fixed":
      return row.fixedTotal;
    case "usage":
      return row.meteredTotal;
    case "dids":
      return row.baseDidMrc;
    case "addons":
      return row.addonsMrc;
    case "10dlc":
      return row.campaign10DlcShare;
    case "otc":
      return row.otcCost;
    case "all":
    default:
      return row.totalSpend;
  }
}

export function getNumberCategorySpend(
  row: BillingNumberChargeRow,
  cat: BillingCostCategoryFilter
): number {
  switch (cat) {
    case "fixed":
      return row.totalMrc + row.otcCost;
    case "usage":
      return row.usage30dCost;
    case "dids":
      return row.baseDidMrc;
    case "addons":
      return row.smsMrc + row.callForwardingMrc + row.cnamMrc + row.otherMrc;
    case "10dlc":
      return 0;
    case "otc":
      return row.otcCost;
    case "all":
    default:
      return row.totalMonthlyWithUsage;
  }
}

export function matchesNumberHealth(
  row: Pick<BillingNumberChargeRow, "usageStatus" | "doNotRelease">,
  health: BillingNumberHealthFilter
): boolean {
  if (health === "all") return true;
  if (health === "protected") return Boolean(row.doNotRelease);
  return row.usageStatus === health;
}

export interface CostBreakdownSlice {
  id: string;
  categoryKey: BillingCostCategoryFilter;
  label: string;
  plainSubtitle: string;
  amount: number;
  pct: number;
  color: string;
}

export interface ScopedPricingMetrics {
  isScoped: boolean;
  totalSpend: number;
  fixedSpend: number;
  meteredSpend: number;
  didSpend: number;
  addonsSpend: number;
  dlcSpend: number;
  otcSpend: number;
  smsUsageSpend: number;
  smsCarrierFeeSpend: number;
  smsParts: number;
  voiceUsageSpend: number;
  voiceBilledSec: number;
  monthlyAverageSpend: number;
  monthlyRunRate: number;
  annualizedRunRate: number;
  filteredProducts: ProductCostAttributionRow[];
  filteredNumbers: BillingNumberChargeRow[];
  scopedOptimizer: CostOptimizationSummary;
  donutSlices: CostBreakdownSlice[];
  filteredTrend: Array<
    BillingMonthTrendPoint & {
      focusedSpend: number;
    }
  >;
}

export function computeScopedPricingMetrics(
  data: TelnyxBillingOverviewResponse,
  filters: PricingHubFilterState
): ScopedPricingMetrics {
  const m = data.selectedMonthSummary;
  const monthsCount = Math.max(1, m.monthsCount || 1);

  const numberScopeActive =
    filters.healthFilter !== "all" ||
    filters.tagFilter !== "all" ||
    filters.profileFilter !== "all";
  const isScoped =
    filters.projectFilter !== "all" ||
    filters.costCategory !== "all" ||
    numberScopeActive;

  // 1. Filter and sort numbers
  const savingsByDigits = new Map<string, number>();
  for (const item of data.optimizer.idleUnlockedNumbers.items) {
    savingsByDigits.set(item.phoneDigits, item.monthlySavings);
  }
  for (const item of data.optimizer.unusedCnam.items) {
    if (!savingsByDigits.has(item.phoneDigits)) {
      savingsByDigits.set(
        item.phoneDigits,
        (savingsByDigits.get(item.phoneDigits) ?? 0) + item.monthlySavings
      );
    }
  }
  for (const item of data.optimizer.unusedCallForwarding.items) {
    if (!savingsByDigits.has(item.phoneDigits)) {
      savingsByDigits.set(
        item.phoneDigits,
        (savingsByDigits.get(item.phoneDigits) ?? 0) + item.monthlySavings
      );
    }
  }

  const filteredNumbers = data.numberCharges
    .filter((r) => {
      if (
        filters.projectFilter !== "all" &&
        r.product !== filters.projectFilter
      ) {
        return false;
      }
      if (!matchesNumberHealth(r, filters.healthFilter)) {
        return false;
      }
      if (
        filters.tagFilter !== "all" &&
        !(r.tags ?? []).includes(filters.tagFilter)
      ) {
        return false;
      }
      if (
        filters.profileFilter !== "all" &&
        (r.profileName || "No Profile") !== filters.profileFilter
      ) {
        return false;
      }
      if (filters.costCategory === "addons") {
        const addonSum =
          r.smsMrc + r.callForwardingMrc + r.cnamMrc + r.otherMrc;
        if (
          addonSum <= 0 &&
          !r.cnamListingEnabled &&
          !r.voiceForwardingEnabled
        ) {
          return false;
        }
      } else if (filters.costCategory === "otc" && r.otcCost <= 0) {
        return false;
      } else if (filters.costCategory === "usage" && r.usage30dCost <= 0) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (filters.sortBy === "fixed_desc") {
        return b.totalMrc + b.otcCost - (a.totalMrc + a.otcCost);
      }
      if (filters.sortBy === "usage_desc") {
        return b.usage30dCost - a.usage30dCost;
      }
      if (filters.sortBy === "savings_desc") {
        const sa = savingsByDigits.get(a.phoneDigits) ?? 0;
        const sb = savingsByDigits.get(b.phoneDigits) ?? 0;
        if (sb !== sa) return sb - sa;
      }
      return (
        getNumberCategorySpend(b, filters.costCategory) -
        getNumberCategorySpend(a, filters.costCategory)
      );
    });

  // 2. Filter and sort products
  const filteredProducts = data.productAttribution
    .filter((p) =>
      filters.projectFilter === "all"
        ? true
        : p.product === filters.projectFilter
    )
    .sort((a, b) => {
      if (filters.sortBy === "fixed_desc") return b.fixedTotal - a.fixedTotal;
      if (filters.sortBy === "usage_desc")
        return b.meteredTotal - a.meteredTotal;
      return (
        getProductCategorySpend(b, filters.costCategory) -
        getProductCategorySpend(a, filters.costCategory)
      );
    });

  // 3. Base spend components before CostCategory narrowing
  let didSpend = m.didMrcTotal;
  let addonsSpend = m.addonsMrcTotal;
  let dlcSpend = m.campaign10DlcMrcTotal;
  let otcSpend = m.newOtc;
  let smsUsageSpend = m.smsUsageCost;
  let smsCarrierFeeSpend = m.smsCarrierFeeCost;
  let smsParts = m.smsParts;
  let voiceUsageSpend = m.voiceUsageCost;
  let voiceBilledSec = m.voiceBilledSec;

  if (numberScopeActive) {
    didSpend = filteredNumbers.reduce((s, r) => s + r.baseDidMrc, 0);
    addonsSpend = filteredNumbers.reduce(
      (s, r) => s + r.smsMrc + r.callForwardingMrc + r.cnamMrc + r.otherMrc,
      0
    );
    otcSpend = filteredNumbers.reduce((s, r) => s + r.otcCost, 0);
    dlcSpend =
      filters.projectFilter !== "all" && filteredProducts[0]
        ? filteredProducts[0].campaign10DlcShare *
          (filteredNumbers.length /
            Math.max(1, filteredProducts[0].numberCount))
        : 0;
    const usageSum = filteredNumbers.reduce((s, r) => s + r.usage30dCost, 0);
    smsUsageSpend = usageSum;
    smsCarrierFeeSpend = 0;
    smsParts = filteredNumbers.reduce(
      (s, r) => s + r.outbound30d + r.inbound30d,
      0
    );
    voiceUsageSpend = 0;
    voiceBilledSec = 0;
  } else if (filters.projectFilter !== "all") {
    const p = filteredProducts[0];
    didSpend = p?.baseDidMrc ?? 0;
    addonsSpend = p?.addonsMrc ?? 0;
    dlcSpend = p?.campaign10DlcShare ?? 0;
    otcSpend = p?.otcCost ?? 0;
    smsUsageSpend = p?.smsUsageCost ?? 0;
    smsCarrierFeeSpend = p?.smsCarrierFeeCost ?? 0;
    smsParts = p?.smsParts ?? 0;
    voiceUsageSpend = p?.voiceUsageCost ?? 0;
    voiceBilledSec = p?.voiceBilledSec ?? 0;
  }

  // Apply CostCategory filter mask
  const cat = filters.costCategory;
  if (cat === "fixed") {
    smsUsageSpend = 0;
    smsCarrierFeeSpend = 0;
    voiceUsageSpend = 0;
  } else if (cat === "usage") {
    didSpend = 0;
    addonsSpend = 0;
    dlcSpend = 0;
    otcSpend = 0;
  } else if (cat === "dids") {
    addonsSpend = 0;
    dlcSpend = 0;
    otcSpend = 0;
    smsUsageSpend = 0;
    smsCarrierFeeSpend = 0;
    voiceUsageSpend = 0;
  } else if (cat === "addons") {
    didSpend = 0;
    dlcSpend = 0;
    otcSpend = 0;
    smsUsageSpend = 0;
    smsCarrierFeeSpend = 0;
    voiceUsageSpend = 0;
  } else if (cat === "10dlc") {
    didSpend = 0;
    addonsSpend = 0;
    otcSpend = 0;
    smsUsageSpend = 0;
    smsCarrierFeeSpend = 0;
    voiceUsageSpend = 0;
  } else if (cat === "otc") {
    didSpend = 0;
    addonsSpend = 0;
    dlcSpend = 0;
    smsUsageSpend = 0;
    smsCarrierFeeSpend = 0;
    voiceUsageSpend = 0;
  }

  const fixedSpend =
    !isScoped && cat === "all"
      ? m.totalFixedCost
      : didSpend + addonsSpend + dlcSpend + otcSpend;
  const meteredSpend =
    !isScoped && cat === "all"
      ? m.totalMeteredCost
      : smsUsageSpend + voiceUsageSpend;
  const totalSpend =
    !isScoped && cat === "all"
      ? m.totalConsumptionCost
      : fixedSpend + meteredSpend;

  const monthlyAverageSpend = totalSpend / monthsCount;
  const annualizedRunRate = !isScoped
    ? m.annualizedRunRateSpend
    : monthlyAverageSpend * 12;
  const monthlyRunRate = annualizedRunRate / 12;

  // 4. Cost Breakdown Donut Slices
  const rawSlices: Array<Omit<CostBreakdownSlice, "pct">> = [
    {
      id: "dids",
      categoryKey: "dids",
      label: "Phone Numbers (Local & Vanity)",
      plainSubtitle: "Monthly line rent ($1 local · $2 vanity)",
      amount: Math.max(0, didSpend),
      color: "#3b82f6",
    },
    {
      id: "10dlc",
      categoryKey: "10dlc",
      label: "10DLC Carrier Compliance",
      plainSubtitle: "US carrier SMS campaign registration ($10/mo each)",
      amount: Math.max(0, dlcSpend),
      color: "#ec4899",
    },
    {
      id: "addons",
      categoryKey: "addons",
      label: "Paid Number Add-ons",
      plainSubtitle: "CNAM Caller ID ($0.40), Call Fwd ($0.20), SMS ($0.10)",
      amount: Math.max(0, addonsSpend),
      color: "#8b5cf6",
    },
    {
      id: "sms",
      categoryKey: "usage",
      label: "SMS Traffic & Carrier Fees",
      plainSubtitle: "Pay-per-segment Telnyx base + mobile carrier fees",
      amount: Math.max(0, smsUsageSpend),
      color: "#0ea5e9",
    },
    {
      id: "voice",
      categoryKey: "usage",
      label: "Voice Call Minutes",
      plainSubtitle: "Inbound, outbound & forwarded call minutes",
      amount: Math.max(0, voiceUsageSpend),
      color: "#14b8a6",
    },
    {
      id: "otc",
      categoryKey: "otc",
      label: "New Number Setup (OTC)",
      plainSubtitle: "One-time purchase fee for newly bought numbers",
      amount: Math.max(0, otcSpend),
      color: "#f59e0b",
    },
  ];

  const sliceSum = rawSlices.reduce((s, x) => s + x.amount, 0);
  const donutSlices: CostBreakdownSlice[] = rawSlices
    .filter((x) => x.amount > 0)
    .sort((a, b) => b.amount - a.amount)
    .map((x) => ({
      ...x,
      pct: sliceSum > 0 ? Math.round((x.amount / sliceSum) * 1000) / 10 : 0,
    }));

  // 5. Scope Cost Optimizer to active project/health if filtered
  const filterCandidate = (c: CostOptimizationCandidate) => {
    if (
      filters.projectFilter !== "all" &&
      c.product !== filters.projectFilter
    ) {
      return false;
    }
    if (!matchesNumberHealth(c, filters.healthFilter)) {
      return false;
    }
    return true;
  };

  const cnamItems = data.optimizer.unusedCnam.items.filter(filterCandidate);
  const cfItems =
    data.optimizer.unusedCallForwarding.items.filter(filterCandidate);
  const idleItems =
    data.optimizer.idleUnlockedNumbers.items.filter(filterCandidate);

  const cnamMo = cnamItems.reduce((s, i) => s + i.monthlySavings, 0);
  const cfMo = cfItems.reduce((s, i) => s + i.monthlySavings, 0);
  const idleMo = idleItems.reduce((s, i) => s + i.monthlySavings, 0);
  const idleSet = new Set(idleItems.map((i) => i.phoneDigits));
  let dedupMo = idleMo;
  for (const i of cnamItems) {
    if (!idleSet.has(i.phoneDigits)) dedupMo += i.monthlySavings;
  }
  for (const i of cfItems) {
    if (!idleSet.has(i.phoneDigits)) dedupMo += i.monthlySavings;
  }

  const scopedOptimizer: CostOptimizationSummary = {
    totalPotentialMonthlySavings: Math.round(dedupMo * 100) / 100,
    totalPotentialAnnualSavings: Math.round(dedupMo * 12 * 100) / 100,
    unusedCnam: {
      count: cnamItems.length,
      monthlySavings: Math.round(cnamMo * 100) / 100,
      items: cnamItems,
    },
    unusedCallForwarding: {
      count: cfItems.length,
      monthlySavings: Math.round(cfMo * 100) / 100,
      items: cfItems,
    },
    idleUnlockedNumbers: {
      count: idleItems.length,
      monthlySavings: Math.round(idleMo * 100) / 100,
      items: idleItems,
    },
    advisories: data.optimizer.advisories,
  };

  // 6. Trend points annotated with category-focused spend
  const projectShareRatio =
    filters.projectFilter !== "all" && m.totalConsumptionCost > 0
      ? Math.min(
          1,
          (filteredProducts[0]?.totalSpend ?? 0) / m.totalConsumptionCost
        )
      : 1;

  const filteredTrend = data.trend12m.map((pt) => {
    let base = pt.totalConsumptionCost;
    if (cat === "fixed") base = pt.totalFixedCost;
    else if (cat === "usage") base = pt.totalMeteredCost;
    else if (cat === "dids") base = pt.didMrc;
    else if (cat === "addons") base = pt.addonsMrc;
    else if (cat === "10dlc") base = pt.campaign10DlcMrc;
    else if (cat === "otc") base = pt.otcAndOtherFixed;

    return {
      ...pt,
      focusedSpend: Math.round(base * projectShareRatio * 100) / 100,
    };
  });

  return {
    isScoped,
    totalSpend,
    fixedSpend,
    meteredSpend,
    didSpend,
    addonsSpend,
    dlcSpend,
    otcSpend,
    smsUsageSpend,
    smsCarrierFeeSpend,
    smsParts,
    voiceUsageSpend,
    voiceBilledSec,
    monthlyAverageSpend,
    monthlyRunRate,
    annualizedRunRate,
    filteredProducts,
    filteredNumbers,
    scopedOptimizer,
    donutSlices,
    filteredTrend,
  };
}

export function scaleByUnitMode(
  monthlyValue: number,
  unitMode: PricingUnitMode
): number {
  return unitMode === "yearly" ? monthlyValue * 12 : monthlyValue;
}

export function unitSuffix(unitMode: PricingUnitMode): "/mo" | "/yr" {
  return unitMode === "yearly" ? "/yr" : "/mo";
}
