import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PlayWorkspace } from "@/components/game/PlayWorkspace";

interface PlayRoomPageProps {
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

export async function generateMetadata({ params }: PlayRoomPageProps): Promise<Metadata> {
  const { roomId } = await params;
  const safeRoomId = safeDecodeRoomId(roomId);
  return {
    title: safeRoomId ? `Match ${safeRoomId} — HexScript` : "Match — HexScript",
    robots: { index: false, follow: false },
  };
}

export default async function PlayRoomPage({ params }: PlayRoomPageProps) {
  const { roomId } = await params;
  const normalizedRoomId = safeDecodeRoomId(roomId);
  if (!normalizedRoomId) {
    notFound();
  }
  return <PlayWorkspace roomId={normalizedRoomId} />;
}
