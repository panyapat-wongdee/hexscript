import type { Metadata } from "next";
import { Suspense } from "react";
import { ReplayWorkspace } from "@/components/replay/ReplayWorkspace";

export const metadata: Metadata = {
  title: "Match Replay Theater",
  description: "Review local match replays, scrub turn-by-turn actions, and share replay links.",
};

export default async function ReplayPage({
  searchParams,
}: {
  searchParams: Promise<{ roomId?: string }>;
}) {
  const params = await searchParams;
  return (
    <Suspense fallback={null}>
      <ReplayWorkspace initialRoomId={params.roomId ?? null} />
    </Suspense>
  );
}
