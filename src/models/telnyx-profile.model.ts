import mongoose, { Schema } from "mongoose";

export interface ITelnyxProfile {
  _id: mongoose.Types.ObjectId;
  profileId: string;
  name: string;
  enabled: boolean;
  webhookUrl: string | null;
  webhookFailoverUrl: string | null;
  whitelistedDestinations: string[];
  tcrCampaignId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const TelnyxProfileSchema = new Schema<ITelnyxProfile>(
  {
    profileId: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    enabled: { type: Boolean, default: true },
    webhookUrl: { type: String, default: null },
    webhookFailoverUrl: { type: String, default: null },
    whitelistedDestinations: { type: [String], default: ["US"] },
    tcrCampaignId: { type: String, default: null },
  },
  { collection: "telnyx_profiles", timestamps: true }
);

export const TelnyxProfileModel =
  (mongoose.models.TelnyxProfile as mongoose.Model<ITelnyxProfile>) ||
  mongoose.model<ITelnyxProfile>("TelnyxProfile", TelnyxProfileSchema);
