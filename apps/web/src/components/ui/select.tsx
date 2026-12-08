import type { ComponentProps } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const selectVariants = cva(
  "rounded-md border border-input bg-background/80 text-foreground shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
  {
    variants: {
      size: {
        default: "h-9 px-3 py-1 text-sm [@media(pointer:coarse)]:min-h-11",
        sm: "h-8 px-2.5 text-xs [@media(pointer:coarse)]:min-h-11",
      },
    },
    defaultVariants: {
      size: "default",
    },
  }
);

export type SelectProps = Omit<ComponentProps<"select">, "size"> &
  VariantProps<typeof selectVariants>;

export function Select({ className, size, ...props }: SelectProps) {
  return (
    <select
      className={cn(selectVariants({ size, className }))}
      {...props}
    />
  );
}

export { selectVariants };
