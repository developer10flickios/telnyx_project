import "server-only";
import bcrypt from "bcryptjs";
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { z } from "zod";
import { authConfig } from "@/lib/auth/auth.config";
import { recordAuditLog } from "@/lib/auth/guards";
import { connectToDatabase } from "@/lib/db/mongoose";
import { UserModel } from "@/models/user.model";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

function extractReqNet(req?: Request) {
  if (!req?.headers) return { ipAddress: null, userAgent: null };
  const xff = req.headers.get("x-forwarded-for");
  const realIp = req.headers.get("x-real-ip");
  const ipAddress = xff
    ? xff.split(",")[0]?.trim() || null
    : realIp?.trim() || null;
  const userAgent = req.headers.get("user-agent")?.slice(0, 300) || null;
  return { ipAddress, userAgent };
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        const net = extractReqNet(request);
        const parsed = loginSchema.safeParse(credentials);
        if (!parsed.success) return null;

        const normalizedEmail = parsed.data.email.toLowerCase().trim();
        await connectToDatabase();
        const user = await UserModel.findOne({ email: normalizedEmail })
          .select("+passwordHash")
          .lean()
          .exec();

        if (!user || !user.passwordHash || !user.isActive) {
          await recordAuditLog({
            actor: { email: normalizedEmail },
            category: "auth",
            action: "auth.login_failed",
            summary: `Failed sign-in attempt for ${normalizedEmail} (${!user ? "account not found" : "account disabled"})`,
            status: "failed",
            targetType: "session",
            targetId: normalizedEmail,
            ipAddress: net.ipAddress,
            userAgent: net.userAgent,
          });
          return null;
        }

        const isValid = await bcrypt.compare(
          parsed.data.password,
          user.passwordHash
        );
        if (!isValid) {
          await recordAuditLog({
            actor: {
              id: user._id.toString(),
              email: user.email,
              name: user.name,
              role: user.role,
            },
            category: "auth",
            action: "auth.login_failed",
            summary: `Failed sign-in attempt for ${user.email} (invalid password)`,
            status: "failed",
            targetType: "session",
            targetId: user.email,
            ipAddress: net.ipAddress,
            userAgent: net.userAgent,
          });
          return null;
        }

        const now = new Date();
        await UserModel.updateOne(
          { _id: user._id },
          {
            $set: {
              lastLoginAt: now,
              lastLoginIp: net.ipAddress,
              lastActiveAt: now,
            },
          }
        ).exec();

        await recordAuditLog({
          actor: {
            id: user._id.toString(),
            email: user.email,
            name: user.name,
            role: user.role,
          },
          category: "auth",
          action: "auth.login_success",
          summary: `${user.name} (${user.email}) signed in`,
          status: "success",
          targetType: "session",
          targetId: user.email,
          ipAddress: net.ipAddress,
          userAgent: net.userAgent,
        });

        return {
          id: user._id.toString(),
          email: user.email,
          name: user.name,
          role: user.role,
        };
      },
    }),
  ],
  events: {
    async signOut(message) {
      const token = "token" in message ? message.token : null;
      const email =
        typeof token?.email === "string" ? token.email : null;
      if (email) {
        await recordAuditLog({
          actor: {
            id: typeof token?.id === "string" ? token.id : null,
            email,
            name: typeof token?.name === "string" ? token.name : null,
            role: typeof token?.role === "string" ? token.role : null,
          },
          category: "auth",
          action: "auth.logout",
          summary: `${email} signed out`,
          targetType: "session",
          targetId: email,
        });
      }
    },
  },
});
