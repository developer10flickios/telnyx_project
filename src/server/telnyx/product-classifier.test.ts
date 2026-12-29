import { describe, expect, it } from "vitest";
import {
  classifyProduct,
  isNumberProtected,
  resolveActivityBucket,
  resolveNumberUsageStatus,
} from "./product-classifier";
import { canonicalPhoneDigits, formatPhoneDisplay, toE164 } from "@/lib/utils";
import type { ProductClassificationRule } from "@/types/telnyx";

const RULES: ProductClassificationRule[] = [
  {
    id: "r1",
    productName: "Convoia Reviews",
    matchField: "webhook_url",
    pattern: "review-api.convoia.com",
    priority: 10,
    enabled: true,
  },
  {
    id: "r2",
    productName: "Convoia Chat",
    matchField: "webhook_url",
    pattern: "staging-rds-api.convoia.com",
    priority: 20,
    enabled: true,
  },
  {
    id: "r3",
    productName: "Convoia Rewards",
    matchField: "profile_name",
    pattern: "reward",
    priority: 30,
    enabled: true,
  },
  {
    id: "r4",
    productName: "Voice AI",
    matchField: "connection_name",
    pattern: "lissa",
    priority: 40,
    enabled: true,
  },
];

describe("phone utilities", () => {
  it("normalizes canonical digits and E.164", () => {
    expect(canonicalPhoneDigits("(206) 555-0199")).toBe("12065550199");
    expect(canonicalPhoneDigits("+12065550199")).toBe("12065550199");
    expect(toE164("206-555-0199")).toBe("+12065550199");
    expect(formatPhoneDisplay("+12065550199")).toBe("+1 (206) 555-0199");
  });
});

describe("product classifier & smart 3-tier usage status", () => {
  it("classifies product by webhook URL, profile name, and SIP connection name", () => {
    expect(
      classifyProduct(
        { webhookUrl: "https://review-api.convoia.com/api/telnyx/webhook" },
        RULES
      )
    ).toBe("Convoia Reviews");
    expect(
      classifyProduct({ profileName: "Convoia Rewards OTP" }, RULES)
    ).toBe("Convoia Rewards");
    expect(
      classifyProduct({ connectionName: "Lissa v3 test line" }, RULES)
    ).toBe("Voice AI");
    expect(
      classifyProduct({ profileName: "Custom Support Line" }, RULES)
    ).toBe("Custom Support Line");
    expect(classifyProduct({}, RULES)).toBe("Unassigned");
  });

  it("computes Used / Available / Idle 30d+ accurately including SIP connections and 30d purchase grace", () => {
    const now = new Date("2026-12-29T12:00:00Z").getTime();

    // Unassigned & no traffic => available (even if newly bought for spare pool)
    expect(resolveNumberUsageStatus({}, now)).toBe("available");
    expect(
      resolveNumberUsageStatus(
        { purchasedAt: "2026-12-25T10:00:00Z" },
        now
      )
    ).toBe("available");

    // Recent traffic (< 30d) => used
    expect(
      resolveNumberUsageStatus(
        { lastUsedAt: "2026-12-25T10:00:00Z" },
        now
      )
    ).toBe("used");

    // Newly purchased (< 30d) WITH active routing (SIP connection or webhook) => used (grace period, not idle_30d)
    expect(
      resolveNumberUsageStatus(
        {
          connectionId: "3121505932693996852",
          connectionName: "ellesa-line",
          purchasedAt: "2026-12-23T20:35:06Z",
        },
        now
      )
    ).toBe("used");

    // Older (> 30d) SIP/Voice connection with no traffic in 30d => idle_30d (not available!)
    expect(
      resolveNumberUsageStatus(
        {
          connectionId: "3058613975152330602",
          connectionName: "Lissa v3 test line",
          purchasedAt: "2026-11-04T01:27:59Z",
        },
        now
      )
    ).toBe("idle_30d");

    // Has webhook/profile and > 30d idle => idle_30d
    expect(
      resolveNumberUsageStatus(
        {
          webhookUrl: "https://review-api.convoia.com/webhook",
          purchasedAt: "2026-08-01T10:00:00Z",
          lastUsedAt: "2026-10-01T10:00:00Z",
        },
        now
      )
    ).toBe("idle_30d");

    // Manual override always wins
    expect(
      resolveNumberUsageStatus(
        {
          override: "available",
          webhookUrl: "https://review-api.convoia.com/webhook",
          lastUsedAt: "2026-12-28T10:00:00Z",
        },
        now
      )
    ).toBe("available");
  });

  it("computes activity buckets and protection locks", () => {
    const now = new Date("2026-12-29T12:00:00Z").getTime();
    expect(resolveActivityBucket("2026-12-29T06:00:00Z", now)).toBe("used_24h");
    expect(resolveActivityBucket("2026-12-25T12:00:00Z", now)).toBe("used_7d");
    expect(resolveActivityBucket("2026-12-10T12:00:00Z", now)).toBe("used_30d");
    expect(resolveActivityBucket("2026-10-10T12:00:00Z", now)).toBe(
      "idle_30d_plus"
    );
    expect(resolveActivityBucket(null, now)).toBe("never");

    expect(isNumberProtected({ doNotRelease: true })).toBe(true);
    expect(isNumberProtected({ telnyxTags: ["VIP", "Protected"] })).toBe(true);
    expect(isNumberProtected({ doNotRelease: false, telnyxTags: ["chat"] })).toBe(
      false
    );
  });
});
