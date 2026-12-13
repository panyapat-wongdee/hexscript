import type { Metadata } from "next";
import { PuzzleMissionPicker } from "@/components/puzzles/PuzzleMissionPicker";

export const metadata: Metadata = {
  title: "Puzzle Missions",
  description: "10 client-side HexScript tactical puzzle missions with 3-star par ratings.",
  alternates: {
    canonical: "/puzzles",
  },
};

export default function PuzzlesPage() {
  return <PuzzleMissionPicker />;
}
