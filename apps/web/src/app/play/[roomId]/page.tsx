import { PlayWorkspace } from "@/components/game/PlayWorkspace";

interface PlayRoomPageProps {
  params: Promise<{ roomId: string }>;
}

export default async function PlayRoomPage({ params }: PlayRoomPageProps) {
  const { roomId } = await params;
  const normalizedRoomId = decodeURIComponent(roomId).trim().toUpperCase();
  return <PlayWorkspace roomId={normalizedRoomId} />;
}
