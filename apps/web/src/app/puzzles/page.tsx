import type { Metadata } from "next";
import { PuzzleWorkspace } from "@/components/puzzles/PuzzleWorkspace";

export const metadata: Metadata = {
  title: "Puzzle Missions",
  description: "10 client-side HexScript tactical puzzle missions with 3-star par ratings.",
  alternates: {
    canonical: "/puzzles",
  },
};

export default function PuzzlesPage() {
  return <PuzzleWorkspace />;
}
