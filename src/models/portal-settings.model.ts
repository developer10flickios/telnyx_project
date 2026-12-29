import mongoose, { Schema } from "mongoose";
import type { ProductClassificationRule } from "@/types/telnyx";

export interface IPortalSettings {
  _id: mongoose.Types.ObjectId;
  key: string;
  productRules: ProductClassificationRule[];
  customProducts: string[];
  lastFullSyncAt: Date | null;
  lastNumbersSyncAt: Date | null;
  lastCampaignsSyncAt: Date | null;
  lastMdrSyncAt: Date | null;
  lastCdrSyncAt: Date | null;
  lastBillingSyncAt: Date | null;
  syncInProgress: boolean;
  lastSyncError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export const DEFAULT_PRODUCT_RULES: ProductClassificationRule[] = [
  {
    id: "reviews-prod",
    productName: "Convoia Reviews",
    matchField: "webhook_url",
    pattern: "review-api.convoia.com",
    priority: 10,
    enabled: true,
  },
  {
    id: "reviews-profile",
    productName: "Convoia Reviews",
    matchField: "profile_name",
    pattern: "review",
    priority: 15,
    enabled: true,
  },
  {
    id: "convoia-chat",
    productName: "Convoia Chat",
    matchField: "webhook_url",
    pattern: "staging-rds-api.convoia.com",
    priority: 20,
    enabled: true,
  },
  {
    id: "convoia-chat-tag",
    productName: "Convoia Chat",
    matchField: "tag",
    pattern: "chat",
    priority: 25,
    enabled: true,
  },
  {
    id: "convoia-rewards",
    productName: "Convoia Rewards",
    matchField: "profile_name",
    pattern: "reward",
    priority: 30,
    enabled: true,
  },
  {
    id: "convoia-loyalty",
    productName: "Convoia Rewards",
    matchField: "profile_name",
    pattern: "loyal",
    priority: 31,
    enabled: true,
  },
  {
    id: "price-simulator",
    productName: "Price Simulator",
    matchField: "webhook_url",
    pattern: "pricesimulator.com",
    priority: 40,
    enabled: true,
  },
  {
    id: "siq-staging",
    productName: "SIQ (Staging)",
    matchField: "webhook_url",
    pattern: "siq-staging-api",
    priority: 50,
    enabled: true,
  },
];

const PortalSettingsSchema = new Schema<IPortalSettings>(
  {
    key: { type: String, required: true, unique: true, default: "global" },
    productRules: { type: Schema.Types.Mixed, default: DEFAULT_PRODUCT_RULES },
    customProducts: { type: [String], default: [] },
    lastFullSyncAt: { type: Date, default: null },
    lastNumbersSyncAt: { type: Date, default: null },
    lastCampaignsSyncAt: { type: Date, default: null },
    lastMdrSyncAt: { type: Date, default: null },
    lastCdrSyncAt: { type: Date, default: null },
    lastBillingSyncAt: { type: Date, default: null },
    syncInProgress: { type: Boolean, default: false },
    lastSyncError: { type: String, default: null },
  },
  { collection: "portal_settings", timestamps: true }
);

export const PortalSettingsModel =
  (mongoose.models.PortalSettings as mongoose.Model<IPortalSettings>) ||
  mongoose.model<IPortalSettings>("PortalSettings", PortalSettingsSchema);
