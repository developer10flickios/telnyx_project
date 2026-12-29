import "server-only";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth/auth";
import { connectToDatabase } from "@/lib/db/mongoose";
import { AuditLogModel, type AuditCategory } from "@/models/audit-log.model";
import { UserModel } from "@/models/user.model";

export interface AuthenticatedActor {
  id: string;
  email: string;
  name: string;
  role: "ADMIN" | "VIEWER";
}

export async function extractRequestNetworkInfo(): Promise<{
  ipAddress: string | null;
  userAgent: string | null;
}> {
  try {
    const h = await headers();
    const xff = h.get("x-forwarded-for");
    const realIp = h.get("x-real-ip");
    const ipAddress = xff
      ? xff.split(",")[0]?.trim() || null
      : realIp?.trim() || null;
    const userAgent = h.get("user-agent")?.slice(0, 300) || null;
    return { ipAddress, userAgent };
  } catch {
    return { ipAddress: null, userAgent: null };
  }
}

export async function requireSession(): Promise<
  | { ok: true; actor: AuthenticatedActor }
  | { ok: false; response: NextResponse }
> {
  const session = await auth();
  if (!session?.user?.email) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Unauthorized — please sign in." },
        { status: 401 }
      ),
    };
  }

  return {
    ok: true,
    actor: {
      id: session.user.id || "admin",
      email: session.user.email.toLowerCase(),
      name: session.user.name || session.user.email,
      role: session.user.role || "ADMIN",
    },
  };
}

export async function requireAdmin(): Promise<
  | { ok: true; actor: AuthenticatedActor }
  | { ok: false; response: NextResponse }
> {
  const res = await requireSession();
  if (!res.ok) return res;
  if (res.actor.role !== "ADMIN") {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Forbidden — Admin role required." },
        { status: 403 }
      ),
    };
  }
  return res;
}

function inferCategory(action: string, explicit?: AuditCategory): AuditCategory {
  if (explicit) return explicit;
  const a = action.toLowerCase();
  if (a.startsWith("auth.")) return "auth";
  if (a.includes("number")) return "numbers";
  if (a.includes("campaign")) return "campaigns";
  if (a.includes("message") || a.includes("sms")) return "sms";
  if (a.includes("profile")) return "profiles";
  if (a.includes("billing") || a.includes("invoice") || a.includes("cnam"))
    return "billing";
  if (a.includes("sync")) return "sync";
  if (a.includes("export")) return "export";
  if (a.includes("inspect")) return "inspection";
  if (a.includes("account") || a.includes("user")) return "accounts";
  return "settings";
}

function buildHumanSummary(params: {
  actorEmail: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  summary?: string;
}): string {
  if (params.summary?.trim()) return params.summary.trim();
  const target = params.targetId ? ` (${params.targetId})` : "";
  return `${params.actorEmail} performed ${params.action} on ${params.targetType}${target}`;
}

export async function recordAuditLog(params: {
  actor: {
    id?: string | null;
    email: string;
    name?: string | null;
    role?: string | null;
  };
  category?: AuditCategory;
  action: string;
  summary?: string;
  status?: "success" | "failed";
  targetType: string;
  targetId?: string | null;
  reason?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown> | null;
}) {
  try {
    await connectToDatabase();
    const net =
      params.ipAddress !== undefined || params.userAgent !== undefined
        ? {
            ipAddress: params.ipAddress ?? null,
            userAgent: params.userAgent ?? null,
          }
        : await extractRequestNetworkInfo();

    const email = params.actor.email.toLowerCase().trim();
    const category = inferCategory(params.action, params.category);
    const summary = buildHumanSummary({
      actorEmail: email,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId,
      summary: params.summary,
    });

    await Promise.all([
      AuditLogModel.create({
        actorId: params.actor.id ?? null,
        actorEmail: email,
        actorName: params.actor.name ?? null,
        actorRole: params.actor.role ?? null,
        category,
        action: params.action,
        summary,
        status: params.status ?? "success",
        targetType: params.targetType,
        targetId: params.targetId ?? null,
        reason: params.reason ?? null,
        ipAddress: net.ipAddress,
        userAgent: net.userAgent,
        metadata: params.metadata ?? null,
      }),
      UserModel.updateOne(
        { email },
        { $set: { lastActiveAt: new Date() } }
      ).exec(),
    ]);
  } catch (err) {
    console.error("[recordAuditLog] failed:", err);
  }
}
