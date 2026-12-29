"use client";

import { Check, Copy } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { cn, formatPhoneDisplay } from "@/lib/utils";

export interface CopyablePhoneProps {
  value: string | null | undefined;
  /** Optional click handler when clicking the phone number text itself (e.g. open Number Inspector). */
  onClickNumber?: () => void;
  className?: string;
  textClassName?: string;
  iconSize?: "xs" | "sm";
  fallback?: string;
}

/** Checks whether a raw string is a single US/international phone number (not an email or comma batch). */
export function isSinglePhoneNumber(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed.includes(",") || trimmed.includes("@")) return false;
  const digits = trimmed.replace(/\D/g, "");
  return (
    digits.length >= 10 &&
    digits.length <= 15 &&
    /^[\d+\s().-]+$/.test(trimmed)
  );
}

export function CopyablePhone({
  value,
  onClickNumber,
  className,
  textClassName,
  iconSize = "sm",
  fallback = "—",
}: CopyablePhoneProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const formatted = value ? formatPhoneDisplay(value) : "";
  const hasDigits = Boolean(
    value && String(value).replace(/\D/g, "").length >= 5
  );

  const handleCopy = useCallback(async () => {
    if (!formatted || formatted === "—") return;
    try {
      await navigator.clipboard.writeText(formatted);
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 1600);
      toast.success(`Copied ${formatted}`);
    } catch {
      toast.error("Failed to copy phone number");
    }
  }, [formatted]);

  if (!value || !hasDigits || formatted === "—") {
    return (
      <span className={cn("whitespace-nowrap", className)}>
        {value && formatted !== "—" ? formatted : fallback}
      </span>
    );
  }

  const btnDim = iconSize === "xs" ? "h-5 w-5" : "h-6 w-6";
  const iconDim = iconSize === "xs" ? "h-3 w-3" : "h-3.5 w-3.5";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap font-mono",
        className
      )}
    >
      {onClickNumber ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClickNumber();
          }}
          className={cn(
            "cursor-pointer whitespace-nowrap text-left hover:underline",
            textClassName
          )}
        >
          {formatted}
        </button>
      ) : (
        <span className={cn("whitespace-nowrap", textClassName)}>
          {formatted}
        </span>
      )}
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          void handleCopy();
        }}
        title={`Copy ${formatted}`}
        aria-label={`Copy ${formatted}`}
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer",
          btnDim
        )}
      >
        {copied ? (
          <Check
            className={cn("text-emerald-600 dark:text-emerald-400", iconDim)}
          />
        ) : (
          <Copy className={iconDim} />
        )}
      </button>
    </span>
  );
}
