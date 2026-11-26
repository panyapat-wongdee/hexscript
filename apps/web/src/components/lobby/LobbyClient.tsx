"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Code2,
  Cpu,
  EyeOff,
  History,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CreateRoomForm } from "@/components/lobby/CreateRoomForm";
import { JoinRoomForm } from "@/components/lobby/JoinRoomForm";
import { normalizeRoomId } from "@/lib/api";
import { clearSeatSession, loadLastSeatSession } from "@/lib/storage";
import { cn } from "@/lib/utils";

const FEATURE_HIGHLIGHTS = [
  {
    icon: Cpu,
    title: "Custom AST Engine",
    description:
      "Write procedural HexScript plans parsed and executed deterministically by the server.",
  },
  {
    icon: EyeOff,
    title: "True Fog-of-War",
    description:
      "2P Online matches project only owned and adjacent tiles, redacting hidden moves.",
  },
  {
    icon: Code2,
    title: "Live Monaco Diagnostics",
    description:
      "Validate syntax inline and revise strategies between turns with instant error markers.",
  },
] as const;

const emptySubscribe = () => () => {};

function useIsClient(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

function readJoinCodeFromUrl(): string {
  if (typeof window === "undefined") {
    return "";
  }
  const param = new URLSearchParams(window.location.search).get("join");
  return param ? normalizeRoomId(param) : "";
}

export function LobbyClient() {
  const isClient = useIsClient();
  const [selectedTab, setSelectedTab] = useState<string | null>(null);
  const [storageVersion, setStorageVersion] = useState(0);

  const initialJoinCode = isClient ? readJoinCodeFromUrl() : "";
  const activeTab = selectedTab ?? (initialJoinCode ? "join" : "create");

  // Re-evaluate localStorage when client hydrates or user clears the stored session.
  const recentSession =
    isClient && storageVersion >= 0 ? loadLastSeatSession() : null;

  function handleClearRecent() {
    if (!recentSession) {
      return;
    }
    clearSeatSession(recentSession.roomId);
    setStorageVersion((prev) => prev + 1);
  }

  return (
    <div className="space-y-8">
      {recentSession && (
        <Card className="border-primary/40 bg-card/90 backdrop-blur-sm">
          <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 rounded-lg border border-primary/30 bg-primary/10 p-2 text-primary">
                <History className="h-4 w-4" />
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-foreground">
                    Resume Recent Match
                  </span>
                  <Badge variant="outline" className="font-mono">
                    {recentSession.roomId}
                  </Badge>
                  <Badge variant="secondary">
                    {recentSession.mode === "ONE_PLAYER_BOT"
                      ? "1P vs Bot"
                      : "2P Online"}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  Saved seat for{" "}
                  <span className="font-medium text-foreground">
                    {recentSession.playerName}
                  </span>{" "}
                  (Seat {recentSession.seatIndex + 1})
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 self-end sm:self-center">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleClearRecent}
                aria-label="Clear saved match"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </Button>
              <Link
                href={`/play/${recentSession.roomId}`}
                className={cn(buttonVariants({ size: "sm" }))}
              >
                Resume
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="border-border/90 bg-card/90 shadow-lg backdrop-blur-sm">
        <CardHeader className="pb-4">
          <CardTitle>Command Lobby</CardTitle>
          <CardDescription>
            Launch a solo bot skirmish or create/join an online Fog-of-War duel.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Tabs value={activeTab} onValueChange={setSelectedTab}>
            <TabsList className="w-full">
              <TabsTrigger value="create">Create Room</TabsTrigger>
              <TabsTrigger value="join">Join Room</TabsTrigger>
            </TabsList>

            <TabsContent value="create" className="pt-2">
              <CreateRoomForm />
            </TabsContent>

            <TabsContent value="join" className="pt-2">
              <JoinRoomForm
                key={initialJoinCode || "manual"}
                initialRoomId={initialJoinCode}
              />
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      <section
        aria-label="Key Capabilities"
        className="grid gap-4 md:grid-cols-3"
      >
        {FEATURE_HIGHLIGHTS.map((feature) => {
          const Icon = feature.icon;
          return (
            <Card key={feature.title} className="bg-card/75 backdrop-blur-xs">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Icon className="h-4 w-4 text-primary" />
                  {feature.title}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {feature.description}
                </p>
              </CardContent>
            </Card>
          );
        })}
      </section>
    </div>
  );
}
