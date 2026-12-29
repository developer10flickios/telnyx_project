import mongoose, { Schema } from "mongoose";

export interface ITelnyxCall {
  _id: mongoose.Types.ObjectId;
  callRecordId: string;
  recordType: string;
  direction: "inbound" | "outbound";
  from: string | null;
  to: string | null;
  ownPhoneNumber: string | null;
  ownPhoneDigits: string | null;
  counterpartyPhone: string | null;
  durationSec: number;
  billedSec: number;
  status: string;
  cost: number;
  currency: string;
  startedAt: Date;
  answeredAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const TelnyxCallSchema = new Schema<ITelnyxCall>(
  {
    callRecordId: { type: String, required: true, unique: true, index: true },
    recordType: { type: String, default: "sip-trunking", index: true },
    direction: {
      type: String,
      enum: ["inbound", "outbound"],
      default: "inbound",
      index: true,
    },
    from: { type: String, default: null, index: true },
    to: { type: String, default: null, index: true },
    ownPhoneNumber: { type: String, default: null },
    ownPhoneDigits: { type: String, default: null, index: true },
    counterpartyPhone: { type: String, default: null },
    durationSec: { type: Number, default: 0 },
    billedSec: { type: Number, default: 0 },
    status: { type: String, default: "completed", index: true },
    cost: { type: Number, default: 0 },
    currency: { type: String, default: "USD" },
    startedAt: { type: Date, required: true, index: true },
    answeredAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
  },
  { collection: "telnyx_calls", timestamps: true }
);

TelnyxCallSchema.index({ ownPhoneDigits: 1, startedAt: -1 });
TelnyxCallSchema.index({ direction: 1, startedAt: -1 });

export const TelnyxCallModel =
  (mongoose.models.TelnyxCall as mongoose.Model<ITelnyxCall>) ||
  mongoose.model<ITelnyxCall>("TelnyxCall", TelnyxCallSchema);
