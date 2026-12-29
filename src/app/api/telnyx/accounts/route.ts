import bcrypt from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { recordAuditLog, requireAdmin, requireSession } from "@/lib/auth/guards";
import { connectToDatabase } from "@/lib/db/mongoose";
import { AuditLogModel, UserModel } from "@/models";

export async function GET() {
  const guard = await requireSession();
  if (!guard.ok) return guard.response;

  try {
    await connectToDatabase();
    const [users, statsAgg] = await Promise.all([
      UserModel.find({}).sort({ createdAt: 1 }).lean().exec(),
      AuditLogModel.aggregate([
        {
          $sort: { createdAt: -1 },
        },
        {
          $group: {
            _id: "$actorEmail",
            totalEvents: { $sum: 1 },
            loginCount: {
              $sum: {
                $cond: [{ $eq: ["$action", "auth.login_success"] }, 1, 0],
              },
            },
            mutationCount: {
              $sum: {
                $cond: [
                  {
                    $not: [
                      {
                        $in: ["$category", ["auth", "inspection", "export"]],
                      },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            exportCount: {
              $sum: { $cond: [{ $eq: ["$category", "export"] }, 1, 0] },
            },
            inspectionCount: {
              $sum: { $cond: [{ $eq: ["$category", "inspection"] }, 1, 0] },
            },
            lastActivityAt: { $first: "$createdAt" },
            lastActivitySummary: { $first: "$summary" },
            lastAction: { $first: "$action" },
          },
        },
      ]).exec(),
    ]);

    const statByEmail = new Map<string, any>();
    for (const s of statsAgg) {
      statByEmail.set(String(s._id).toLowerCase(), s);
    }

    const accounts = users.map((u) => {
      const st = statByEmail.get(u.email.toLowerCase());
      return {
        id: String(u._id),
        email: u.email,
        name: u.name,
        role: u.role,
        isActive: Boolean(u.isActive),
        lastLoginAt: u.lastLoginAt
          ? new Date(u.lastLoginAt).toISOString()
          : null,
        lastLoginIp: u.lastLoginIp ?? null,
        lastActiveAt: u.lastActiveAt
          ? new Date(u.lastActiveAt).toISOString()
          : st?.lastActivityAt
            ? new Date(st.lastActivityAt).toISOString()
            : null,
        createdByEmail: u.createdByEmail ?? null,
        createdAt: new Date(u.createdAt).toISOString(),
        stats: {
          totalEvents: st?.totalEvents ?? 0,
          loginCount: st?.loginCount ?? 0,
          mutationCount: st?.mutationCount ?? 0,
          exportCount: st?.exportCount ?? 0,
          inspectionCount: st?.inspectionCount ?? 0,
          lastActivitySummary: st?.lastActivitySummary ?? null,
          lastAction: st?.lastAction ?? null,
        },
      };
    });

    return NextResponse.json({ accounts });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to load accounts" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  try {
    await connectToDatabase();
    const body = await req.json();
    const email = String(body?.email ?? "").toLowerCase().trim();
    const name = String(body?.name ?? "").trim();
    const password = String(body?.password ?? "");
    const role = body?.role === "VIEWER" ? "VIEWER" : "ADMIN";

    if (!email || !email.includes("@")) {
      return NextResponse.json(
        { error: "Valid email address is required." },
        { status: 400 }
      );
    }
    if (!name) {
      return NextResponse.json(
        { error: "Account display name is required." },
        { status: 400 }
      );
    }
    if (password.length < 6) {
      return NextResponse.json(
        { error: "Password must be at least 6 characters." },
        { status: 400 }
      );
    }

    const exists = await UserModel.findOne({ email }).lean().exec();
    if (exists) {
      return NextResponse.json(
        { error: `Account ${email} already exists.` },
        { status: 409 }
      );
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const created = await UserModel.create({
      email,
      name,
      passwordHash,
      role,
      isActive: true,
      createdByEmail: guard.actor.email,
    });

    await recordAuditLog({
      actor: guard.actor,
      category: "accounts",
      action: "accounts.create",
      summary: `${guard.actor.email} created ${role} account ${email} (${name})`,
      targetType: "user_account",
      targetId: email,
      metadata: { email, name, role },
    });

    return NextResponse.json({
      account: {
        id: String(created._id),
        email: created.email,
        name: created.name,
        role: created.role,
        isActive: created.isActive,
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to create account" },
      { status: 400 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  try {
    await connectToDatabase();
    const body = await req.json();
    const email = String(body?.email ?? "").toLowerCase().trim();
    if (!email) {
      return NextResponse.json({ error: "email is required" }, { status: 400 });
    }

    const target = await UserModel.findOne({ email }).lean().exec();
    if (!target) {
      return NextResponse.json({ error: "Account not found" }, { status: 404 });
    }

    if (
      typeof body?.isActive === "boolean" &&
      !body.isActive &&
      email === guard.actor.email
    ) {
      return NextResponse.json(
        { error: "You cannot deactivate your own active session account." },
        { status: 400 }
      );
    }

    const updates: Record<string, unknown> = {};
    const changedFields: string[] = [];

    if (typeof body?.name === "string" && body.name.trim()) {
      updates.name = body.name.trim();
      changedFields.push("name");
    }
    if (body?.role === "ADMIN" || body?.role === "VIEWER") {
      updates.role = body.role;
      changedFields.push(`role -> ${body.role}`);
    }
    if (typeof body?.isActive === "boolean") {
      updates.isActive = body.isActive;
      changedFields.push(body.isActive ? "activated" : "deactivated");
    }
    if (typeof body?.newPassword === "string" && body.newPassword.trim()) {
      if (body.newPassword.length < 6) {
        return NextResponse.json(
          { error: "New password must be at least 6 characters." },
          { status: 400 }
        );
      }
      updates.passwordHash = await bcrypt.hash(body.newPassword, 12);
      changedFields.push("password_reset");
    }

    await UserModel.updateOne({ email }, { $set: updates }).exec();

    await recordAuditLog({
      actor: guard.actor,
      category: "accounts",
      action: "accounts.update",
      summary: `${guard.actor.email} updated account ${email} (${changedFields.join(", ")})`,
      targetType: "user_account",
      targetId: email,
      metadata: { email, changedFields },
    });

    return NextResponse.json({ success: true, email, changedFields });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to update account" },
      { status: 400 }
    );
  }
}
