import { Suspense } from "react";
import { ReplayWorkspace } from "@/components/replay/ReplayWorkspace";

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
