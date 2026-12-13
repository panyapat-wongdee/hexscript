import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PuzzleWorkspace } from "@/components/puzzles/PuzzleWorkspace";
import { PUZZLE_MISSIONS } from "@/lib/puzzles";

export function generateStaticParams() {
  return PUZZLE_MISSIONS.map((mission) => ({
    missionId: mission.id,
  }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ missionId: string }>;
}): Promise<Metadata> {
  const { missionId } = await params;
  const mission = PUZZLE_MISSIONS.find((m) => m.id === missionId);
  if (!mission) {
    return { title: "Puzzle Mission" };
  }
  return {
    title: mission.title,
    description: mission.objectiveSummary,
    alternates: {
      canonical: `/puzzles/${mission.id}`,
    },
  };
}

export default async function PuzzleMissionPage({
  params,
}: {
  params: Promise<{ missionId: string }>;
}) {
  const { missionId } = await params;
  const exists = PUZZLE_MISSIONS.some((m) => m.id === missionId);
  if (!exists) {
    notFound();
  }
  return <PuzzleWorkspace initialMissionId={missionId} />;
}
