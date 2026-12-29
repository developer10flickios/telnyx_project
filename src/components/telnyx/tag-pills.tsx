"use client";

import { FolderKanban, Layers, Tag, X } from "lucide-react";
import type * as React from "react";
import {
  getMergedDisplayTags,
  normalizeTagValue,
  PRESET_NUMBER_TAGS,
  resolveTagTone,
  type TagColorTone,
} from "@/lib/number-tags";
import { cn } from "@/lib/utils";

export { getMergedDisplayTags, normalizeTagValue, PRESET_NUMBER_TAGS };

const TONE_CLASSES: Record<TagColorTone, string> = {
  emerald:
    "border-emerald-600/30 bg-emerald-500/12 text-emerald-800 dark:border-emerald-400/35 dark:bg-emerald-500/16 dark:text-emerald-200",
  amber:
    "border-amber-600/35 bg-amber-500/14 text-amber-900 dark:border-amber-400/35 dark:bg-amber-500/16 dark:text-amber-200",
  sky:
    "border-sky-600/30 bg-sky-500/12 text-sky-900 dark:border-sky-400/35 dark:bg-sky-500/16 dark:text-sky-200",
  blue:
    "border-blue-600/30 bg-blue-600/10 text-blue-800 dark:border-blue-400/35 dark:bg-blue-500/16 dark:text-blue-200",
  violet:
    "border-violet-600/30 bg-violet-500/12 text-violet-900 dark:border-violet-400/35 dark:bg-violet-500/16 dark:text-violet-200",
  rose:
    "border-rose-600/30 bg-rose-500/12 text-rose-800 dark:border-rose-400/35 dark:bg-rose-500/16 dark:text-rose-200",
  teal:
    "border-teal-600/30 bg-teal-500/12 text-teal-900 dark:border-teal-400/35 dark:bg-teal-500/16 dark:text-teal-200",
  indigo:
    "border-indigo-600/30 bg-indigo-500/12 text-indigo-900 dark:border-indigo-400/35 dark:bg-indigo-500/16 dark:text-indigo-200",
  slate:
    "border-slate-400/40 bg-slate-500/12 text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200",
};

export function NumberTagBadge({
  tag,
  active = false,
  size = "xs",
  onClick,
  onRemove,
  title,
  className,
}: {
  tag: string;
  active?: boolean;
  size?: "xs" | "sm";
  onClick?: (e: React.MouseEvent<HTMLSpanElement>) => void;
  onRemove?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  title?: string;
  className?: string;
}) {
  const tone = resolveTagTone(tag);
  return (
    <span
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      title={title ?? (onClick ? `Filter by tag: ${tag}` : tag)}
      onClick={onClick}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick(e as unknown as React.MouseEvent<HTMLSpanElement>);
              }
            }
          : undefined
      }
      className={cn(
        "inline-flex items-center gap-1 rounded-md border font-semibold whitespace-nowrap transition",
        size === "xs"
          ? "px-1.5 py-0.5 text-[11px] leading-tight"
          : "px-2.5 py-1 text-xs",
        TONE_CLASSES[tone],
        onClick && "cursor-pointer hover:brightness-95 dark:hover:brightness-110",
        active && "ring-2 ring-primary ring-offset-1 ring-offset-background",
        className
      )}
    >
      <Tag className={size === "xs" ? "h-2.5 w-2.5 opacity-75" : "h-3 w-3 opacity-75"} />
      <span>{tag}</span>
      {onRemove ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove(e);
          }}
          aria-label={`Remove tag ${tag}`}
          className="ml-0.5 rounded-xs p-0.5 opacity-75 hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/15 cursor-pointer"
        >
          <X className="h-2.5 w-2.5" />
        </button>
      ) : null}
    </span>
  );
}

export interface ProductSwitchOption {
  name: string;
  count?: number;
}

export function ProductSwitchBar({
  value,
  onChange,
  products,
  totalCount,
  allLabel = "All Projects",
  label = "Projects",
  rightSlot,
  className,
}: {
  value: string;
  onChange: (next: string) => void;
  products: ProductSwitchOption[];
  totalCount?: number;
  allLabel?: string;
  label?: string;
  rightSlot?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-1.5",
        className
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        {label ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
            <FolderKanban className="h-3.5 w-3.5 text-primary" />
            {label}
          </span>
        ) : null}

        <button
          type="button"
          onClick={() => onChange("all")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-semibold transition cursor-pointer",
            value === "all"
              ? "bg-primary text-primary-foreground shadow-xs"
              : "text-muted-foreground hover:bg-accent hover:text-foreground"
          )}
        >
          <Layers className="h-3.5 w-3.5 opacity-80" />
          <span>
            {allLabel}
            {typeof totalCount === "number" ? ` (${totalCount})` : ""}
          </span>
        </button>

        {products.map((p) => {
          const active = value === p.name;
          return (
            <button
              key={p.name}
              type="button"
              onClick={() => onChange(active ? "all" : p.name)}
              className={cn(
                "rounded-lg px-3 py-1.5 text-[13px] font-semibold transition cursor-pointer",
                active
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              )}
            >
              {p.name}
              {typeof p.count === "number" ? (
                <span
                  className={cn(
                    "ml-1.5 rounded-md px-1.5 py-0.5 font-mono text-[11px]",
                    active
                      ? "bg-primary-foreground/20 text-primary-foreground"
                      : "bg-muted text-muted-foreground"
                  )}
                >
                  {p.count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {rightSlot ? <div className="px-1">{rightSlot}</div> : null}
    </div>
  );
}
