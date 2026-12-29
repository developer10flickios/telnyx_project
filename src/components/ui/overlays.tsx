"use client";

import { X } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const openOverlayStack: symbol[] = [];

function useTopmostEscapeClose(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const id = Symbol("overlay");
    openOverlayStack.push(id);

    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        openOverlayStack[openOverlayStack.length - 1] === id
      ) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      const idx = openOverlayStack.lastIndexOf(id);
      if (idx !== -1) openOverlayStack.splice(idx, 1);
    };
  }, [open, onClose]);
}

export function Dialog({
  open,
  onClose,
  title,
  titleContent,
  description,
  children,
  maxWidthClass = "max-w-xl",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  titleContent?: ReactNode;
  description?: string;
  children: ReactNode;
  maxWidthClass?: string;
}) {
  useTopmostEscapeClose(open, onClose);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-60 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={cn(
          "relative max-h-[90vh] w-full overflow-y-auto rounded-2xl border border-border bg-card shadow-2xl",
          maxWidthClass
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-border bg-card/95 px-6 py-4 backdrop-blur">
          <div>
            <h2 className="flex flex-wrap items-center gap-1.5 text-lg font-bold tracking-tight text-foreground">
              {titleContent ?? title}
            </h2>
            {description ? (
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                {description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
}

export function Sheet({
  open,
  onClose,
  title,
  titleContent,
  subtitle,
  children,
  widthClass = "max-w-3xl",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  titleContent?: ReactNode;
  subtitle?: string;
  children: ReactNode;
  widthClass?: string;
}) {
  useTopmostEscapeClose(open, onClose);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={cn(
          "flex h-full w-full flex-col border-l border-border bg-card shadow-2xl",
          widthClass
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border px-6 py-4">
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-1.5 text-lg font-bold tracking-tight text-foreground">
              {titleContent ?? title}
            </h2>
            {subtitle ? (
              <p className="mt-1 truncate text-[13.5px] font-medium text-muted-foreground">
                {subtitle}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-6">{children}</div>
      </div>
    </div>
  );
}
