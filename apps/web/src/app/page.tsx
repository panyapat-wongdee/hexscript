import type { Metadata } from "next";
import { LobbyClient } from "@/components/lobby/LobbyClient";

export const metadata: Metadata = {
  alternates: {
    canonical: "/",
  },
};

export default function HomePage() {
  return (
    <div className="hex-tactical-bg min-h-dvh">
      <main
        id="main-content"
        className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col justify-center gap-8 px-4 py-8 sm:px-6 sm:py-12"
      >
        <LobbyClient />
      </main>
    </div>
  );
}
