"use client";

import { useEffect, useId, useRef } from "react";
import { Loader2, Server, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export interface ServerWakeupOverlayProps {
  open: boolean;
  elapsedMs: number;
  title?: string;
  description?: string;
  onCancel: () => void;
}

export function ServerWakeupOverlay({
  open,
  elapsedMs,
  title = "Waking up HexScript Server...",
  description = "Render's free backend sleeps after 15 minutes of inactivity. First request usually takes 30–60 seconds.",
  onCancel,
}: ServerWakeupOverlayProps) {
  const titleId = useId();
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onCancel();
      } else if (event.key === "Tab") {
        event.preventDefault();
        cancelButtonRef.current?.focus();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (previousFocus && previousFocus.isConnected) {
        previousFocus.focus();
      }
    };
  }, [open, onCancel]);

  if (!open) {
    return null;
  }

  const seconds = Math.max(0, Math.floor(elapsedMs / 1000));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="server-wakeup-overlay"
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 px-4 backdrop-blur-sm"
    >
      <Card className="w-full max-w-md border-primary/40 bg-card/95 shadow-2xl">
        <CardContent className="space-y-4 p-6">
          <div className="flex items-start gap-3">
            <div className="rounded-lg border border-primary/40 bg-primary/15 p-2.5 text-primary">
              <Server className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                <h2 id={titleId} className="text-base font-semibold text-foreground">
                  {title}
                </h2>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {description}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-border/80 bg-background/60 px-3 py-2 text-xs">
            <span className="text-muted-foreground">
              Waiting for <code className="font-mono text-foreground">/api/health</code>
            </span>
            <span
              role="status"
              aria-live="polite"
              className="font-mono font-semibold tabular-nums text-primary"
            >
              {seconds}s elapsed
            </span>
          </div>

          <div className="flex justify-end">
            <Button
              ref={cancelButtonRef}
              type="button"
              variant="outline"
              size="sm"
              onClick={onCancel}
            >
              <X className="h-3.5 w-3.5" />
              Cancel
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
