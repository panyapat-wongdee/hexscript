import Link from "next/link";
import { ArrowLeft, Monitor } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

export interface ViewportNoticeProps {
  title?: string;
}

/**
 * Displayed below the 768px breakpoint where the split-pane Tactical IDE Cockpit
 * yields to Tablet and Laptop+ viewports.
 */
export function ViewportNotice({ title }: ViewportNoticeProps) {
  return (
    <div
      data-testid="viewport-notice"
      className="flex min-h-dvh flex-col items-center justify-center bg-[var(--surface-canvas)] px-6 py-10 text-center md:hidden"
    >
      <div className="w-full max-w-sm space-y-4 rounded-lg border border-border bg-[var(--surface-panel)] p-6">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-md border border-border bg-[var(--surface-elevated)] text-primary">
          <Monitor className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="space-y-1.5">
          <p className="text-sm font-semibold text-foreground">
            {title ? `${title} requires a larger display` : "Tablet or Laptop display required"}
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            The HexScript Tactical IDE Cockpit is designed for screens at least{" "}
            <span className="font-mono text-foreground">768px</span> wide so the hex grid and code editor stay visible together.
          </p>
        </div>
        <Link href="/" className={buttonVariants({ variant: "outline", size: "sm" })}>
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Lobby
        </Link>
      </div>
    </div>
  );
}
