import type {
  ActivityBucket,
  ProductClassificationRule,
  UsageStatus,
} from "@/types/telnyx";

const DAY_MS = 24 * 60 * 60 * 1000;

export function classifyProduct(
  input: {
    webhookUrl?: string | null;
    profileName?: string | null;
    connectionName?: string | null;
    tags?: string[];
    customerReference?: string | null;
  },
  rules: ProductClassificationRule[]
): string {
  const activeRules = [...(rules || [])]
    .filter((r) => r.enabled && r.pattern.trim() !== "")
    .sort((a, b) => a.priority - b.priority);

  const rawProfile = (input.profileName ?? "").trim();
  const webhook = (input.webhookUrl ?? "").trim().toLowerCase();
  const profile = rawProfile.toLowerCase();
  const connName = (input.connectionName ?? "").trim().toLowerCase();
  const custRef = (input.customerReference ?? "").trim().toLowerCase();
  const tagsLower = (input.tags ?? []).map((t) => String(t).trim().toLowerCase());

  for (const rule of activeRules) {
    const needle = rule.pattern.trim().toLowerCase();
    if (!needle) continue;
    if (rule.matchField === "webhook_url" && webhook.includes(needle)) {
      return rule.productName;
    }
    if (rule.matchField === "profile_name" && profile.includes(needle)) {
      return rule.productName;
    }
    if (rule.matchField === "connection_name" && connName.includes(needle)) {
      return rule.productName;
    }
    if (rule.matchField === "customer_reference" && custRef.includes(needle)) {
      return rule.productName;
    }
    if (
      rule.matchField === "tag" &&
      tagsLower.some((t) => t.includes(needle))
    ) {
      return rule.productName;
    }
  }

  if (webhook) return "Other Webhook";
  if (rawProfile) return rawProfile;
  return "Unassigned";
}

export function isPurchasedWithinDays(
  purchasedAt?: Date | string | null,
  days = 30,
  nowMs = Date.now()
): boolean {
  if (!purchasedAt) return false;
  const ts = new Date(purchasedAt).getTime();
  if (!Number.isFinite(ts) || ts <= 0) return false;
  if (ts > nowMs + DAY_MS) return false;
  const ageMs = Math.max(0, nowMs - ts);
  return ageMs <= days * DAY_MS;
}

export function resolveActivityBucket(
  lastUsedAt?: Date | string | null,
  nowMs = Date.now()
): ActivityBucket {
  if (!lastUsedAt) return "never";
  const ts = new Date(lastUsedAt).getTime();
  if (!Number.isFinite(ts) || ts <= 0) return "never";
  const ageMs = Math.max(0, nowMs - ts);
  if (ageMs <= DAY_MS) return "used_24h";
  if (ageMs <= 7 * DAY_MS) return "used_7d";
  if (ageMs <= 30 * DAY_MS) return "used_30d";
  return "idle_30d_plus";
}

export function resolveNumberUsageStatus(
  input: {
    override?: "used" | "available" | null;
    webhookUrl?: string | null;
    messagingProfileId?: string | null;
    campaignId?: string | null;
    connectionId?: string | null;
    connectionName?: string | null;
    voiceForwardingEnabled?: boolean;
    voiceForwardsTo?: string | null;
    productOverride?: string | null;
    assignedOwnerLabel?: string | null;
    purposeNote?: string | null;
    purchasedAt?: Date | string | null;
    lastUsedAt?: Date | string | null;
  },
  nowMs = Date.now()
): UsageStatus {
  if (input.override === "used") return "used";
  if (input.override === "available") return "available";

  const bucket = resolveActivityBucket(input.lastUsedAt, nowMs);
  if (bucket === "used_24h" || bucket === "used_7d" || bucket === "used_30d") {
    return "used";
  }

  const hasActiveRouting = Boolean(
    input.webhookUrl?.trim() ||
      input.messagingProfileId?.trim() ||
      input.campaignId?.trim() ||
      input.connectionId?.trim() ||
      input.connectionName?.trim() ||
      (input.voiceForwardingEnabled && input.voiceForwardsTo?.trim()) ||
      input.productOverride?.trim() ||
      input.assignedOwnerLabel?.trim() ||
      input.purposeNote?.trim()
  );

  if (!hasActiveRouting) {
    return "available";
  }

  if (isPurchasedWithinDays(input.purchasedAt, 30, nowMs)) {
    return "used";
  }

  return "idle_30d";
}

export function isNumberProtected(input: {
  doNotRelease?: boolean | null;
  telnyxTags?: string[] | null;
  customTags?: string[] | null;
}): boolean {
  if (input.doNotRelease) return true;
  const allTags = [
    ...(input.telnyxTags ?? []),
    ...(input.customTags ?? []),
  ].map((t) => String(t).trim().toLowerCase());
  return allTags.some(
    (t) => t === "protected" || t === "do-not-release" || t === "locked"
  );
}
