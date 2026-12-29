import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db/mongoose";
import { canonicalPhoneDigits, toE164 } from "@/lib/utils";
import {
  TelnyxMessageModel,
  TelnyxNumberModel,
  TelnyxWebhookEventModel,
} from "@/models";
import { recomputeNumberActivityPointers } from "@/server/telnyx/sync.service";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const data = body?.data ?? {};
    const eventId = String(data?.id ?? `evt-${Date.now()}`);
    const eventType = String(data?.event_type ?? "unknown");
    const payload = data?.payload ?? {};
    const occurredAt = data?.occurred_at
      ? new Date(data.occurred_at)
      : new Date();

    await connectToDatabase();

    // Idempotent webhook event deduplication
    const existingEvt = await TelnyxWebhookEventModel.findOne({ eventId })
      .lean()
      .exec();
    if (existingEvt) {
      await TelnyxWebhookEventModel.updateOne(
        { eventId },
        { $inc: { duplicateCount: 1 } }
      ).exec();
      return NextResponse.json({ received: true, duplicate: true });
    }

    const msgUuid = payload?.id ? String(payload.id) : null;
    const fromPhone =
      typeof payload?.from === "object"
        ? toE164(payload.from?.phone_number)
        : toE164(payload?.from);
    const toPhone = Array.isArray(payload?.to)
      ? toE164(payload.to[0]?.phone_number)
      : typeof payload?.to === "object"
        ? toE164(payload.to?.phone_number)
        : toE164(payload?.to);

    const isInbound =
      eventType === "message.received" ||
      String(payload?.direction ?? "").toLowerCase() === "inbound";

    const ownDigits = canonicalPhoneDigits(isInbound ? toPhone : fromPhone);

    await TelnyxWebhookEventModel.create({
      eventId,
      eventType,
      messageUuid: msgUuid,
      from: fromPhone,
      to: toPhone,
      ownPhoneDigits: ownDigits || null,
      outcome: "processed",
      duplicateCount: 0,
      payload: body,
      occurredAt,
    });

    if (eventType.startsWith("message.") && msgUuid) {
      const text =
        typeof payload?.text === "string" && payload.text.trim() !== ""
          ? payload.text
          : null;
      const toStatus = Array.isArray(payload?.to)
        ? payload.to[0]?.status
        : payload?.status;
      const err0 = Array.isArray(payload?.errors) ? payload.errors[0] : null;
      const costAmt = Number(payload?.cost?.amount ?? 0);

      await TelnyxMessageModel.findOneAndUpdate(
        { messageUuid: msgUuid },
        {
          $set: {
            direction: isInbound ? "inbound" : "outbound",
            messageType: payload?.type ? String(payload.type) : "SMS",
            from: fromPhone,
            to: toPhone,
            ownPhoneNumber: isInbound ? toPhone : fromPhone,
            ownPhoneDigits: ownDigits || null,
            counterpartyPhone: isInbound ? fromPhone : toPhone,
            ...(payload?.messaging_profile_id
              ? { messagingProfileId: String(payload.messaging_profile_id) }
              : {}),
            ...(text ? { text, textStatus: "available" } : {}),
            deliveryStatus: String(
              toStatus ?? (isInbound ? "received" : "sent")
            ).toLowerCase(),
            parts: Number(payload?.parts ?? 1) || 1,
            encoding: payload?.encoding ? String(payload.encoding) : null,
            ...(Number.isFinite(costAmt) && costAmt > 0
              ? { cost: Math.abs(costAmt) }
              : {}),
            ...(err0?.code ? { errorCode: String(err0.code) } : {}),
            ...(err0?.title ? { errorTitle: String(err0.title) } : {}),
            ...(err0?.detail ? { errorDetail: String(err0.detail) } : {}),
            rawPayload: payload,
            sentAt: occurredAt,
          },
          $setOnInsert: {
            messageUuid: msgUuid,
            source: "webhook",
            ...(!text ? { text: null, textStatus: "not_loaded" } : {}),
          },
        },
        { upsert: true }
      ).exec();

      if (ownDigits) {
        const exists = await TelnyxNumberModel.exists({
          phoneDigits: ownDigits,
        });
        if (exists) {
          await recomputeNumberActivityPointers([ownDigits]);
        }
      }
    }

    return NextResponse.json({ received: true });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Webhook processing error" },
      { status: 400 }
    );
  }
}
