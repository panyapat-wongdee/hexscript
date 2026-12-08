import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Card({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "rounded-xl border border-border bg-card text-card-foreground shadow-sm",
        className
      )}
      {...props}
    />
  );
}

export interface CardHeaderProps extends ComponentProps<"div"> {
  compact?: boolean;
}

export function CardHeader({
  className,
  compact = false,
  ...props
}: CardHeaderProps) {
  return (
    <div
      className={cn(
        "flex flex-col space-y-1.5",
        compact ? "p-4" : "p-6",
        className
      )}
      {...props}
    />
  );
}

export interface CardTitleProps extends ComponentProps<"h2"> {
  as?: "h2" | "h3" | "h4" | "div";
}

export function CardTitle({
  as: Comp = "h2",
  className,
  ...props
}: CardTitleProps) {
  return (
    <Comp
      className={cn("text-lg font-semibold leading-none tracking-tight", className)}
      {...props}
    />
  );
}

export function CardDescription({ className, ...props }: ComponentProps<"p">) {
  return (
    <p
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

export interface CardContentProps extends ComponentProps<"div"> {
  compact?: boolean;
}

export function CardContent({
  className,
  compact = false,
  ...props
}: CardContentProps) {
  return (
    <div
      className={cn(compact ? "p-4 pt-0" : "p-6 pt-0", className)}
      {...props}
    />
  );
}

export function CardFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn("flex items-center p-6 pt-0", className)}
      {...props}
    />
  );
}
