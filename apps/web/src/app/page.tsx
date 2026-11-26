import Image from "next/image";
import Link from "next/link";
import { BookOpen } from "lucide-react";
import { LobbyClient } from "@/components/lobby/LobbyClient";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export default function HomePage() {
  return (
    <div className="hex-tactical-bg min-h-screen">
      <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col justify-center gap-8 px-6 py-12">
        <header className="flex flex-col items-start gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <Image
              src="/logo.png"
              alt="HexScript logo"
              width={64}
              height={64}
              priority
              className="rounded-xl border border-border bg-card/90 p-1 shadow-sm"
            />
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-3xl font-bold tracking-tight text-foreground">
                  HexScript
                </h1>
                <Badge>Tactical Scripting Arena</Badge>
              </div>
              <p className="max-w-xl text-sm text-muted-foreground">
                Program your City Crew, outmaneuver rivals across hexagonal
                territory, and command Fog-of-War matches in real time.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Link
              href="/how-to-play"
              className={cn(buttonVariants({ variant: "outline" }))}
            >
              <BookOpen className="h-4 w-4 text-primary" />
              How to Play
            </Link>
          </div>
        </header>

        <LobbyClient />
      </main>
    </div>
  );
}
