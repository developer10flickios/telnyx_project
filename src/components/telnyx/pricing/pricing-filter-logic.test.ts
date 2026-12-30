import { describe, expect, it } from "vitest";
import {
  computeScopedPricingMetrics,
  DEFAULT_PRICING_FILTERS,
  scaleByUnitMode,
  unitSuffix,
} from "./pricing-filter-logic";
import type { TelnyxBillingOverviewResponse } from "@/types/telnyx";

const MOCK_BILLING_RESPONSE: TelnyxBillingOverviewResponse = {
  viewerRole: "ADMIN",
  periodMode: "yearly",
  selectedMonth: "2026-12",
  selectedYear: "last_12m",
  fromMonth: "2026-01",
  toMonth: "2026-12",
  availableMonths: [
    {
      monthKey: "2026-12",
      label: "Dec 2026 (MTD)",
      isCurrentMonth: true,
      totalConsumptionCost: 150,
      paymentsAmount: 160,
    },
  ],
  availableYears: [
    {
      year: "last_12m",
      label: "Last 12 Months (12 mo)",
      monthsCount: 12,
      totalConsumptionCost: 1800,
      paymentsAmount: 1920,
      isRolling12m: true,
    },
  ],
  lastBillingSyncAt: "2026-12-30T10:00:00Z",
  wallet: {
    balance: 84.5,
    currency: "USD",
    creditLimit: 0,
    availableCredit: 84.5,
    pending: 0,
    frozen: 0,
  },
  autoRecharge: {
    id: "ar-1",
    enabled: true,
    thresholdAmount: 25,
    rechargeAmount: 100,
    preference: "credit_card",
    invoiceEnabled: true,
  },
  liveInventorySnapshot: {
    totalNumbers: 2,
    localNumbers: 2,
    vanityNumbers: 0,
    activeCampaigns: 1,
    cnamEnabledNumbers: 1,
    callForwardingNumbers: 0,
    smsEnabledNumbers: 2,
    currentMonthlyFixedRunRate: 12.6,
    avgMonthlySmsSegments: 5000,
    avgMonthlyVoiceMinutes: 120,
    effectiveSmsRatePerSegment: 0.008,
    effectiveSmsBaseRate: 0.004,
    effectiveSmsCarrierRate: 0.004,
    effectiveVoiceRatePerMin: 0.007,
  },
  selectedMonthSummary: {
    periodMode: "yearly",
    monthsCount: 12,
    includedMonths: ["2026-12", "2026-11"],
    monthKey: "2026-12",
    label: "Last 12 Months (Jan 2026 – Dec 2026)",
    startDate: "2026-01-01",
    endDate: "2026-12-30",
    isCurrentMonth: false,
    currency: "USD",
    paymentsAmount: 1920,
    paymentsCount: 19,
    existingMrc: 1400,
    newMrc: 40,
    newOtc: 20,
    surcharges: 0,
    credits: 0,
    totalFixedCost: 1460,
    didMrcTotal: 960,
    addonsMrcTotal: 120,
    cnamMrcTotal: 48,
    callForwardingMrcTotal: 24,
    smsFeatureMrcTotal: 48,
    campaign10DlcMrcTotal: 360,
    smsBaseCost: 140,
    smsCarrierFeeCost: 140,
    smsUsageCost: 280,
    smsParts: 35000,
    smsOutboundCount: 30000,
    smsInboundCount: 5000,
    voiceUsageCost: 60,
    voiceBilledSec: 514200,
    voiceCallCount: 900,
    totalMeteredCost: 340,
    totalConsumptionCost: 1800,
    monthlyAverageSpend: 150,
    monthlyAverageFixed: 121.67,
    monthlyAverageMetered: 28.33,
    annualizedRunRateSpend: 1800,
    netWalletDelta: 120,
    comparison: null,
  },
  trend12m: [],
  productAttribution: [
    {
      product: "Convoia AI",
      numberCount: 1,
      usedNumbers: 1,
      idleOrAvailableNumbers: 0,
      baseDidMrc: 600,
      smsMrc: 24,
      callForwardingMrc: 0,
      cnamMrc: 48,
      otherMrc: 0,
      addonsMrc: 72,
      campaign10DlcShare: 240,
      otcCost: 10,
      fixedTotal: 922,
      smsBaseCost: 100,
      smsCarrierFeeCost: 100,
      smsUsageCost: 200,
      smsParts: 25000,
      voiceUsageCost: 40,
      voiceBilledSec: 340000,
      meteredTotal: 240,
      totalSpend: 1162,
      sharePct: 64.56,
    },
    {
      product: "Convoia CRM",
      numberCount: 1,
      usedNumbers: 0,
      idleOrAvailableNumbers: 1,
      baseDidMrc: 360,
      smsMrc: 24,
      callForwardingMrc: 24,
      cnamMrc: 0,
      otherMrc: 0,
      addonsMrc: 48,
      campaign10DlcShare: 120,
      otcCost: 10,
      fixedTotal: 538,
      smsBaseCost: 40,
      smsCarrierFeeCost: 40,
      smsUsageCost: 80,
      smsParts: 10000,
      voiceUsageCost: 20,
      voiceBilledSec: 174200,
      meteredTotal: 100,
      totalSpend: 638,
      sharePct: 35.44,
    },
  ],
  categoryLines: [],
  rateCard: [],
  numberCharges: [
    {
      phoneDigits: "12061110001",
      phoneNumber: "+12061110001",
      chargeType: "long-code-number",
      product: "Convoia AI",
      usageStatus: "used",
      doNotRelease: true,
      campaignId: "camp-1",
      profileName: "AI Messaging",
      tags: ["prod", "vip"],
      voiceForwardingEnabled: false,
      cnamListingEnabled: true,
      monthsBilled: 12,
      avgMonthlyMrc: 1.5,
      annualizedMrc: 18.0,
      baseDidMrc: 12,
      smsMrc: 1.2,
      callForwardingMrc: 0,
      cnamMrc: 4.8,
      otherMrc: 0,
      otcCost: 0,
      totalMrc: 18,
      usage30dCost: 2.5,
      outbound30d: 300,
      inbound30d: 50,
      calls30d: 0,
      totalMonthlyWithUsage: 20.5,
    },
    {
      phoneDigits: "12061110002",
      phoneNumber: "+12061110002",
      chargeType: "long-code-number",
      product: "Convoia CRM",
      usageStatus: "idle_30d",
      doNotRelease: false,
      campaignId: "camp-1",
      profileName: "CRM Messaging",
      tags: ["legacy"],
      voiceForwardingEnabled: true,
      cnamListingEnabled: false,
      monthsBilled: 12,
      avgMonthlyMrc: 1.3,
      annualizedMrc: 15.6,
      baseDidMrc: 12,
      smsMrc: 1.2,
      callForwardingMrc: 2.4,
      cnamMrc: 0,
      otherMrc: 0,
      otcCost: 0,
      totalMrc: 15.6,
      usage30dCost: 0,
      outbound30d: 0,
      inbound30d: 0,
      calls30d: 0,
      totalMonthlyWithUsage: 15.6,
    },
  ],
  invoices: [],
  billingGroups: [],
  optimizer: {
    totalPotentialMonthlySavings: 1.7,
    totalPotentialAnnualSavings: 20.4,
    unusedCnam: {
      count: 1,
      monthlySavings: 0.4,
      items: [
        {
          phoneNumber: "+12061110001",
          phoneDigits: "12061110001",
          product: "Convoia AI",
          usageStatus: "used",
          doNotRelease: true,
          lastUsedAt: "2026-12-25T00:00:00Z",
          outbound30d: 300,
          inbound30d: 50,
          calls30d: 0,
          monthlySavings: 0.4,
          currentTotalMrc: 1.5,
          detail: "Unused CNAM",
        },
      ],
    },
    unusedCallForwarding: { count: 0, monthlySavings: 0, items: [] },
    idleUnlockedNumbers: {
      count: 1,
      monthlySavings: 1.3,
      items: [
        {
          phoneNumber: "+12061110002",
          phoneDigits: "12061110002",
          product: "Convoia CRM",
          usageStatus: "idle_30d",
          doNotRelease: false,
          lastUsedAt: null,
          outbound30d: 0,
          inbound30d: 0,
          calls30d: 0,
          monthlySavings: 1.3,
          currentTotalMrc: 1.3,
          detail: "Idle number",
        },
      ],
    },
    advisories: [],
  },
};

