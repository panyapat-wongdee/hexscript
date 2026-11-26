"use client";

import { useState, type ComponentProps } from "react";
import { cn } from "@/lib/utils";

export interface SwitchProps
  extends Omit<ComponentProps<"button">, "onChange" | "role" | "aria-checked"> {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
}

export function Switch({
  checked: controlledChecked,
  defaultChecked = false,
  onCheckedChange,
  disabled,
  className,
  onClick,
  ...props
}: SwitchProps) {
  const [uncontrolledChecked, setUncontrolledChecked] =
    useState(defaultChecked);
  const isControlled = controlledChecked !== undefined;
  const isChecked = isControlled ? controlledChecked : uncontrolledChecked;

  function handleToggle() {
    if (disabled) {
      return;
    }
    const next = !isChecked;
    if (!isControlled) {
      setUncontrolledChecked(next);
    }
    onCheckedChange?.(next);
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isChecked}
      data-state={isChecked ? "checked" : "unchecked"}
      disabled={disabled}
      onClick={(event) => {
        handleToggle();
        onClick?.(event);
      }}
      className={cn(
        "peer inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-border p-0.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        isChecked ? "bg-primary" : "bg-secondary",
        className
      )}
      {...props}
    >
      <span
        className={cn(
          "pointer-events-none block h-4.5 w-4.5 rounded-full shadow-sm transition-transform",
          isChecked
            ? "translate-x-5 bg-primary-foreground"
            : "translate-x-0 bg-muted-foreground"
        )}
      />
    </button>
  );
}
