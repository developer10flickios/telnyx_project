export interface PresetTagDefinition {
  tag: string;
  label: string;
  tone: TagColorTone;
  description: string;
}

export type TagColorTone =
  | "emerald"
  | "amber"
  | "sky"
  | "blue"
  | "violet"
  | "rose"
  | "teal"
  | "indigo"
  | "slate";

export const SYSTEM_LOCK_TAGS = new Set([
  "protected",
  "do-not-release",
  "locked",
]);

export const PRESET_NUMBER_TAGS: PresetTagDefinition[] = [
  {
    tag: "production",
    label: "Production",
    tone: "emerald",
    description: "Active live production traffic",
  },
  {
    tag: "staging",
    label: "Staging",
    tone: "amber",
    description: "Staging / pre-release environment",
  },
  {
    tag: "testing",
    label: "Testing",
    tone: "sky",
    description: "QA or internal test number",
  },
  {
    tag: "client-live",
    label: "Client-Live",
    tone: "blue",
    description: "Dedicated to a live client account",
  },
  {
    tag: "voice-only",
    label: "Voice-Only",
    tone: "violet",
    description: "Used strictly for calls / call forwarding",
  },
  {
    tag: "sms-only",
    label: "SMS-Only",
    tone: "teal",
    description: "Used strictly for 10DLC / SMS messaging",
  },
  {
    tag: "spare",
    label: "Spare",
    tone: "indigo",
    description: "Reserved spare number ready for assignment",
  },
  {
    tag: "needs-review",
    label: "Needs-Review",
    tone: "amber",
    description: "Flagged to verify usage or release",
  },
  {
    tag: "do-not-touch",
    label: "Do-Not-Touch",
    tone: "rose",
    description: "Critical line — never modify routing",
  },
];

const PRESET_TONE_BY_LOWER = new Map<string, TagColorTone>(
  PRESET_NUMBER_TAGS.map((p) => [p.tag.toLowerCase(), p.tone])
);

const HASH_TONES: TagColorTone[] = [
  "blue",
  "teal",
  "violet",
  "indigo",
  "sky",
  "emerald",
  "amber",
  "rose",
];

export function normalizeTagValue(raw: string | null | undefined): string {
  if (!raw) return "";
  return String(raw)
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 40);
}

/**
 * Merges customTags + telnyxTags cleanly (case-insensitive deduplication),
 * omitting internal release-lock flags already shown by ProtectedBadge.
 */
export function getMergedDisplayTags(
  telnyxTags?: string[] | null,
  customTags?: string[] | null
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  for (const raw of [...(customTags ?? []), ...(telnyxTags ?? [])]) {
    const cleaned = String(raw ?? "").trim();
    if (!cleaned) continue;
    const lower = cleaned.toLowerCase();
    if (SYSTEM_LOCK_TAGS.has(lower)) continue;
    if (seen.has(lower)) continue;
    seen.add(lower);
    out.push(cleaned);
  }

  return out;
}

export function resolveTagTone(tag: string): TagColorTone {
  const lower = tag.trim().toLowerCase();
  const preset = PRESET_TONE_BY_LOWER.get(lower);
  if (preset) return preset;

  if (lower.includes("prod") || lower.includes("live")) return "emerald";
  if (lower.includes("stag") || lower.includes("warn") || lower.includes("review"))
    return "amber";
  if (lower.includes("test") || lower.includes("qa") || lower.includes("dev"))
    return "sky";
  if (lower.includes("voice") || lower.includes("call")) return "violet";
  if (lower.includes("stop") || lower.includes("block") || lower.includes("critical"))
    return "rose";

  let hash = 0;
  for (let i = 0; i < lower.length; i++) {
    hash = (hash * 31 + lower.charCodeAt(i)) >>> 0;
  }
  return HASH_TONES[hash % HASH_TONES.length];
}
