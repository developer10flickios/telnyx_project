import mongoose, { Schema } from "mongoose";

export interface ITelnyxWebhookEvent {
  _id: mongoose.Types.ObjectId;
  eventId: string;
  eventType: string;
  messageUuid: string | null;
  from: string | null;
  to: string | null;
  ownPhoneDigits: string | null;
  outcome: string;
  duplicateCount: number;
  failureReason: string | null;
  payload: Record<string, unknown> | null;
  occurredAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const TelnyxWebhookEventSchema = new Schema<ITelnyxWebhookEvent>(
  {
    eventId: { type: String, required: true, unique: true, index: true },
    eventType: { type: String, required: true, index: true },
    messageUuid: { type: String, default: null, index: true },
    from: { type: String, default: null },
    to: { type: String, default: null },
    ownPhoneDigits: { type: String, default: null, index: true },
    outcome: { type: String, default: "processed", index: true },
    duplicateCount: { type: Number, default: 0 },
    failureReason: { type: String, default: null },
    payload: { type: Schema.Types.Mixed, default: null },
    occurredAt: { type: Date, default: Date.now, index: true },
  },
  { collection: "telnyx_webhook_events", timestamps: true }
);

export const TelnyxWebhookEventModel =
  (mongoose.models.TelnyxWebhookEvent as mongoose.Model<ITelnyxWebhookEvent>) ||
  mongoose.model<ITelnyxWebhookEvent>(
    "TelnyxWebhookEvent",
    TelnyxWebhookEventSchema
  );