describe("Pricing Hub Smart Filter & Unit Scaling Logic", () => {
  it("returns full unfiltered yearly totals by default", () => {
    const out = computeScopedPricingMetrics(
      MOCK_BILLING_RESPONSE,
      DEFAULT_PRICING_FILTERS
    );
    expect(out.isScoped).toBe(false);
    expect(out.totalSpend).toBe(1800);
    expect(out.monthlyAverageSpend).toBe(150);
    expect(out.filteredProducts).toHaveLength(2);
    expect(out.filteredNumbers).toHaveLength(2);
    expect(out.donutSlices.length).toBeGreaterThanOrEqual(5);
  });

  it("scopes KPIs, numbers, and optimizer savings when filtering by project and cost category", () => {
    const out = computeScopedPricingMetrics(MOCK_BILLING_RESPONSE, {
      ...DEFAULT_PRICING_FILTERS,
      projectFilter: "Convoia AI",
      costCategory: "addons",
    });
    expect(out.isScoped).toBe(true);
    expect(out.totalSpend).toBe(72); // Convoia AI paid add-ons across 12m
    expect(out.filteredProducts).toHaveLength(1);
    expect(out.filteredNumbers).toHaveLength(1);
    expect(out.scopedOptimizer.totalPotentialMonthlySavings).toBe(0.4);
    expect(out.scopedOptimizer.totalPotentialAnnualSavings).toBe(4.8);
  });

  it("filters numbers by health, tags, and scales monthly values to yearly (/yr)", () => {
    const idleOnly = computeScopedPricingMetrics(MOCK_BILLING_RESPONSE, {
      ...DEFAULT_PRICING_FILTERS,
      healthFilter: "idle_30d",
      tagFilter: "legacy",
    });
    expect(idleOnly.filteredNumbers).toHaveLength(1);
    expect(idleOnly.filteredNumbers[0].phoneNumber).toBe("+12061110002");

    expect(scaleByUnitMode(10, "monthly")).toBe(10);
    expect(scaleByUnitMode(10, "yearly")).toBe(120);
    expect(unitSuffix("monthly")).toBe("/mo");
    expect(unitSuffix("yearly")).toBe("/yr");
  });
});
