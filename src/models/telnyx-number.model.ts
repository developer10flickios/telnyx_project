import mongoose, { Schema } from "mongoose";
import type {
  NumberCostBreakdown,
  NumberReleaseSnapshot,
  SmsTouchSnapshot,
  VoiceTouchSnapshot,
} from "@/types/telnyx";

export interface ITelnyxNumber {
  _id: mongoose.Types.ObjectId;
  phoneDigits: string;
  phoneNumber: string;
  telnyxPhoneId: string | null;
  status: string | null;
  phoneNumberType: string | null;
  purchasedAt: Date | null;
  monthlyCost: number | null;
  costBreakdown: NumberCostBreakdown | null;
  messagingProfileId: string | null;
  profileName: string | null;
  profileEnabled: boolean | null;
  webhookUrl: string | null;
  webhookFailoverUrl: string | null;
  autoProduct: string;
  productOverride: string | null;
  usageStatusOverride: "used" | "available" | null;
  campaignId: string | null;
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
  lifecycleStatus: "live" | "released";
  lastUsedAt: Date | null;
  lastUsedChannel: "inbound_sms" | "outbound_sms" | "voice_call" | null;
  lastInbound: SmsTouchSnapshot | null;
  lastOutbound: SmsTouchSnapshot | null;
  lastVoice: VoiceTouchSnapshot | null;
  liveHydratedAt: Date | null;
  releasedAt: Date | null;
  releasedByEmail: string | null;
  releaseReason: string | null;
  releaseSnapshot: NumberReleaseSnapshot | null;
  createdAt: Date;
  updatedAt: Date;
}

const TelnyxNumberSchema = new Schema<ITelnyxNumber>(
  {
    phoneDigits: { type: String, required: true, unique: true, index: true },
    phoneNumber: { type: String, required: true, index: true },
    telnyxPhoneId: { type: String, default: null },
    status: { type: String, default: null },
    phoneNumberType: { type: String, default: null },
    purchasedAt: { type: Date, default: null },
    monthlyCost: { type: Number, default: null },
    costBreakdown: { type: Schema.Types.Mixed, default: null },
    messagingProfileId: { type: String, default: null, index: true },
    profileName: { type: String, default: null },
    profileEnabled: { type: Boolean, default: null },
    webhookUrl: { type: String, default: null },
    webhookFailoverUrl: { type: String, default: null },
    autoProduct: { type: String, default: "Unassigned" },
    productOverride: { type: String, default: null },
    usageStatusOverride: {
      type: String,
      enum: ["used", "available", null],
      default: null,
    },
    campaignId: { type: String, default: null, index: true },
    campaignAssignmentStatus: { type: String, default: null },
    tmobileStatus: { type: String, default: null },
    attStatus: { type: String, default: null },
    voiceForwardingEnabled: { type: Boolean, default: false },
    voiceForwardsTo: { type: String, default: null },
    voiceForwardingType: { type: String, default: null },
    cnamListingEnabled: { type: Boolean, default: false },
    cnamListingDetails: { type: String, default: null },
    connectionId: { type: String, default: null },
    connectionName: { type: String, default: null },
    telnyxTags: { type: [String], default: [] },
    customTags: { type: [String], default: [] },
    customerReference: { type: String, default: null },
    purposeNote: { type: String, default: null },
    assignedOwnerLabel: { type: String, default: null },
    doNotRelease: { type: Boolean, default: false, index: true },
    lifecycleStatus: {
      type: String,
      enum: ["live", "released"],
      default: "live",
      index: true,
    },
    lastUsedAt: { type: Date, default: null, index: true },
    lastUsedChannel: {
      type: String,
      enum: ["inbound_sms", "outbound_sms", "voice_call", null],
      default: null,
    },
    lastInbound: { type: Schema.Types.Mixed, default: null },
    lastOutbound: { type: Schema.Types.Mixed, default: null },
    lastVoice: { type: Schema.Types.Mixed, default: null },
    liveHydratedAt: { type: Date, default: null },
    releasedAt: { type: Date, default: null },
    releasedByEmail: { type: String, default: null },
    releaseReason: { type: String, default: null },
    releaseSnapshot: { type: Schema.Types.Mixed, default: null },
  },
  { collection: "telnyx_numbers", timestamps: true }
);

TelnyxNumberSchema.index({ lifecycleStatus: 1, lastUsedAt: -1 });
TelnyxNumberSchema.index({ lifecycleStatus: 1, releasedAt: -1 });

export const TelnyxNumberModel =
  (mongoose.models.TelnyxNumber as mongoose.Model<ITelnyxNumber>) ||
  mongoose.model<ITelnyxNumber>("TelnyxNumber", TelnyxNumberSchema);
