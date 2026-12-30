export type UsageStatus = "used" | "available" | "idle_30d";
export type ActivityBucket =
  | "used_24h"
  | "used_7d"
  | "used_30d"
  | "idle_30d_plus"
  | "never";

export interface SmsTouchSnapshot {
  at: string;
  direction: "inbound" | "outbound";
  from: string | null;
  to: string | null;
  text: string | null;
  textStatus?: "available" | "expired_10d" | "redacted" | "not_loaded" | null;
  messageUuid: string | null;
  status: string | null;
  carrier?: string | null;
  cost?: number | null;
}

export interface VoiceTouchSnapshot {
  at: string;
  direction: string | null;
  from: string | null;
  to: string | null;
  durationSec: number | null;
  status: string | null;
  recordType: string | null;
  cost?: number | null;
}

export interface NumberReleaseSnapshot {
  product: string | null;
  webhookUrl: string | null;
  messagingProfileId: string | null;
  profileName: string | null;
  campaignId: string | null;
  voiceForwardingEnabled: boolean;
  voiceForwardsTo: string | null;
  connectionName: string | null;
  purposeNote: string | null;
  assignedOwnerLabel: string | null;
  tags: string[];
  lastUsedAt: string | null;
  lastInbound: SmsTouchSnapshot | null;
  lastOutbound: SmsTouchSnapshot | null;
  lastVoice: VoiceTouchSnapshot | null;
}

export interface NumberCostBreakdown {
  baseDidMrc: number;
  smsMrc: number;
  callForwardingMrc: number;
  cnamMrc: number;
  otherMrc: number;
  otcCost: number;
  totalMrc: number;
}

export interface ProductProjectSummary {
  product: string;
  total: number;
  used: number;
  available: number;
  idle_30d: number;
  protectedCount: number;
  monthlyMrc: number;
  cost30d: number;
  outbound30d: number;
  inbound30d: number;
  calls30d: number;
  taggedCount: number;
  notedCount: number;
  topTags: string[];
}

export interface TelnyxNumberRow {
  phoneDigits: string;
  phoneNumber: string;
  telnyxPhoneId: string | null;
  status: string | null;
  phoneNumberType: string | null;
  purchasedAt: string | null;
  monthlyCost: number | null;
  costBreakdown: NumberCostBreakdown;
  messagingProfileId: string | null;
  profileName: string | null;
  profileEnabled: boolean | null;
  webhookUrl: string | null;
  webhookFailoverUrl: string | null;
  autoProduct: string;
  productOverride: string | null;
  product: string;
  usageStatus: UsageStatus;
  usageStatusOverride: "used" | "available" | null;
  activityBucket: ActivityBucket;
  campaignId: string | null;
  campaignName: string | null;
  campaignAssignmentStatus: string | null;
  tmobileStatus: string | null;
  attStatus: string | null;
  voiceForwardingEnabled: boolean;
  voiceForwardsTo: string | null;
  voiceForwardingType: string | null;
  cnamListingEnabled: boolean;
  cnamListingDetails: string | null;
  connectionId: string | null;
  connectionName: string | null;
  telnyxTags: string[];
  customTags: string[];
  customerReference: string | null;
  purposeNote: string | null;
  assignedOwnerLabel: string | null;
  doNotRelease: boolean;
  lastUsedAt: string | null;
  lastUsedChannel: "inbound_sms" | "outbound_sms" | "voice_call" | null;
  lastInbound: SmsTouchSnapshot | null;
  lastOutbound: SmsTouchSnapshot | null;
  lastVoice: VoiceTouchSnapshot | null;
  outboundCountTotal: number;
  inboundCountTotal: number;
  callCountTotal: number;
  outboundCount30d: number;
  inboundCount30d: number;
  callCount30d: number;
  cost30d: number;
  liveHydratedAt: string | null;
}

export interface ReleasedNumberRow {
  phoneDigits: string;
  phoneNumber: string;
  releasedAt: string | null;
  releasedByEmail: string | null;
  releaseReason: string | null;
  snapshot: NumberReleaseSnapshot | null;
}

