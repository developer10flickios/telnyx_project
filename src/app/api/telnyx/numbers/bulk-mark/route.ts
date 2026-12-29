import { NextRequest, NextResponse } from "next/server";
import { recordAuditLog, requireAdmin } from "@/lib/auth/guards";
import { bulkUpdateNumbersGovernance } from "@/server/telnyx/numbers.service";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  try {
    const body = await req.json();
    const out = await bulkUpdateNumbersGovernance({
      phoneNumbers: Array.isArray(body?.phoneNumbers) ? body.phoneNumbers : [],
      productOverride: body?.productOverride,
      clearProductOverride: Boolean(body?.clearProductOverride),
      assignedOwnerLabel: body?.assignedOwnerLabel,
      clearAssignedOwner: Boolean(body?.clearAssignedOwner),
      purposeNote: body?.purposeNote,
      clearPurposeNote: Boolean(body?.clearPurposeNote),
      addTags: Array.isArray(body?.addTags) ? body.addTags : undefined,
      removeTags: Array.isArray(body?.removeTags) ? body.removeTags : undefined,
      usageStatusOverride: body?.usageStatusOverride,
      doNotRelease:
        typeof body?.doNotRelease === "boolean" ? body.doNotRelease : undefined,
    });

    await recordAuditLog({
      actor: guard.actor,
      category: "numbers",
      action: "telnyx.numbers.bulk_mark",
      summary: `${guard.actor.email} bulk-marked ${out.updatedCount} phone number(s)`,
      targetType: "phone_number_batch",
      targetId: `${out.updatedCount}_numbers`,
      metadata: {
        updatedCount: out.updatedCount,
        addTags: body?.addTags,
        removeTags: body?.removeTags,
        productOverride: body?.productOverride,
        clearProductOverride: body?.clearProductOverride,
        usageStatusOverride: body?.usageStatusOverride,
        doNotRelease: body?.doNotRelease,
      },
    });

    return NextResponse.json(out);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to bulk-update phone numbers" },
      { status: 400 }
    );
  }
}
