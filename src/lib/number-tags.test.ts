import { describe, expect, it } from "vitest";
import {
  getMergedDisplayTags,
  normalizeTagValue,
  PRESET_NUMBER_TAGS,
  resolveTagTone,
} from "./number-tags";

describe("number-tags helpers", () => {
  it("normalizes whitespace and trims tags safely", () => {
    expect(normalizeTagValue("  client live  ")).toBe("client-live");
    expect(normalizeTagValue("NWFace   Seattle")).toBe("NWFace-Seattle");
    expect(normalizeTagValue("")).toBe("");
    expect(normalizeTagValue(null)).toBe("");
  });

  it("merges customTags and telnyxTags while omitting system lock flags", () => {
    const merged = getMergedDisplayTags(
      ["protected", "chat", "DO-NOT-RELEASE", "Staging"],
      ["staging", "nwface", "locked"]
    );
    expect(merged).toEqual(["staging", "nwface", "chat"]);
  });

  it("resolves semantic tones for preset and custom tags", () => {
    expect(PRESET_NUMBER_TAGS.length).toBeGreaterThanOrEqual(8);
    expect(resolveTagTone("production")).toBe("emerald");
    expect(resolveTagTone("staging")).toBe("amber");
    expect(resolveTagTone("testing")).toBe("sky");
    expect(resolveTagTone("voice-only")).toBe("violet");
    expect(resolveTagTone("do-not-touch")).toBe("rose");
    // Deterministic hash fallback for custom client tag
    expect(resolveTagTone("nwface-clinic")).toBe(
      resolveTagTone("nwface-clinic")
    );
  });
});