export interface TelnyxCampaignRow {
  campaignId: string;
  tcrCampaignId: string | null;
  campaignName: string;
  brandId: string | null;
  brandName: string | null;
  usecase: string | null;
  status: string;
  tmobileStatus: string | null;
  attStatus: string | null;
  maxCapacity: number;
  assignedCount: number;
  availableCount: number;
  canOrderNow: boolean;
  assignedNumbers: string[];
  productBreakdown: Record<string, number>;
  monthlyFee: number | null;
  billedDate: string | null;
  nextRenewalDate: string | null;
  autoRenewal: boolean;
  source: "telnyx_live" | "local_registered" | "merged";
  businessDetails: {
    companyName?: string | null;
    ein?: string | null;
    address?: string | null;
  } | null;
  registeredBy: string | null;
  notes: string | null;
  createdAt: string | null;
}

export interface TelnyxMessageRow {
  messageUuid: string;
  direction: "inbound" | "outbound";
  messageType: string | null;
  from: string | null;
  to: string | null;
  ownPhoneNumber: string | null;
  ownPhoneDigits: string | null;
  counterpartyPhone: string | null;
  product: string;
  campaignId: string | null;
  messagingProfileId: string | null;
  profileName: string | null;
  ownNumberTags?: string[];
  ownNumberNote?: string | null;
  assignedOwnerLabel?: string | null;
  text: string | null;
  textStatus: "available" | "expired_10d" | "redacted" | "not_loaded";
  deliveryStatus: string;
  carrier: string | null;
  parts: number;
  encoding: string | null;
  cost: number;
  currency: string;
  errorCode: string | null;
  errorTitle: string | null;
  errorDetail: string | null;
  source: "mdr_sync" | "webhook" | "portal_test_sms" | "live_lookup";
  sentAt: string;
  completedAt: string | null;
}

export interface TelnyxCallRow {
  callRecordId: string;
  recordType: string;
  direction: "inbound" | "outbound";
  from: string | null;
  to: string | null;
  ownPhoneNumber: string | null;
  ownPhoneDigits: string | null;
  counterpartyPhone: string | null;
  product: string;
  ownNumberTags?: string[];
  ownNumberNote?: string | null;
  assignedOwnerLabel?: string | null;
  durationSec: number;
  billedSec: number;
  status: string;
  cost: number;
  currency: string;
  startedAt: string;
  answeredAt: string | null;
  finishedAt: string | null;
}

export interface TelnyxProfileRow {
  profileId: string;
  name: string;
  enabled: boolean;
  webhookUrl: string | null;
  webhookFailoverUrl: string | null;
  whitelistedDestinations: string[];
  tcrCampaignId: string | null;
  autoProduct: string;
  linkedNumbersCount: number;
  linkedNumbers: string[];
  productBreakdown?: Record<string, number>;
  updatedAt: string | null;
}

export interface TelnyxProfilesSummary {
  totalProfiles: number;
  enabledProfiles: number;
  disabledProfiles: number;
  withWebhookCount: number;
  withFailoverCount: number;
  totalLinkedNumbers: number;
  unlinkedLiveNumbers: number;
}

export interface ProductClassificationRule {
  id: string;
  productName: string;
  matchField:
    | "webhook_url"
    | "profile_name"
    | "connection_name"
    | "tag"
    | "customer_reference";
  pattern: string;
  priority: number;
  enabled: boolean;
}

export interface SyncStatusInfo {
  lastFullSyncAt: string | null;
  lastNumbersSyncAt: string | null;
  lastCampaignsSyncAt: string | null;
  lastMdrSyncAt: string | null;
  lastCdrSyncAt: string | null;
  lastBillingSyncAt?: string | null;
  syncInProgress: boolean;
  lastSyncError: string | null;
  counts: {
    liveNumbers: number;
    releasedNumbers: number;
    campaigns: number;
    profiles: number;
    messages: number;
    calls: number;
    webhookEvents: number;
  };
}

export interface TelnyxWalletBalance {
  balance: number;
  currency: string;
  creditLimit: number;
  availableCredit: number;
  pending: number;
  frozen: number;
}

export interface TelnyxAutoRechargePrefs {
  id: string | null;
  enabled: boolean;
  thresholdAmount: number;
  rechargeAmount: number;
  preference: string | null;
  invoiceEnabled: boolean;
}

export type BillingPeriodMode =
  | "monthly"
  | "quarterly"
  | "semiannual"
  | "yearly"
  | "custom";

export type PricingUnitMode = "monthly" | "yearly";

