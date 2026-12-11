"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[HexScript RouteError]", error);
  }, [error]);

  const isProd = process.env.NODE_ENV === "production";
  const displayMessage =
    !isProd && error.message
      ? error.message
      : "An unexpected client error occurred while rendering HexScript.";

  return (
    <main
      id="main-content"
      className="flex min-h-dvh items-center justify-center bg-[var(--surface-canvas)] px-4 py-8"
    >
      <Card className="w-full max-w-md border-destructive/40 bg-[var(--surface-panel)] shadow-none">
        <CardContent className="flex flex-col items-center gap-4 p-6 text-center">
          <div
            className="flex h-12 w-12 items-center justify-center rounded-xl border border-destructive/40 bg-destructive/15 text-rose-400"
            aria-hidden="true"
          >
            <AlertTriangle className="h-6 w-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-2xl font-bold tracking-tight">Something went wrong</h1>
            <p className="text-sm text-muted-foreground">{displayMessage}</p>
            {error.digest && (
              <p className="font-mono text-xs tabular-nums text-muted-foreground">
                Error ID: {error.digest}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <Button type="button" onClick={reset}>
              Try again
            </Button>
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              Back to Lobby
            </Link>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
