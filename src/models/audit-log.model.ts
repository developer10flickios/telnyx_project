import mongoose, { Schema } from "mongoose";

export type AuditCategory =
  | "auth"
  | "numbers"
  | "campaigns"
  | "sms"
  | "profiles"
  | "billing"
  | "sync"
  | "export"
  | "inspection"
  | "accounts"
  | "settings";

export interface IAuditLog {
  _id: mongoose.Types.ObjectId;
  actorId: string | null;
  actorEmail: string;
  actorName: string | null;
  actorRole: string | null;
  category: AuditCategory;
  action: string;
  summary: string;
  status: "success" | "failed";
  targetType: string;
  targetId: string | null;
  reason: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
}

const AuditLogSchema = new Schema<IAuditLog>(
  {
    actorId: { type: String, default: null, index: true },
    actorEmail: { type: String, required: true, index: true },
    actorName: { type: String, default: null },
    actorRole: { type: String, default: null },
    category: {
      type: String,
      enum: [
        "auth",
        "numbers",
        "campaigns",
        "sms",
        "profiles",
        "billing",
        "sync",
        "export",
        "inspection",
        "accounts",
        "settings",
      ],
      default: "settings",
      index: true,
    },
    action: { type: String, required: true, index: true },
    summary: { type: String, default: "" },
    status: {
      type: String,
      enum: ["success", "failed"],
      default: "success",
      index: true,
    },
    targetType: { type: String, required: true },
    targetId: { type: String, default: null },
    reason: { type: String, default: null },
    ipAddress: { type: String, default: null },
    userAgent: { type: String, default: null },
    metadata: { type: Schema.Types.Mixed, default: null },
  },
  {
    collection: "audit_logs",
    timestamps: { createdAt: true, updatedAt: false },
  }
);

AuditLogSchema.index({ createdAt: -1 });
AuditLogSchema.index({ actorEmail: 1, createdAt: -1 });
AuditLogSchema.index({ category: 1, createdAt: -1 });

export const AuditLogModel =
  (mongoose.models.AuditLog as mongoose.Model<IAuditLog>) ||
  mongoose.model<IAuditLog>("AuditLog", AuditLogSchema);