export type BillingCostCategoryFilter =
  | "all"
  | "fixed"
  | "usage"
  | "dids"
  | "addons"
  | "10dlc"
  | "otc";

export type BillingNumberHealthFilter =
  | "all"
  | "used"
  | "idle_30d"
  | "available"
  | "protected";

export interface BillingPeriodComparison {
  prevLabel: string;
  prevMonthsCount: number;
  prevTotalSpend: number;
  prevFixedCost: number;
  prevMeteredCost: number;
  deltaAmount: number;
  deltaPct: number | null;
}

export interface BillingAvailableYear {
  year: string;
  label: string;
  monthsCount: number;
  totalConsumptionCost: number;
  paymentsAmount: number;
  isRolling12m?: boolean;
  isYtd?: boolean;
}

export interface TelnyxInvoiceRow {
  invoiceId: string;
  fileId: string | null;
  periodStart: string;
  periodEnd: string;
  monthKey: string;
  paid: boolean;
  fixedCostTotal: number | null;
  meteredCostTotal: number | null;
  paymentsTotal: number | null;
  estimatedTotalSpend: number | null;
  inSelectedPeriod?: boolean;
}

export interface BillingSummaryCategoryLine {
  alias: string;
  name: string;
  category:
    | "did"
    | "addon"
    | "compliance"
    | "usage"
    | "payment"
    | "credit"
    | "other";
  existingQuantity: number;
  existingMrc: number;
  newQuantity: number;
  newMrc: number;
  newOtc: number;
  totalQuantity: number;
  unitRateEstimate: number | null;
  totalAmount: number;
  unitLabel: string;
}

export interface BillingNumberChargeRow {
  phoneDigits: string;
  phoneNumber: string;
  chargeType: string;
  product: string;
  usageStatus: UsageStatus | "released";
  doNotRelease: boolean;
  campaignId: string | null;
  campaignName?: string | null;
  profileName: string | null;
  tags?: string[];
  purposeNote?: string | null;
  assignedOwnerLabel?: string | null;
  voiceForwardingEnabled: boolean;
  cnamListingEnabled: boolean;
  monthsBilled: number;
  avgMonthlyMrc: number;
  annualizedMrc: number;
  baseDidMrc: number;
  smsMrc: number;
  callForwardingMrc: number;
  cnamMrc: number;
  otherMrc: number;
  otcCost: number;
  totalMrc: number;
  usage30dCost: number;
  outbound30d: number;
  inbound30d: number;
  calls30d: number;
  totalMonthlyWithUsage: number;
}

export interface ProductCostAttributionRow {
  product: string;
  numberCount: number;
  usedNumbers: number;
  idleOrAvailableNumbers: number;
  baseDidMrc: number;
  smsMrc: number;
  callForwardingMrc: number;
  cnamMrc: number;
  otherMrc: number;
  addonsMrc: number;
  campaign10DlcShare: number;
  otcCost: number;
  fixedTotal: number;
  smsBaseCost: number;
  smsCarrierFeeCost: number;
  smsUsageCost: number;
  smsParts: number;
  voiceUsageCost: number;
  voiceBilledSec: number;
  meteredTotal: number;
  totalSpend: number;
  sharePct: number;
}

export interface BillingMonthTrendPoint {
  monthKey: string;
  label: string;
  isCurrentMonth: boolean;
  inSelectedPeriod?: boolean;
  didMrc: number;
  addonsMrc: number;
  campaign10DlcMrc: number;
  otcAndOtherFixed: number;
  totalFixedCost: number;
  smsBaseCost: number;
  smsCarrierFeeCost: number;
  smsUsageCost: number;
  voiceUsageCost: number;
  totalMeteredCost: number;
  totalConsumptionCost: number;
  paymentsAmount: number;
  paymentsCount: number;
  creditsAmount: number;
  invoiceId: string | null;
  invoicePaid: boolean | null;
}

export interface RateCardEntry {
  id: string;
  title: string;
  plainTitle: string;
  plainDescription: string;
  category:
    | "Fixed Monthly (MRC)"
    | "Add-on Feature (MRC)"
    | "Compliance (MRC)"
    | "One-Time (OTC)"
    | "Pay-As-You-Go Usage";
  billingModel: "recurring" | "usage" | "one_time";
  isOptionalAddon: boolean;
  rateDisplay: string;
  rateYearlyDisplay: string;
  unitRateMonthly: number;
  unitRateYearly: number;
  activeQuantity: number;
  unitLabel: string;
  activeUnitsDisplay: string;
  monthlySpend: number;
  periodSpend: number;
  annualizedSpend: number;
  notes: string;
}

