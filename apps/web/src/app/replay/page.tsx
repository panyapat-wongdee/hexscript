import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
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
  const legacyRoomId = params.roomId?.trim().toUpperCase();
  if (legacyRoomId) {
    redirect(`/replay/${encodeURIComponent(legacyRoomId)}`);
  }
  return (
    <Suspense
      fallback={
        <main
          id="main-content"
          role="status"
          aria-live="polite"
          className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-[var(--surface-canvas)] px-4 py-8"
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
            <div className="h-64 animate-pulse rounded-lg border border-border bg-[var(--surface-panel)] motion-reduce:animate-none" />
            <div className="h-64 animate-pulse rounded-lg border border-border bg-[var(--surface-panel)] motion-reduce:animate-none" />
            <div className="h-64 animate-pulse rounded-lg border border-border bg-[var(--surface-panel)] motion-reduce:animate-none" />
          </div>
        </main>
      }
    >
      <ReplayWorkspace initialRoomId={params.roomId ?? null} />
    </Suspense>
  );
}
