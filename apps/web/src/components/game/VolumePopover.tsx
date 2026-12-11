"use client";

import { useEffect, useRef, useState } from "react";
import { SlidersHorizontal, Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RangeSlider } from "@/components/ui/range-slider";

export interface VolumePopoverProps {
  muted: boolean;
  volume: number;
  onToggleMute: () => void;
  onChangeVolume?: (volume: number) => void;
  muteAriaLabel?: string;
}

/**
 * Compact mute toggle paired with an optional volume slider popover for
 * cockpit headers. Dismisses on Escape or outside pointer click.
 */
export function VolumePopover({
  muted,
  volume,
  onToggleMute,
  onChangeVolume,
  muteAriaLabel = "Toggle sound effects",
}: VolumePopoverProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative flex items-center gap-0.5">
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={onToggleMute}
        aria-label={muteAriaLabel}
        aria-pressed={muted}
        title={muted ? "Sound effects muted" : "Sound effects enabled"}
      >
        {muted ? (
          <VolumeX
            className="h-3.5 w-3.5 text-muted-foreground"
            aria-hidden="true"
          />
        ) : (
          <Volume2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
        )}
      </Button>
      {onChangeVolume && (
        <>
          <Button
            type="button"
            variant={open ? "default" : "ghost"}
            size="icon-sm"
            aria-label="Sound volume settings"
            aria-expanded={open}
            title={`Volume ${Math.round(volume * 100)}%`}
            onClick={() => setOpen((prev) => !prev)}
          >
            <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
          </Button>
          {open && (
            <div className="absolute right-0 top-full z-40 mt-1.5 flex items-center gap-2 rounded-md border border-border bg-[var(--surface-panel)] px-3 py-2 shadow-xl">
              <RangeSlider
                min={0}
                max={100}
                step={5}
                value={Math.round(volume * 100)}
                aria-label="Sound effects volume"
                title={`Sound effects volume: ${Math.round(volume * 100)}%`}
                onChange={(e) => onChangeVolume(Number(e.target.value) / 100)}
                className="w-24"
              />
              <span className="w-8 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
                {Math.round(volume * 100)}%
              </span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
