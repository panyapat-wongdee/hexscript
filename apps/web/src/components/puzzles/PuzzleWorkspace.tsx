"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Cpu,
  Lightbulb,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  StepForward,
  Trophy,
  Zap,
} from "lucide-react";
import { ActionFeed } from "@/components/game/ActionFeed";
import { HexBoard } from "@/components/game/HexBoard";
import { HexScriptEditor } from "@/components/game/HexScriptEditor";
import { TileInspector } from "@/components/game/TileInspector";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { HexCoord } from "@/lib/hexGeometry";
import { validateHexScript } from "@/lib/hexscriptValidator";
import {
  createPuzzleSession,
  runPuzzleToCompletion,
  stepPuzzleExecution,
  submitPuzzlePlan,
  toRoomViewResponse,
  type PuzzleSession,
} from "@/lib/puzzleEngine";
import {
  loadPuzzleProgress,
  PUZZLE_MISSIONS,
  savePuzzleCompletion,
  type PuzzleMission,
  type PuzzleProgressMap,
} from "@/lib/puzzles";
import {
  simulateTurnPreview,
  type TurnSimulationResult,
} from "@/lib/turnSimulator";
import { cn } from "@/lib/utils";
import type { PlaybackSpeed } from "@/types/hexscript";

const SPEED_INTERVAL_MS: Record<Exclude<PlaybackSpeed, "INSTANT">, number> = {
  X1: 450,
  X2: 220,
  X4: 95,
};

const emptySubscribe = () => () => {};

