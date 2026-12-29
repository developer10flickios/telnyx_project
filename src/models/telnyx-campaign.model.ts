import mongoose, { Schema } from "mongoose";

export interface ITelnyxCampaign {
  _id: mongoose.Types.ObjectId;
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
  assignedNumbers: string[];
  monthlyFee: number | null;
  billedDate: Date | null;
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
  telnyxCreatedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const TelnyxCampaignSchema = new Schema<ITelnyxCampaign>(
  {
    campaignId: { type: String, required: true, unique: true, index: true },
    tcrCampaignId: { type: String, default: null },
    campaignName: { type: String, required: true },
    brandId: { type: String, default: null },
    brandName: { type: String, default: null },
    usecase: { type: String, default: null },
    status: { type: String, default: "ACTIVE", index: true },
    tmobileStatus: { type: String, default: null },
    attStatus: { type: String, default: null },
    maxCapacity: { type: Number, default: 49 },
    assignedCount: { type: Number, default: 0 },
    assignedNumbers: { type: [String], default: [] },
    monthlyFee: { type: Number, default: null },
    billedDate: { type: Date, default: null },
    nextRenewalDate: { type: String, default: null },
    autoRenewal: { type: Boolean, default: true },
    source: {
      type: String,
      enum: ["telnyx_live", "local_registered", "merged"],
      default: "telnyx_live",
    },
    businessDetails: { type: Schema.Types.Mixed, default: null },
    registeredBy: { type: String, default: null },
    notes: { type: String, default: null },
    telnyxCreatedAt: { type: Date, default: null },
  },
  { collection: "telnyx_campaigns", timestamps: true }
);

export const TelnyxCampaignModel =
  (mongoose.models.TelnyxCampaign as mongoose.Model<ITelnyxCampaign>) ||
  mongoose.model<ITelnyxCampaign>("TelnyxCampaign", TelnyxCampaignSchema);
