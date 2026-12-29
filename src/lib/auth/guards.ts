import "server-only";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth/auth";
import { connectToDatabase } from "@/lib/db/mongoose";
import { AuditLogModel } from "@/models/audit-log.model";

export interface AuthenticatedActor {
  id: string;
  email: string;
  name: string;
  role: "ADMIN" | "VIEWER";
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
      email: session.user.email,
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

export async function recordAuditLog(params: {
  actor: AuthenticatedActor;
  action: string;
  targetType: string;
  targetId?: string | null;
  reason?: string | null;
  metadata?: Record<string, unknown> | null;
}) {
  try {
    await connectToDatabase();
    await AuditLogModel.create({
      actorId: params.actor.id,
      actorEmail: params.actor.email,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId ?? null,
      reason: params.reason ?? null,
      metadata: params.metadata ?? null,
    });
  } catch (err) {
    console.error("[recordAuditLog] failed:", err);
  }
}