function useIsClient(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

export interface PuzzleWorkspaceProps {
  skipLocalMonacoBootstrap?: boolean;
}

export function PuzzleWorkspace({
  skipLocalMonacoBootstrap = false,
}: PuzzleWorkspaceProps = {}) {
  const isClient = useIsClient();
  const [missionIndex, setMissionIndex] = useState(0);
  const mission: PuzzleMission = PUZZLE_MISSIONS[missionIndex];

  const [session, setSession] = useState<PuzzleSession>(() =>
    createPuzzleSession(PUZZLE_MISSIONS[0])
  );
  const sessionRef = useRef<PuzzleSession>(session);
  const [draftPlan, setDraftPlan] = useState<string>(
    PUZZLE_MISSIONS[0].solutionOutline
  );
  const [selectedTile, setSelectedTile] = useState<HexCoord | null>(null);
  const [showHints, setShowHints] = useState(false);
  const [autoRunning, setAutoRunning] = useState(false);
  const [speed, setSpeed] = useState<Exclude<PlaybackSpeed, "INSTANT">>("X2");
  const [simSeed, setSimSeed] = useState(0);
  const [simulationPreview, setSimulationPreview] =
    useState<TurnSimulationResult | null>(null);
  const [progressVersion, setProgressVersion] = useState(0);

  const progress: PuzzleProgressMap = useMemo(() => {
    void progressVersion;
    return isClient ? loadPuzzleProgress() : {};
  }, [isClient, progressVersion]);

  const roomView = useMemo(() => toRoomViewResponse(session), [session]);
  const diagnostics = useMemo(
    () => validateHexScript(draftPlan),
    [draftPlan]
  );

  const commitAndSetSession = useCallback(
    (next: PuzzleSession): PuzzleSession => {
      sessionRef.current = next;
      setSession(next);
      if (next.outcome === "VICTORY") {
        const turnsUsed = Math.max(1, next.realTurn);
        savePuzzleCompletion(mission.id, turnsUsed);
        setProgressVersion((v) => v + 1);
        setAutoRunning(false);
      } else if (next.outcome === "FAILED") {
        setAutoRunning(false);
      }
      return next;
    },
    [mission.id]
  );

  useEffect(() => {
    if (!autoRunning || session.outcome !== "IN_PROGRESS") {
      return;
    }
    const timer = setInterval(() => {
      const cur = sessionRef.current;
      if (cur.outcome !== "IN_PROGRESS") {
        setAutoRunning(false);
        return;
      }
      commitAndSetSession(stepPuzzleExecution(cur));
    }, SPEED_INTERVAL_MS[speed]);
    return () => clearInterval(timer);
  }, [autoRunning, session.outcome, speed, commitAndSetSession]);

  function selectMission(nextIndex: number) {
    const nextMission = PUZZLE_MISSIONS[nextIndex];
    setAutoRunning(false);
    setMissionIndex(nextIndex);
    const fresh = createPuzzleSession(nextMission);
    sessionRef.current = fresh;
    setSession(fresh);
    setDraftPlan(nextMission.solutionOutline);
    setSelectedTile(null);
    setSimulationPreview(null);
    setShowHints(false);
  }

  function handleReset() {
    setAutoRunning(false);
    const fresh = createPuzzleSession(mission);
    sessionRef.current = fresh;
    setSession(fresh);
    setSimulationPreview(null);
  }

  function handleRunInstant() {
    setAutoRunning(false);
    setSimulationPreview(null);
    const fresh = createPuzzleSession(mission);
    commitAndSetSession(runPuzzleToCompletion(fresh, draftPlan));
  }

  function handlePlayPause() {
    const cur = sessionRef.current;
    if (cur.phase === "INIT_PLANNING" || cur.phase === "GAME_OVER") {
      const started = commitAndSetSession(
        submitPuzzlePlan(createPuzzleSession(mission), draftPlan)
      );
      if (started.outcome === "IN_PROGRESS") {
        setAutoRunning(true);
      }
      return;
    }
    if (cur.outcome !== "IN_PROGRESS") {
      return;
    }
    setAutoRunning((prev) => !prev);
  }

  function handleStepAction() {
    setAutoRunning(false);
    setSimulationPreview(null);
    const cur = sessionRef.current;
    const base =
      cur.phase === "INIT_PLANNING" || cur.phase === "GAME_OVER"
        ? submitPuzzlePlan(createPuzzleSession(mission), draftPlan)
        : cur;
    if (base.outcome !== "IN_PROGRESS") {
      commitAndSetSession(base);
      return;
    }
    commitAndSetSession(stepPuzzleExecution(base));
  }

  function handleSimulate() {
    const preview = simulateTurnPreview({
      room: roomView,
      script: draftPlan,
      isDirtyDraft: true,
      randomSeedValue: simSeed,
    });
    setSimulationPreview(preview);
  }

  const solvedCount = PUZZLE_MISSIONS.filter((m) => progress[m.id]?.solved).length;
  const viewerPlayer = roomView.players[0];
  const crewTile =
    viewerPlayer && viewerPlayer.crewRow !== null && viewerPlayer.crewCol !== null
      ? roomView.tiles.find(
          (t) =>
            t.row === viewerPlayer.crewRow && t.col === viewerPlayer.crewCol
        )
      : undefined;

  return (
    <div className="hex-tactical-bg min-h-screen">
      <main className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-4 py-6 sm:px-6">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border/80 pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                HexScript Puzzle Missions
              </h1>
              <Badge variant="secondary" className="gap-1">
                <Cpu className="h-3.5 w-3.5 text-primary" />
                Client-Side Sandbox (0 Server Slots)
              </Badge>
              <Badge variant="outline" className="font-mono">
                {solvedCount}/{PUZZLE_MISSIONS.length} Solved
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Practice economy, Gold Veins, Fog-of-War radar, and obstacle pathing offline in your browser.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/how-to-play"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              <BookOpen className="h-4 w-4 text-primary" />
              How to Play
            </Link>
            <Link
              href="/"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Lobby
            </Link>
          </div>
        </header>

        <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
          <aside className="space-y-2">
            {PUZZLE_MISSIONS.map((item, idx) => {
              const entry = progress[item.id];
              const active = idx === missionIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectMission(idx)}
                  className={cn(
                    "flex w-full flex-col gap-1 rounded-lg border px-3 py-2.5 text-left transition-colors",
                    active
                      ? "border-primary bg-primary/15 text-foreground"
                      : "border-border bg-card/85 text-muted-foreground hover:text-foreground"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      {item.title}
                    </span>
                    {entry?.solved && (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                    )}
                  </div>
                  <span className="text-[11px] text-muted-foreground">
                    {item.subtitle}
                  </span>
                  {entry?.solved && (
                    <span className="font-mono text-[10px] text-emerald-400">
                      Best: {entry.bestTurns} {entry.bestTurns === 1 ? "turn" : "turns"}
                    </span>
                  )}
                </button>
              );
            })}
          </aside>

          <div className="min-w-0 space-y-4">
            <Card className="border-border bg-card/90">
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
                <div className="space-y-0.5">
                  <CardTitle className="text-base">{mission.title}</CardTitle>
                  <p className="text-xs text-muted-foreground">
                    {mission.objectiveSummary}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="font-mono">
                    Turn {session.realTurn}/{mission.maxTurns}
                  </Badge>
                  <Badge variant="outline" className="font-mono">
                    Budget: {viewerPlayer?.budget ?? 0}
                  </Badge>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowHints((prev) => !prev)}
                  >
                    <Lightbulb className="h-3.5 w-3.5 text-amber-400" />
                    {showHints ? "Hide Hint" : "Show Hint"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setDraftPlan(mission.solutionOutline);
                      setSimulationPreview(null);
                    }}
                  >
                    <Sparkles className="h-3.5 w-3.5 text-primary" />
                    Load Outline
                  </Button>
                </div>
              </CardHeader>

              {showHints && (
                <CardContent
                  data-testid="puzzle-hints-panel"
                  className="border-t border-border/70 pt-3 text-xs text-amber-200/90"
                >
                  <ul className="list-disc space-y-1 pl-4">
                    {mission.hints.map((hint, idx) => (
                      <li key={idx}>{hint}</li>
                    ))}
                  </ul>
                </CardContent>
              )}
            </Card>

            {session.outcome !== "IN_PROGRESS" && (
              <div
                data-testid="puzzle-outcome-banner"
                className={cn(
                  "flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm",
                  session.outcome === "VICTORY"
                    ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-100"
                    : "border-destructive/50 bg-destructive/15 text-rose-100"
                )}
              >
                <div className="flex items-center gap-2 font-medium">
                  <Trophy className="h-4 w-4" />
                  {session.outcome === "VICTORY"
                    ? `VICTORY! Cleared in ${session.realTurn} ${session.realTurn === 1 ? "turn" : "turns"}.`
                    : `FAILED: ${session.failureReason ?? "Mission objective not met."}`}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleReset}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Retry Mission
                  </Button>
                  {session.outcome === "VICTORY" &&
                    missionIndex < PUZZLE_MISSIONS.length - 1 && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => selectMission(missionIndex + 1)}
                      >
                        Next Mission
                      </Button>
                    )}
                </div>
              </div>
            )}

            <div className="grid gap-4 xl:grid-cols-[1.25fr_1fr]">
              <div className="space-y-4">
                <HexBoard
                  rows={roomView.rows}
                  cols={roomView.cols}
                  tiles={roomView.tiles}
                  players={roomView.players}
                  viewerSeat={0}
                  activeSeatIndex={roomView.activeSeatIndex}
                  selectedTile={selectedTile}
                  highlightedTile={null}
                  onSelectTile={setSelectedTile}
                  simulationPreview={simulationPreview}
                />

                <div className="grid gap-4 sm:grid-cols-2">
                  <TileInspector
                    selectedTile={selectedTile}
                    tiles={roomView.tiles}
                    players={roomView.players}
                    viewerSeat={0}
                  />
                  <ActionFeed
                    events={roomView.recentEvents}
                    players={roomView.players}
                    viewerSeat={0}
                    onFocusTile={setSelectedTile}
                  />
                </div>
              </div>

              <div className="space-y-4">
                <Card className="border-border bg-card/90">
                  <CardContent className="flex flex-wrap items-center gap-2 p-3">
                    <Button
                      type="button"
                      size="sm"
                      disabled={diagnostics.length > 0}
                      onClick={handleRunInstant}
                    >
                      <Zap className="h-3.5 w-3.5" />
                      Run Instant
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={diagnostics.length > 0}
                      onClick={handlePlayPause}
                    >
                      {autoRunning ? (
                        <>
                          <Pause className="h-3.5 w-3.5" />
                          Pause
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5" />
                          Play
                        </>
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={diagnostics.length > 0}
                      onClick={handleStepAction}
                    >
                      <StepForward className="h-3.5 w-3.5" />
                      Step (+1 Action)
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleReset}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset
                    </Button>
                    <div className="ml-auto flex items-center gap-1">
                      {(["X1", "X2", "X4"] as const).map((opt) => (
                        <Button
                          key={opt}
                          type="button"
                          variant={speed === opt ? "default" : "outline"}
                          size="sm"
                          className="h-7 px-2 text-xs"
                          onClick={() => setSpeed(opt)}
                        >
                          {opt}
                        </Button>
                      ))}
                    </div>
                  </CardContent>
                </Card>

                <HexScriptEditor
                  value={draftPlan}
                  onChange={(next) => {
                    setDraftPlan(next);
                    setSimulationPreview(null);
                  }}
                  diagnostics={diagnostics}
                  phase={
                    roomView.phase === "GAME_OVER"
                      ? "INIT_PLANNING"
                      : roomView.phase
                  }
                  revCost={0}
                  isDirty={
                    session.phase !== "INIT_PLANNING" &&
                    draftPlan !== session.seats[0]?.planSource
                  }
                  canSubmit={diagnostics.length === 0}
                  validating={false}
                  onValidate={() => {}}
                  onSubmitPlan={handleRunInstant}
                  skipLocalMonacoBootstrap={skipLocalMonacoBootstrap}
                  myVariables={roomView.myVariables}
                  currentExecutingLine={roomView.currentExecutingLine}
                  onSimulate={handleSimulate}
                  simulationPreview={simulationPreview}
                  onClearSimulation={() => setSimulationPreview(null)}
                  onSelectSimStep={(step) => setSelectedTile(step.to)}
                  randomSeedValue={simSeed}
                  onChangeRandomSeed={setSimSeed}
                  viewerTelemetry={
                    viewerPlayer
                      ? {
                          budget: viewerPlayer.budget,
                          crewRow: viewerPlayer.crewRow,
                          crewCol: viewerPlayer.crewCol,
                          centerDeposit: crewTile?.deposit ?? null,
                        }
                      : undefined
                  }
                />
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
