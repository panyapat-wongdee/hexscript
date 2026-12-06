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
        <main className="flex min-h-screen items-center justify-center bg-background px-4">
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
            <p className="text-sm text-muted-foreground">Loading Replay Theater…</p>
          </div>
        </main>
      }
    >
      <ReplayWorkspace initialRoomId={params.roomId ?? null} />
    </Suspense>
  );
}
