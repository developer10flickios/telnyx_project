import { describe, expect, it } from "vitest";
import {
  buildFallbackNumberCostBreakdown,
  buildLastNMonthWindows,
  computeCostOptimizations,
  computeProductCostAttribution,
  parseCdrUsageReportRows,
  parseChargesBreakdownRows,
  parseChargesSummaryPayload,
  parseMdrUsageReportRows,
} from "./billing-math";
import type { TelnyxNumberRow } from "@/types/telnyx";

function makeMockNumber(
  overrides: Partial<TelnyxNumberRow> & {
    phoneDigits: string;
    phoneNumber: string;
    product: string;
  }
): TelnyxNumberRow {
  const cb =
    overrides.costBreakdown ??
    buildFallbackNumberCostBreakdown({
      monthlyCost: overrides.monthlyCost ?? 1.0,
      phoneNumberType: overrides.phoneNumberType ?? "local",
      messagingProfileId: overrides.messagingProfileId ?? "prof-1",
      voiceForwardingEnabled: overrides.voiceForwardingEnabled ?? false,
      voiceForwardsTo: overrides.voiceForwardsTo ?? null,
      cnamListingEnabled: overrides.cnamListingEnabled ?? false,
    });

  return {
    telnyxPhoneId: "id-" + overrides.phoneDigits,
    status: "active",
    phoneNumberType: "local",
    purchasedAt: "2026-01-01T00:00:00Z",
    monthlyCost: cb.totalMrc,
    costBreakdown: cb,
    messagingProfileId: "prof-1",
    profileName: "Default Profile",
    profileEnabled: true,
    webhookUrl: null,
    webhookFailoverUrl: null,
    autoProduct: overrides.product,
    productOverride: null,
    usageStatus: "used",
    usageStatusOverride: null,
    activityBucket: "used_7d",
    campaignId: null,
    campaignName: null,
    campaignAssignmentStatus: null,
    tmobileStatus: null,
    attStatus: null,
    voiceForwardingEnabled: false,
    voiceForwardsTo: null,
    voiceForwardingType: null,
    cnamListingEnabled: false,
    cnamListingDetails: null,
    connectionId: null,
    connectionName: null,
    telnyxTags: [],
    customTags: [],
    customerReference: null,
    purposeNote: null,
    assignedOwnerLabel: null,
    doNotRelease: false,
    lastUsedAt: "2026-12-25T10:00:00Z",
    lastUsedChannel: "outbound_sms",
    lastInbound: null,
    lastOutbound: null,
    lastVoice: null,
    outboundCountTotal: 10,
    inboundCountTotal: 2,
    callCountTotal: 0,
    outboundCount30d: 10,
    inboundCount30d: 2,
    callCount30d: 0,
    cost30d: 0.12,
    liveHydratedAt: null,
    ...overrides,
  };
}