export interface CostOptimizationCandidate {
  phoneNumber: string;
  phoneDigits: string;
  product: string;
  usageStatus: UsageStatus;
  doNotRelease: boolean;
  lastUsedAt: string | null;
  outbound30d: number;
  inbound30d: number;
  calls30d: number;
  monthlySavings: number;
  currentTotalMrc: number;
  detail: string;
}

export interface CostOptimizationSummary {
  totalPotentialMonthlySavings: number;
  totalPotentialAnnualSavings: number;
  unusedCnam: {
    count: number;
    monthlySavings: number;
    items: CostOptimizationCandidate[];
  };
  unusedCallForwarding: {
    count: number;
    monthlySavings: number;
    items: CostOptimizationCandidate[];
  };
  idleUnlockedNumbers: {
    count: number;
    monthlySavings: number;
    items: CostOptimizationCandidate[];
  };
  advisories: Array<{
    id: string;
    severity: "info" | "warn";
    title: string;
    description: string;
  }>;
}

export interface LiveBillingInventorySnapshot {
  totalNumbers: number;
  localNumbers: number;
  vanityNumbers: number;
  activeCampaigns: number;
  cnamEnabledNumbers: number;
  callForwardingNumbers: number;
  smsEnabledNumbers: number;
  currentMonthlyFixedRunRate: number;
  avgMonthlySmsSegments: number;
  avgMonthlyVoiceMinutes: number;
  effectiveSmsRatePerSegment: number;
  effectiveSmsBaseRate: number;
  effectiveSmsCarrierRate: number;
  effectiveVoiceRatePerMin: number;
}

export interface TelnyxBillingOverviewResponse {
  viewerRole: "ADMIN" | "VIEWER";
  periodMode: BillingPeriodMode;
  selectedMonth: string;
  selectedYear: string;
  fromMonth: string;
  toMonth: string;
  availableMonths: Array<{
    monthKey: string;
    label: string;
    isCurrentMonth: boolean;
    totalConsumptionCost: number;
    paymentsAmount: number;
  }>;
  availableYears: BillingAvailableYear[];
  lastBillingSyncAt: string | null;
  wallet: TelnyxWalletBalance | null;
  autoRecharge: TelnyxAutoRechargePrefs | null;
  liveInventorySnapshot: LiveBillingInventorySnapshot;
  selectedMonthSummary: {
    periodMode: BillingPeriodMode;
    monthsCount: number;
    includedMonths: string[];
    monthKey: string;
    label: string;
    startDate: string;
    endDate: string;
    isCurrentMonth: boolean;
    currency: string;
    paymentsAmount: number;
    paymentsCount: number;
    existingMrc: number;
    newMrc: number;
    newOtc: number;
    surcharges: number;
    credits: number;
    totalFixedCost: number;
    didMrcTotal: number;
    addonsMrcTotal: number;
    cnamMrcTotal: number;
    callForwardingMrcTotal: number;
    smsFeatureMrcTotal: number;
    campaign10DlcMrcTotal: number;
    smsBaseCost: number;
    smsCarrierFeeCost: number;
    smsUsageCost: number;
    smsParts: number;
    smsOutboundCount: number;
    smsInboundCount: number;
    voiceUsageCost: number;
    voiceBilledSec: number;
    voiceCallCount: number;
    totalMeteredCost: number;
    totalConsumptionCost: number;
    monthlyAverageSpend: number;
    monthlyAverageFixed: number;
    monthlyAverageMetered: number;
    annualizedRunRateSpend: number;
    netWalletDelta: number;
    comparison: BillingPeriodComparison | null;
  };
  trend12m: BillingMonthTrendPoint[];
  productAttribution: ProductCostAttributionRow[];
  categoryLines: BillingSummaryCategoryLine[];
  rateCard: RateCardEntry[];
  numberCharges: BillingNumberChargeRow[];
  invoices: TelnyxInvoiceRow[];
  billingGroups: Array<{
    id: string;
    name: string;
    createdAt: string | null;
  }>;
  optimizer: CostOptimizationSummary;
}
