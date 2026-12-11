import type { Metadata } from "next";
import { LobbyClient } from "@/components/lobby/LobbyClient";

export const metadata: Metadata = {
  alternates: {
    canonical: "/",
  },
};

export default function HomePage() {
  return (
    <div className="min-h-dvh bg-[var(--surface-canvas)]">
      <main
        id="main-content"
        className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6"
      >
        <LobbyClient />
      </main>
    </div>
  );
}
