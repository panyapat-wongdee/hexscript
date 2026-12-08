import type { Metadata } from "next";
import { Suspense } from "react";
import { ReplayWorkspace } from "@/components/replay/ReplayWorkspace";

export const metadata: Metadata = {
  title: "Match Replay Theater",
  description: "Review local match replays, scrub turn-by-turn actions, and share replay links.",
  alternates: {
    canonical: "/replay",
  },
};

export default async function ReplayPage({
  searchParams,
}: {
  searchParams: Promise<{ roomId?: string }>;
}) {
  const params = await searchParams;
  return (
    <Suspense
      fallback={
        <main
          id="main-content"
          role="status"
          aria-live="polite"
          className="hex-tactical-bg flex min-h-dvh flex-col items-center justify-center gap-6 px-4 py-8"
        >
          <div className="flex flex-col items-center gap-3 text-center">
            <div
              aria-hidden="true"
              className="h-8 w-8 animate-spin rounded-full border-2 border-primary/30 border-t-primary motion-reduce:animate-none"
            />
            <p className="text-sm text-muted-foreground">Loading Replay Theater…</p>
          </div>
          <div
            aria-hidden="true"
            className="grid w-full max-w-6xl grid-cols-1 gap-4 lg:grid-cols-[260px_1fr_320px]"
          >
            <div className="h-64 animate-pulse rounded-xl border border-border/60 bg-card/50 motion-reduce:animate-none" />
            <div className="h-64 animate-pulse rounded-xl border border-border/60 bg-card/50 motion-reduce:animate-none" />
            <div className="h-64 animate-pulse rounded-xl border border-border/60 bg-card/50 motion-reduce:animate-none" />
          </div>
        </main>
      }
    >
      <ReplayWorkspace initialRoomId={params.roomId ?? null} />
    </Suspense>
  );
}
