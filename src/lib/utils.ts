import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Normalize 10-digit US/CA numbers to 11-digit `1XXXXXXXXXX` canonical digits key. */
export function canonicalPhoneDigits(raw: string | null | undefined): string {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 10) return `1${digits}`;
  return digits;
}

/** Normalize a phone string to E.164 (`+1XXXXXXXXXX` or `+<country><number>`). */
export function toE164(raw: string | null | undefined): string | null {
  const s = String(raw ?? "").trim();
  const digits = s.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  if (digits.length === 10) return `+1${digits}`;
  if (s.startsWith("+") && digits.length >= 8) return `+${digits}`;
  if (digits.length >= 10) return `+${digits}`;
  return null;
}

/** Human-friendly US/international phone display, e.g. `+1 (206) 555-0148`. */
export function formatPhoneDisplay(raw: string | null | undefined): string {
  if (!raw) return "—";
  const digits = String(raw).replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) {
    return `+1 (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `+1 (${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  return String(raw);
}

/** Flexible phone search matcher ignoring formatting characters. */
export function matchesPhoneSearch(
  phone: string | null | undefined,
  query: string
): boolean {
  if (!phone || !query) return false;
  const qLower = query.trim().toLowerCase();
  if (phone.toLowerCase().includes(qLower)) return true;
  const qDigits = qLower.replace(/\D/g, "");
  if (qDigits.length < 3) return false;
  const pDigits = canonicalPhoneDigits(phone);
  return pDigits.includes(qDigits);
}

export function formatRelativeAge(
  iso: string | Date | null | undefined
): string {
  if (!iso) return "Never";
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return "Never";
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 60) return `${diffDays}d ago`;
  const diffMonths = Math.floor(diffDays / 30);
  return `${diffMonths}mo ago`;
}

export function formatDateTime(iso: string | Date | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
}

export function formatDurationSec(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec)) return "—";
  const total = Math.max(0, Math.round(sec));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const rem = total % 60;
  if (hrs > 0) return `${hrs}h ${mins}m ${rem}s`;
  if (mins > 0) return `${mins}m ${rem}s`;
  return `${rem}s`;
}

export function formatUsd(
  amount: number | string | null | undefined,
  decimals = 2
): string {
  if (amount == null || amount === "") return "$0.00";
  const num = typeof amount === "number" ? amount : Number(amount);
  if (!Number.isFinite(num)) return "$0.00";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: decimals,
    maximumFractionDigits: Math.max(decimals, 4),
  }).format(num);
}

export function formatNumber(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "0";
  return new Intl.NumberFormat("en-US").format(Math.round(n));
}

export function csvEscape(val: unknown): string {
  if (val == null) return "";
  const s = String(val).replace(/\r?\n/g, " ");
  if (/[",]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: unknown[][]
) {
  if (typeof window === "undefined") return;
  const lines = [
    headers.map(csvEscape).join(","),
    ...rows.map((r) => r.map(csvEscape).join(",")),
  ];
  const blob = new Blob([lines.join("\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);

  // Fire-and-forget audit log so every CSV export by any account is recorded
  void fetch("/api/telnyx/audit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      category: "export",
      action: "export.csv_download",
      targetType: "csv_export",
      targetId: filename,
      summary: `Exported ${rows.length} rows to ${filename}`,
      metadata: {
        filename,
        rowCount: rows.length,
        columns: headers,
        path: window.location.pathname,
      },
    }),
  }).catch(() => {});
}
