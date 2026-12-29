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

export interface TelnyxNumberRow {
  phoneDigits: string;
  phoneNumber: string;
  telnyxPhoneId: string | null;
  status: string | null;
  phoneNumberType: string | null;
  purchasedAt: string | null;
  monthlyCost: number | null;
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
  updatedAt: string | null;
}

export interface ProductClassificationRule {
  id: string;
  productName: string;
  matchField: "webhook_url" | "profile_name" | "tag" | "customer_reference";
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