describe("Telnyx billing ledger & usage parsers", () => {
  it("builds 12 chronological month windows accurately", () => {
    const windows = buildLastNMonthWindows(
      12,
      new Date("2026-12-29T12:00:00Z")
    );
    expect(windows).toHaveLength(12);
    expect(windows[0].monthKey).toBe("2026-12");
    expect(windows[0].isCurrentMonth).toBe(true);
    expect(windows[0].endDate).toBe("2026-12-29");
    expect(windows[1].monthKey).toBe("2026-11");
    expect(windows[1].endDate).toBe("2026-11-30");
    expect(windows[11].monthKey).toBe("2026-01");
  });

  it("normalizes negative Telnyx charges_breakdown MRC, partial-MRC, and OTC items per number", () => {
    const rows = parseChargesBreakdownRows([
      {
        tn: "+12062315887",
        charge_type: "long-code-number",
        services: [
          { cost_type: "mrc", name: "numbers", cost: "-1.00000" },
          { cost_type: "mrc", name: "call-forwarding", cost: "-0.20000" },
          { cost_type: "mrc", name: "CNAM", cost: "-0.40000" },
          { cost_type: "mrc", name: "SMS", cost: "-0.10000" },
          { cost_type: "otc", name: "numbers", cost: "-0.79000" },
        ],
      },
      {
        tn: "+12068009999",
        charge_type: "long-code-vanity-number",
        services: [{ cost_type: "mrc", name: "numbers", cost: "-2.00000" }],
      },
    ]);

    expect(rows).toHaveLength(2);
    const vanity = rows.find((r) => r.phoneDigits === "12068009999")!;
    expect(vanity.baseDidMrc).toBe(2.0);
    expect(vanity.totalMrc).toBe(2.0);

    const local = rows.find((r) => r.phoneDigits === "12062315887")!;
    expect(local.baseDidMrc).toBe(1.0);
    expect(local.callForwardingMrc).toBe(0.2);
    expect(local.cnamMrc).toBe(0.4);
    expect(local.smsMrc).toBe(0.1);
    expect(local.otcCost).toBe(0.79);
    expect(local.totalMrc).toBe(1.7);
  });

  it("parses charges_summary comparative & simple lines accurately", () => {
    const summary = parseChargesSummaryPayload({
      currency: "USD",
      total: {
        payments: "342.71",
        existing_mrc: "-135.43",
        new_mrc: "-3.93",
        new_otc: "-3.16",
        surcharges: "0.00",
        credits: "0.00",
      },
      summary: {
        lines: [
          {
            alias: "local",
            name: "Local DIDs",
            type: "comparative",
            existing_this_month: { quantity: 77, mrc: "-71.33" },
            new_this_month: { quantity: 4, mrc: "-2.13", otc: "-3.16" },
          },
          {
            alias: "10dlc",
            name: "10DLC",
            type: "comparative",
            existing_this_month: { quantity: 4, mrc: "-40.00" },
            new_this_month: { quantity: 0, mrc: "0.00", otc: "0.00" },
          },
          {
            alias: "cnam",
            name: "CNAM",
            type: "comparative",
            existing_this_month: { quantity: 18, mrc: "-7.20" },
            new_this_month: { quantity: 4, mrc: "-1.08", otc: "0.00" },
          },
          {
            alias: "payments",
            name: "Payments",
            type: "simple",
            quantity: 12,
            amount: "342.71",
          },
        ],
      },
    });

    expect(summary.paymentsAmount).toBe(342.71);
    expect(summary.paymentsCount).toBe(12);
    expect(summary.totalFixedCost).toBe(142.52);
    expect(summary.campaign10DlcMrcTotal).toBe(40);
    expect(summary.campaign10DlcQuantity).toBe(4);
    expect(summary.cnamMrcTotal).toBe(8.28);
  });

  it("splits MDR synchronous usage report into Telnyx base cost vs carrier passthrough fees", () => {
    const parsed = parseMdrUsageReportRows([
      {
        profile_id: "prof-reviews",
        profile_name: "Convoia Reviews",
        direction: "outbound",
        message_type: "SMS",
        sent: "1000",
        delivered: "995",
        received: "0",
        parts: "1000",
        cost: "8.2000",
        carrier_passthrough_fee: "4.2000",
      },
    ]);

    expect(parsed.smsUsageCost).toBe(8.2);
    expect(parsed.smsCarrierFeeCost).toBe(4.2);
    expect(parsed.smsBaseCost).toBe(4.0);
    expect(parsed.smsParts).toBe(1000);
  });

  it("parses CDR synchronous usage report rows", () => {
    const parsed = parseCdrUsageReportRows([
      {
        connection_id: "conn-1",
        connection_name: "Reviews Voice",
        direction: "Inbound",
        total_calls: 15,
        billable_calls: 12,
        billed_duration: 600,
        cost: "0.4200",
      },
    ]);
    expect(parsed.voiceUsageCost).toBe(0.42);
    expect(parsed.voiceBilledSec).toBe(600);
    expect(parsed.voiceCallCount).toBe(15);
  });
});

