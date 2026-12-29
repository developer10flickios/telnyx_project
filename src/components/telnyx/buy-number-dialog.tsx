"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, ShoppingCart } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { CopyablePhone } from "@/components/telnyx/copyable-phone";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { Dialog } from "@/components/ui/overlays";
import { Badge } from "@/components/ui/surface";
import type { TelnyxCampaignRow, TelnyxProfileRow } from "@/types/telnyx";

interface AvailableNum {
  phoneNumber: string;
  phoneNumberType: string;
  region: string | null;
  rateCenter: string | null;
  monthlyCost: string;
  upfrontCost: string;
  currency: string;
  features: string[];
}

export function BuyNumberDialog({
  open,
  onClose,
  profiles,
  campaigns,
}: {
  open: boolean;
  onClose: () => void;
  profiles: TelnyxProfileRow[];
  campaigns: TelnyxCampaignRow[];
}) {
  const queryClient = useQueryClient();
  const [country, setCountry] = useState("US");
  const [areaCode, setAreaCode] = useState("");
  const [stateCode, setStateCode] = useState("");
  const [numType, setNumType] = useState<"local" | "toll_free">("local");
  const [searchTrigger, setSearchTrigger] = useState(0);

  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [profileId, setProfileId] = useState("");
  const [campaignId, setCampaignId] = useState("");
  const [forwardsTo, setForwardsTo] = useState("");
  const [owner, setOwner] = useState("");
  const [purpose, setPurpose] = useState("");

  const searchQ = useQuery<{ numbers: AvailableNum[] }>({
    queryKey: [
      "telnyx",
      "available-numbers",
      country,
      areaCode,
      stateCode,
      numType,
      searchTrigger,
    ],
    queryFn: async () => {
      const sp = new URLSearchParams({
        country,
        type: numType,
        limit: "25",
      });
      if (areaCode.trim()) sp.set("areaCode", areaCode.trim());
      if (stateCode.trim()) sp.set("state", stateCode.trim());
      const res = await fetch(`/api/telnyx/numbers/available?${sp.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Search failed");
      return data;
    },
    enabled: open,
  });

  const buyMut = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/telnyx/numbers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phoneNumbers: [...selected],
          messagingProfileId: profileId || null,
          campaignId: campaignId || null,
          voiceForwardsTo: forwardsTo.trim() || null,
          assignedOwnerLabel: owner.trim() || null,
          purposeNote: purpose.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Order failed");
      return data;
    },
    onSuccess: async (data) => {
      toast.success(
        `Ordered ${data.phoneNumbers?.length || 1} Telnyx number(s) successfully!`
      );
      setSelected(new Set());
      await queryClient.invalidateQueries({ queryKey: ["telnyx"] });
      onClose();
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to order number");
    },
  });

  const toggleNum = (phone: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(phone)) next.delete(phone);
      else next.add(phone);
      return next;
    });
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Search & Buy Telnyx Phone Numbers"
      description="Search live Telnyx inventory by area code or state, and optionally link a Messaging Profile, 10DLC Campaign, or Call Forwarding immediately."
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div>
            <Label>Country</Label>
            <Select value={country} onChange={(e) => setCountry(e.target.value)}>
              <option value="US">United States (US)</option>
              <option value="CA">Canada (CA)</option>
            </Select>
          </div>
          <div>
            <Label>Type</Label>
            <Select
              value={numType}
              onChange={(e) =>
                setNumType(e.target.value as "local" | "toll_free")
              }
            >
              <option value="local">Local (10DLC)</option>
              <option value="toll_free">Toll-Free</option>
            </Select>
          </div>
          <div>
            <Label>Area Code</Label>
            <Input
              value={areaCode}
              onChange={(e) => setAreaCode(e.target.value)}
              placeholder="e.g. 206, 415"
              maxLength={3}
            />
          </div>
          <div>
            <Label>State / Province</Label>
            <Input
              value={stateCode}
              onChange={(e) => setStateCode(e.target.value)}
              placeholder="e.g. WA, CA, TX"
              maxLength={2}
            />
          </div>
          <div className="flex items-end">
            <Button
              className="w-full"
              variant="outline"
              onClick={() => setSearchTrigger((n) => n + 1)}
              disabled={searchQ.isFetching}
            >
              <Search className="h-3.5 w-3.5" />
              {searchQ.isFetching ? "Searching…" : "Search"}
            </Button>
          </div>
        </div>

        {/* Results */}
        <div className="max-h-60 overflow-y-auto rounded-xl border border-border">
          {searchQ.isLoading ? (
            <p className="p-6 text-center text-xs text-muted-foreground">
              Searching live Telnyx inventory…
            </p>
          ) : searchQ.isError ? (
            <p className="p-6 text-center text-xs text-rose-600">
              {(searchQ.error as Error)?.message}
            </p>
          ) : (searchQ.data?.numbers ?? []).length === 0 ? (
            <p className="p-6 text-center text-xs text-muted-foreground">
              No numbers found for these filters. Try another area code.
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-border bg-muted/80 backdrop-blur">
                <tr>
                  <th className="px-3 py-2 w-8" />
                  <th className="whitespace-nowrap px-3 py-2 font-medium">
                    Phone Number
                  </th>
                  <th className="px-3 py-2 font-medium">Region / Rate Center</th>
                  <th className="px-3 py-2 font-medium">Features</th>
                  <th className="px-3 py-2 text-right font-medium">
                    Monthly Cost
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(searchQ.data?.numbers ?? []).map((n) => {
                  const isChecked = selected.has(n.phoneNumber);
                  return (
                    <tr
                      key={n.phoneNumber}
                      onClick={() => toggleNum(n.phoneNumber)}
                      className="cursor-pointer hover:bg-accent/50"
                    >
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => {}}
                        />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold">
                        <CopyablePhone value={n.phoneNumber} />
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {[n.rateCenter, n.region].filter(Boolean).join(", ") ||
                          "—"}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-1">
                          {n.features.slice(0, 3).map((f) => (
                            <Badge key={f} variant="secondary">
                              {f}
                            </Badge>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        ${n.monthlyCost}/mo
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Optional Immediate Setup */}
        <div className="rounded-xl border border-border bg-muted/20 p-3.5">
          <p className="mb-2.5 text-xs font-semibold text-foreground">
            Optional Post-Purchase Configuration
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label>Attach Messaging Profile</Label>
              <Select
                value={profileId}
                onChange={(e) => setProfileId(e.target.value)}
              >
                <option value="">None (keep in Available Pool)</option>
                {profiles.map((p) => (
                  <option key={p.profileId} value={p.profileId}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>Link 10DLC Campaign</Label>
              <Select
                value={campaignId}
                onChange={(e) => setCampaignId(e.target.value)}
              >
                <option value="">None</option>
                {campaigns
                  .filter((c) => c.canOrderNow)
                  .map((c) => (
                    <option key={c.campaignId} value={c.campaignId}>
                      {c.campaignName} ({c.availableCount} slots free)
                    </option>
                  ))}
              </Select>
            </div>
            <div>
              <Label>Voice Call Forward To (optional)</Label>
              <Input
                value={forwardsTo}
                onChange={(e) => setForwardsTo(e.target.value)}
                placeholder="+1 (206) 555-0100"
              />
            </div>
            <div>
              <Label>Assigned Owner / Project Note</Label>
              <Input
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                placeholder="e.g. Convoia Reviews Pool"
              />
            </div>
            <div className="sm:col-span-2">
              <Label>Purpose Note</Label>
              <Input
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder="Optional note explaining why this number was purchased"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between pt-1">
          <span className="text-xs text-muted-foreground">
            {selected.size} number{selected.size === 1 ? "" : "s"} selected
          </span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              disabled={selected.size === 0 || buyMut.isPending}
              onClick={() => buyMut.mutate()}
            >
              <ShoppingCart className="h-3.5 w-3.5" />
              {buyMut.isPending
                ? "Ordering…"
                : `Purchase ${selected.size > 0 ? `(${selected.size})` : ""}`}
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
