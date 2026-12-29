import { NextRequest, NextResponse } from "next/server";
import { recordAuditLog, requireSession } from "@/lib/auth/guards";
import { connectToDatabase } from "@/lib/db/mongoose";
import { AuditLogModel, type AuditCategory } from "@/models";
import { resolveDateWindow } from "@/server/telnyx/analytics.service";

export async function GET(req: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;

  try {
    await connectToDatabase();
    const sp = req.nextUrl.searchParams;
    const window = resolveDateWindow({
      preset: sp.get("preset") ?? "30d",
      from: sp.get("from") ?? undefined,
      to: sp.get("to") ?? undefined,
    });

    const actorEmail = sp.get("actor")?.trim().toLowerCase();
    const category = sp.get("category")?.trim();
    const status = sp.get("status")?.trim();
    const q = sp.get("q")?.trim();
    const page = Math.max(1, Number(sp.get("page") || 1));
    const pageSize = Math.min(100, Math.max(10, Number(sp.get("pageSize") || 40)));

    const match: Record<string, any> = {
      createdAt: { $gte: window.fromDate, $lte: window.toDate },
    };

    if (actorEmail && actorEmail !== "all") {
      match.actorEmail = actorEmail;
    }
    if (category && category !== "all") {
      if (category === "mutations_only") {
        match.category = { $nin: ["auth", "inspection", "export"] };
      } else {
        match.category = category;
      }
    }
    if (status === "success" || status === "failed") {
      match.status = status;
    }
    if (q) {
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      match.$or = [
        { actorEmail: rx },
        { actorName: rx },
        { action: rx },
        { summary: rx },
        { targetType: rx },
        { targetId: rx },
        { reason: rx },
        { ipAddress: rx },
      ];
    }

    const [total, logs, byAccountAgg, byCategoryAgg, failedCount] =
      await Promise.all([
        AuditLogModel.countDocuments(match),
        AuditLogModel.find(match)
          .sort({ createdAt: -1 })
          .skip((page - 1) * pageSize)
          .limit(pageSize)
          .lean()
          .exec(),
        AuditLogModel.aggregate([
          {
            $match: {
              createdAt: { $gte: window.fromDate, $lte: window.toDate },
            },
          },
          {
            $group: {
              _id: "$actorEmail",
              count: { $sum: 1 },
              lastAt: { $max: "$createdAt" },
            },
          },
          { $sort: { count: -1 } },
        ]).exec(),
        AuditLogModel.aggregate([
          { $match: match },
          {
            $group: {
              _id: "$category",
              count: { $sum: 1 },
            },
          },
          { $sort: { count: -1 } },
        ]).exec(),
        AuditLogModel.countDocuments({ ...match, status: "failed" }),
      ]);

    return NextResponse.json({
      range: {
        preset: window.preset,
        from: window.fromDate.toISOString(),
        to: window.toDate.toISOString(),
      },
      summary: {
        totalEvents: total,
        activeAccountsCount: byAccountAgg.length,
        failedEvents: failedCount,
        byAccount: byAccountAgg.map((a) => ({
          email: String(a._id),
          count: a.count || 0,
          lastAt: a.lastAt ? new Date(a.lastAt).toISOString() : null,
        })),
        byCategory: byCategoryAgg.map((c) => ({
          category: String(c._id || "settings"),
          count: c.count || 0,
        })),
      },
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
      logs: logs.map((l) => ({
        id: String(l._id),
        actorId: l.actorId ?? null,
        actorEmail: l.actorEmail,
        actorName: l.actorName ?? null,
        actorRole: l.actorRole ?? "ADMIN",
        category: l.category ?? "settings",
        action: l.action,
        summary:
          l.summary ||
          `${l.actorEmail} performed ${l.action}${l.targetId ? ` on ${l.targetId}` : ""}`,
        status: l.status ?? "success",
        targetType: l.targetType,
        targetId: l.targetId ?? null,
        reason: l.reason ?? null,
        ipAddress: l.ipAddress ?? null,
        userAgent: l.userAgent ?? null,
        metadata: l.metadata ?? null,
        createdAt: new Date(l.createdAt).toISOString(),
      })),
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to load audit logs" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;

  try {
    const body = await req.json();
    const action = String(body?.action ?? "portal.client_event").slice(0, 80);
    const category = (body?.category as AuditCategory | undefined) ?? "export";
    const targetType = String(body?.targetType ?? "csv_export").slice(0, 60);
    const targetId = body?.targetId ? String(body.targetId).slice(0, 140) : null;
    const summary = body?.summary ? String(body.summary).slice(0, 300) : undefined;

    await recordAuditLog({
      actor: guard.actor,
      category,
      action,
      summary,
      targetType,
      targetId,
      metadata:
        typeof body?.metadata === "object" && body.metadata !== null
          ? body.metadata
          : null,
    });

    return NextResponse.json({ recorded: true });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to record audit event" },
      { status: 400 }
    );
  }
}