describe("Product Cost Attribution & Cost Optimizer", () => {
  it("splits 10DLC campaign fees proportionally across products and assigns empty campaigns to Unassigned", () => {
    const n1 = makeMockNumber({
      phoneDigits: "12061110001",
      phoneNumber: "+12061110001",
      product: "Convoia Reviews",
    });
    const n2 = makeMockNumber({
      phoneDigits: "12061110002",
      phoneNumber: "+12061110002",
      product: "Convoia Reviews",
    });
    const n3 = makeMockNumber({
      phoneDigits: "12061110003",
      phoneNumber: "+12061110003",
      product: "Convoia Chat",
    });
    const n4 = makeMockNumber({
      phoneDigits: "12061110004",
      phoneNumber: "+12061110004",
      product: "Convoia Chat",
    });

    const productByDigits = new Map([
      ["12061110001", "Convoia Reviews"],
      ["12061110002", "Convoia Reviews"],
      ["12061110003", "Convoia Chat"],
      ["12061110004", "Convoia Chat"],
    ]);

    const attribution = computeProductCostAttribution({
      numberBreakdowns: [
        {
          phoneDigits: "12061110001",
          phoneNumber: "+12061110001",
          chargeType: "long-code-number",
          baseDidMrc: 1,
          smsMrc: 0.1,
          callForwardingMrc: 0,
          cnamMrc: 0.4,
          otherMrc: 0,
          otcCost: 0,
          totalMrc: 1.5,
        },
        {
          phoneDigits: "12061110003",
          phoneNumber: "+12061110003",
          chargeType: "long-code-number",
          baseDidMrc: 1,
          smsMrc: 0.1,
          callForwardingMrc: 0.2,
          cnamMrc: 0,
          otherMrc: 0,
          otcCost: 0,
          totalMrc: 1.3,
        },
      ],
      liveNumbers: [n1, n2, n3, n4],
      productByDigits,
      campaigns: [
        {
          // Campaign 1 ($10): 3 Reviews numbers (75% = $7.50) + 1 Chat number (25% = $2.50) => wait, let's pass 2 Reviews + 2 Chat = $5 each
          campaignId: "camp-shared",
          status: "MNO_PROVISIONED",
          monthlyFee: 10,
          assignedNumbers: [
            "+12061110001",
            "+12061110002",
            "+12061110003",
            "+12061110004",
          ],
        },
        {
          // Campaign 2 ($10): 0 assigned numbers -> $10 goes to Unassigned
          campaignId: "camp-empty",
          status: "ACTIVE",
          monthlyFee: 10,
          assignedNumbers: [],
        },
      ],
      ledger10DlcTotal: 20,
      smsByProfile: [
        {
          profileId: "prof-rev",
          profileName: "Reviews",
          direction: "outbound",
          messageType: "SMS",
          sent: 100,
          delivered: 100,
          received: 0,
          parts: 100,
          baseCost: 0.4,
          carrierFeeCost: 0.4,
          totalCost: 0.8,
        },
      ],
      productByProfileId: new Map([["prof-rev", "Convoia Reviews"]]),
      voiceByConnection: [],
      productByConnectionId: new Map(),
      productByConnectionName: new Map(),
    });

    const reviews = attribution.find((r) => r.product === "Convoia Reviews")!;
    const chat = attribution.find((r) => r.product === "Convoia Chat")!;
    const unassigned = attribution.find((r) => r.product === "Unassigned")!;

    expect(reviews.campaign10DlcShare).toBe(5.0);
    expect(chat.campaign10DlcShare).toBe(5.0);
    expect(unassigned.campaign10DlcShare).toBe(10.0);
    expect(reviews.smsUsageCost).toBe(0.8);
    expect(reviews.addonsMrc).toBe(0.5); // 0.10 SMS + 0.40 CNAM
  });

  it("deduplicates Cost Optimizer savings across idle unlocked numbers and unused CNAM/CF add-ons", () => {
    // Active SMS number with unused CNAM ($0.40/mo)
    const activeWithCnam = makeMockNumber({
      phoneDigits: "12062220001",
      phoneNumber: "+12062220001",
      product: "Convoia Reviews",
      usageStatus: "used",
      cnamListingEnabled: true,
      callCount30d: 0,
    });

    // Idle unlocked number that ALSO has CNAM + CF ($1.00 + $0.10 + $0.20 + $0.40 = $1.70/mo)
    const idleUnlockedWithBoth = makeMockNumber({
      phoneDigits: "12062220002",
      phoneNumber: "+12062220002",
      product: "Convoia Chat",
      usageStatus: "idle_30d",
      activityBucket: "idle_30d_plus",
      doNotRelease: false,
      cnamListingEnabled: true,
      voiceForwardingEnabled: true,
      voiceForwardsTo: "+12069990000",
      outboundCount30d: 0,
      inboundCount30d: 0,
      callCount30d: 0,
    });

    // Brand-new spare number (< 30d old) should NOT be flagged for deletion yet
    const brandNewSpare = makeMockNumber({
      phoneDigits: "12062220003",
      phoneNumber: "+12062220003",
      product: "Unassigned",
      usageStatus: "available",
      activityBucket: "never",
      purchasedAt: new Date(Date.now() - 3 * 86_400_000).toISOString(),
      messagingProfileId: null,
      doNotRelease: false,
      outboundCount30d: 0,
      inboundCount30d: 0,
      callCount30d: 0,
    });

    const opt = computeCostOptimizations({
      liveNumbers: [activeWithCnam, idleUnlockedWithBoth, brandNewSpare],
      autoRecharge: {
        id: "ar-1",
        enabled: true,
        thresholdAmount: 20,
        rechargeAmount: 20,
        preference: null,
        invoiceEnabled: false,
      },
      paymentsCount: 12,
      paymentsAmount: 342.71,
      monthLabel: "Nov 2026",
    });

    expect(opt.unusedCnam.count).toBe(2); // $0.80/mo if only disabling CNAM
    expect(opt.unusedCallForwarding.count).toBe(1); // $0.20/mo
    expect(opt.idleUnlockedNumbers.count).toBe(1); // $1.70/mo full release
    // Deduplicated total: $1.70 (full release of idle number) + $0.40 (CNAM on active number) = $2.10/mo (NOT $1.70 + $0.80 + $0.20 = $2.70!)
    expect(opt.totalPotentialMonthlySavings).toBe(2.1);
    expect(opt.totalPotentialAnnualSavings).toBe(25.2);
    expect(opt.advisories).toHaveLength(1);
    expect(opt.advisories[0].id).toBe("frequent-small-recharges");
  });
});
