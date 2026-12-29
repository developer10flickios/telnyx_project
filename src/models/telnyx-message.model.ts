import mongoose, { Schema } from "mongoose";

export interface ITelnyxMessage {
  _id: mongoose.Types.ObjectId;
  messageUuid: string;
  direction: "inbound" | "outbound";
  messageType: string | null;
  from: string | null;
  to: string | null;
  ownPhoneNumber: string | null;
  ownPhoneDigits: string | null;
  counterpartyPhone: string | null;
  messagingProfileId: string | null;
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
  rawPayload: Record<string, unknown> | null;
  source: "mdr_sync" | "webhook" | "portal_test_sms" | "live_lookup";
  sentAt: Date;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const TelnyxMessageSchema = new Schema<ITelnyxMessage>(
  {
    messageUuid: { type: String, required: true, unique: true, index: true },
    direction: {
      type: String,
      enum: ["inbound", "outbound"],
      required: true,
      index: true,
    },
    messageType: { type: String, default: "SMS" },
    from: { type: String, default: null, index: true },
    to: { type: String, default: null, index: true },
    ownPhoneNumber: { type: String, default: null },
    ownPhoneDigits: { type: String, default: null, index: true },
    counterpartyPhone: { type: String, default: null, index: true },
    messagingProfileId: { type: String, default: null, index: true },
    text: { type: String, default: null },
    textStatus: {
      type: String,
      enum: ["available", "expired_10d", "redacted", "not_loaded"],
      default: "not_loaded",
    },
    deliveryStatus: { type: String, default: "unknown", index: true },
    carrier: { type: String, default: null },
    parts: { type: Number, default: 1 },
    encoding: { type: String, default: null },
    cost: { type: Number, default: 0 },
    currency: { type: String, default: "USD" },
    errorCode: { type: String, default: null },
    errorTitle: { type: String, default: null },
    errorDetail: { type: String, default: null },
    rawPayload: { type: Schema.Types.Mixed, default: null },
    source: {
      type: String,
      enum: ["mdr_sync", "webhook", "portal_test_sms", "live_lookup"],
      default: "mdr_sync",
    },
    sentAt: { type: Date, required: true, index: true },
    completedAt: { type: Date, default: null },
  },
  { collection: "telnyx_messages", timestamps: true }
);

TelnyxMessageSchema.index({ ownPhoneDigits: 1, sentAt: -1 });
TelnyxMessageSchema.index({ direction: 1, sentAt: -1 });
TelnyxMessageSchema.index({ deliveryStatus: 1, sentAt: -1 });

export const TelnyxMessageModel =
  (mongoose.models.TelnyxMessage as mongoose.Model<ITelnyxMessage>) ||
  mongoose.model<ITelnyxMessage>("TelnyxMessage", TelnyxMessageSchema);
