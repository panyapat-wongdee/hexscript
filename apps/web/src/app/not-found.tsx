import type { Metadata } from "next";
import Link from "next/link";
import { Compass } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Page Not Found",
};

export default function NotFound() {
  return (
    <main
      id="main-content"
      className="hex-tactical-bg flex min-h-dvh items-center justify-center px-4 py-8"
    >
      <Card className="w-full max-w-md border-border bg-card/90 shadow-xl backdrop-blur-sm">
        <CardContent className="flex flex-col items-center gap-4 p-6 text-center">
          <div
            className="flex h-12 w-12 items-center justify-center rounded-xl border border-primary/40 bg-primary/15 text-primary"
            aria-hidden="true"
          >
            <Compass className="h-6 w-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-3xl font-bold tracking-tight">
              404 — Sector Not Found
            </h1>
            <p className="text-sm text-muted-foreground">
              The requested HexScript page or match route does not exist.
            </p>
          </div>
          <Link href="/" className={buttonVariants({ variant: "default" })}>
            Return to Lobby
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
