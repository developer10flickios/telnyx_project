import mongoose, { Schema } from "mongoose";
import type { UserRole } from "@/types/next-auth";

export interface IUser {
  _id: mongoose.Types.ObjectId;
  email: string;
  name: string;
  passwordHash?: string;
  role: UserRole;
  isActive: boolean;
  lastLoginAt: Date | null;
  lastLoginIp: string | null;
  lastActiveAt: Date | null;
  createdByEmail: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    name: { type: String, required: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: {
      type: String,
      enum: ["ADMIN", "VIEWER"],
      default: "ADMIN",
      required: true,
    },
    isActive: { type: Boolean, default: true },
    lastLoginAt: { type: Date, default: null },
    lastLoginIp: { type: String, default: null },
    lastActiveAt: { type: Date, default: null },
    createdByEmail: { type: String, default: null },
  },
  { collection: "users", timestamps: true }
);

export const UserModel =
  (mongoose.models.User as mongoose.Model<IUser>) ||
  mongoose.model<IUser>("User", UserSchema);
