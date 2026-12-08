import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export type RangeSliderProps = Omit<ComponentProps<"input">, "type">;

export function RangeSlider({ className, ...props }: RangeSliderProps) {
  return (
    <input
      type="range"
      className={cn(
        "h-1.5 cursor-pointer rounded-full accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      {...props}
    />
  );
}
