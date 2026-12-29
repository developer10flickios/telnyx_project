"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Send } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { Dialog } from "@/components/ui/overlays";
import { formatPhoneDisplay } from "@/lib/utils";
import type { TelnyxNumberRow } from "@/types/telnyx";

export function SendTestSmsDialog({
  open,
  onClose,
  numbers,
  onSentInspect,
}: {
  open: boolean;
  onClose: () => void;
  numbers: TelnyxNumberRow[];
  onSentInspect?: (messageUuid: string) => void;
}) {
  const queryClient = useQueryClient();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [text, setText] = useState("");

  const activeNumbers = numbers.filter(
    (n) => !n.status || n.status === "active"
  );
  const effectiveFrom = from || activeNumbers[0]?.phoneNumber || "";
  const estSegments = Math.max(1, Math.ceil((text.length || 1) / 160));

  const sendMut = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/telnyx/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          from: effectiveFrom,
          to: to.trim(),
          text: text.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to send SMS");
      return data;
    },
    onSuccess: async (data) => {
      toast.success(`SMS queued via Telnyx (${data.messageUuid})`);
      setText("");
      await queryClient.invalidateQueries({ queryKey: ["telnyx"] });
      onClose();
      if (data.messageUuid && onSentInspect) {
        onSentInspect(data.messageUuid);
      }
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to send test SMS");
    },
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Send Test SMS via Telnyx"
      description="Send a live outbound text from any active Telnyx number and inspect carrier delivery status immediately."
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-4">
        <div>
          <Label>From (Owned Telnyx Number) *</Label>
          <Select
            value={effectiveFrom}
            onChange={(e) => setFrom(e.target.value)}
          >
            {activeNumbers.map((n) => (
              <option key={n.phoneNumber} value={n.phoneNumber}>
                {formatPhoneDisplay(n.phoneNumber)} — {n.product}
                {n.campaignId ? ` (${n.campaignId})` : ""}
              </option>
            ))}
          </Select>
        </div>

        <div>
          <Label>To (Recipient Phone Number) *</Label>
          <Input
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="+1 (206) 555-0199"
          />
        </div>

        <div>
          <div className="flex items-center justify-between">
            <Label>Message Text *</Label>
            <span className="text-[11px] text-muted-foreground">
              {text.length} chars · ~{estSegments} segment
              {estSegments === 1 ? "" : "s"}
            </span>
          </div>
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Hello from Convoia Telnyx Control Center. Reply STOP to opt out."
            rows={4}
          />
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={
              !effectiveFrom || !to.trim() || !text.trim() || sendMut.isPending
            }
            onClick={() => sendMut.mutate()}
          >
            <Send className="h-3.5 w-3.5" />
            {sendMut.isPending ? "Sending…" : "Send SMS"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
