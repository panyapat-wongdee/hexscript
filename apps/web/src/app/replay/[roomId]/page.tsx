import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ReplayWorkspace } from "@/components/replay/ReplayWorkspace";

interface ReplayRoomPageProps {
  params: Promise<{ roomId: string }>;
}

function safeDecodeRoomId(raw: string): string | null {
  try {
    const decoded = decodeURIComponent(raw).trim().toUpperCase();
    return decoded.length > 0 ? decoded : null;
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: ReplayRoomPageProps): Promise<Metadata> {
  const { roomId } = await params;
  const safeRoomId = safeDecodeRoomId(roomId);
  return {
    title: safeRoomId ? `Replay ${safeRoomId}` : "Match Replay",
    robots: { index: false, follow: false },
  };
}

export default async function ReplayRoomPage({ params }: ReplayRoomPageProps) {
  const { roomId } = await params;
  const normalizedRoomId = safeDecodeRoomId(roomId);
  if (!normalizedRoomId) {
    notFound();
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
        </main>
      }
    >
      <ReplayWorkspace key={normalizedRoomId} initialRoomId={normalizedRoomId} />
    </Suspense>
  );
}
