import mongoose, { Schema } from "mongoose";
import type { BillingSummaryCategoryLine } from "@/types/telnyx";

export interface StoredNumberChargeItem {
  phoneDigits: string;
  phoneNumber: string;
  chargeType: string;
  baseDidMrc: number;
  smsMrc: number;
  callForwardingMrc: number;
  cnamMrc: number;
  otherMrc: number;
  otcCost: number;
  totalMrc: number;
}

export interface StoredProfileSmsUsageItem {
  profileId: string;
  profileName: string;
  direction: "inbound" | "outbound";
  messageType: string;
  sent: number;
  delivered: number;
  received: number;
  parts: number;
  baseCost: number;
  carrierFeeCost: number;
  totalCost: number;
}

export interface StoredConnectionVoiceUsageItem {
  connectionId: string;
  connectionName: string;
  direction: "inbound" | "outbound";
  totalCalls: number;
  billableCalls: number;
  billedSec: number;
  cost: number;
}

export interface StoredInvoiceMeta {
  invoiceId: string;
  fileId: string | null;
  periodStart: string;
  periodEnd: string;
  paid: boolean;
}

export interface ITelnyxBillingMonth {
  _id: mongoose.Types.ObjectId;
  monthKey: string;
  startDate: string;
  endDate: string;
  isCurrentMonth: boolean;
  currency: string;
  totals: {
    paymentsAmount: number;
    paymentsCount: number;
    existingMrc: number;
    newMrc: number;
    newOtc: number;
    surcharges: number;
    credits: number;
    promoCodes: number;
    adjustments: number;
    didMrcTotal: number;
    addonsMrcTotal: number;
    cnamMrcTotal: number;
    callForwardingMrcTotal: number;
    smsFeatureMrcTotal: number;
    campaign10DlcMrcTotal: number;
    campaign10DlcQuantity: number;
    totalFixedCost: number;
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
  };
  summaryLines: BillingSummaryCategoryLine[];
  numberBreakdowns: StoredNumberChargeItem[];
  smsByProfile: StoredProfileSmsUsageItem[];
  voiceByConnection: StoredConnectionVoiceUsageItem[];
  invoice: StoredInvoiceMeta | null;
  syncedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const TelnyxBillingMonthSchema = new Schema<ITelnyxBillingMonth>(
  {
    monthKey: { type: String, required: true, unique: true, index: true },
    startDate: { type: String, required: true },
    endDate: { type: String, required: true },
    isCurrentMonth: { type: Boolean, default: false },
    currency: { type: String, default: "USD" },
    totals: { type: Schema.Types.Mixed, required: true },
    summaryLines: { type: Schema.Types.Mixed, default: [] },
    numberBreakdowns: { type: Schema.Types.Mixed, default: [] },
    smsByProfile: { type: Schema.Types.Mixed, default: [] },
    voiceByConnection: { type: Schema.Types.Mixed, default: [] },
    invoice: { type: Schema.Types.Mixed, default: null },
    syncedAt: { type: Date, default: Date.now },
  },
  { collection: "telnyx_billing_months", timestamps: true }
);

TelnyxBillingMonthSchema.index({ monthKey: -1 });

export const TelnyxBillingMonthModel =
  (mongoose.models.TelnyxBillingMonth as mongoose.Model<ITelnyxBillingMonth>) ||
  mongoose.model<ITelnyxBillingMonth>(
    "TelnyxBillingMonth",
    TelnyxBillingMonthSchema
  );
