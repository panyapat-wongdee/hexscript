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
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";
import { ActionFeed } from "@/components/game/ActionFeed";
import { type BoardVfxEffect, HexBoard } from "@/components/game/HexBoard";
import { HexScriptEditor } from "@/components/game/HexScriptEditor";
import { TileInspector } from "@/components/game/TileInspector";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { RangeSlider } from "@/components/ui/range-slider";
import { Select } from "@/components/ui/select";
import type { HexCoord } from "@/lib/hexGeometry";
import { validateHexScript } from "@/lib/hexscriptValidator";
import { getSfxVolume, playSfxCue, resumeSfxContext, setSfxVolume } from "@/lib/sound";
import { loadSfxMuted, saveSfxMuted } from "@/lib/storage";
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
  const [highlightedTile, setHighlightedTile] = useState<HexCoord | null>(null);
  const [showHints, setShowHints] = useState(false);
  const [autoRunning, setAutoRunning] = useState(false);
  const [speed, setSpeed] = useState<Exclude<PlaybackSpeed, "INSTANT">>("X2");
  const [simSeed, setSimSeed] = useState(0);
  const [simulationPreview, setSimulationPreview] =
    useState<TurnSimulationResult | null>(null);
  const [validationNotice, setValidationNotice] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [sfxMutedOverride, setSfxMuted] = useState<boolean | null>(null);
  const sfxMuted = sfxMutedOverride ?? (isClient ? loadSfxMuted() : false);
  const [sfxVolumeOverride, setSfxVolumeOverride] = useState<number | null>(null);
  const sfxVolume = sfxVolumeOverride ?? (isClient ? getSfxVolume() : 0.7);
  const [followAction, setFollowAction] = useState(true);
  const [vfxEffects, setVfxEffects] = useState<BoardVfxEffect[]>([]);
  const [progressVersion, setProgressVersion] = useState(0);
  const [mobileTab, setMobileTab] = useState<"board" | "code" | "intel">("board");

  const sfxMutedRef = useRef(sfxMuted);
  const followActionRef = useRef(followAction);
  const vfxIdRef = useRef(0);
  const vfxTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  useEffect(() => {
    sfxMutedRef.current = sfxMuted;
  }, [sfxMuted]);

  useEffect(() => {
    followActionRef.current = followAction;
  }, [followAction]);

  useEffect(() => {
    const timers = vfxTimersRef.current;
    return () => {
      for (const id of timers) {
        clearTimeout(id);
      }
      timers.clear();
    };
  }, []);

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
    (next: PuzzleSession, options?: { suppressVfx?: boolean }): PuzzleSession => {
      const prev = sessionRef.current;
      const appended =
        next.events.length > prev.events.length
          ? next.events.slice(prev.events.length)
          : next.events.length > 0 && prev.events.length === 0
            ? next.events
            : [];

      const addedEffects: BoardVfxEffect[] = [];
      let batchCue: Parameters<typeof playSfxCue>[0] | null = null;
      let batchPriority = -1;
      const pickCue = (
        cue: Parameters<typeof playSfxCue>[0],
        priority: number
      ) => {
        if (priority > batchPriority) {
          batchCue = cue;
          batchPriority = priority;
        }
      };

      for (const ev of appended) {
        if (ev.redacted) {
          continue;
        }
        const skipped = /\bskipped\b|blocked|missed off-grid|^Shot neutral tile\b/i.test(
          ev.message
        );
        if (ev.type === "SHOOT" && !skipped) pickCue("shoot", 5);
        else if (ev.type === "INVEST" && !skipped) pickCue("invest", 2);
        else if (ev.type === "COLLECT" && !skipped) pickCue("collect", 3);
        else if (ev.type === "RELOCATE") pickCue("relocate", 4);
        else if (ev.type === "MOVE" && !skipped) pickCue("move", 1);
        else if (ev.type === "SCRIPT_ERROR") pickCue("error", 6);
        else if (ev.type === "VICTORY") pickCue("victory", 7);
        else if (ev.type === "DEFEAT") pickCue("defeat", 7);

        if (ev.row !== null && ev.col !== null) {
          if (followActionRef.current) {
            setHighlightedTile({ row: ev.row, col: ev.col });
          }
          if (
            !options?.suppressVfx &&
            !skipped &&
            (ev.type === "SHOOT" ||
              ev.type === "INVEST" ||
              ev.type === "COLLECT" ||
              ev.type === "RELOCATE" ||
              ev.type === "DEFEAT" ||
              ev.type === "VICTORY")
          ) {
            vfxIdRef.current += 1;
            const actingSeat = prev.seats[ev.seatIndex] ?? prev.seats[0];
            addedEffects.push({
              id: `pvfx-${vfxIdRef.current}`,
              kind: ev.type,
              targetRow: ev.row,
              targetCol: ev.col,
              fromRow: actingSeat?.crewCoord?.row,
              fromCol: actingSeat?.crewCoord?.col,
            });
          }
        }
      }

      if (next.outcome === "VICTORY" && prev.outcome !== "VICTORY") {
        pickCue("victory", 7);
      } else if (next.outcome === "FAILED" && prev.outcome !== "FAILED") {
        pickCue("defeat", 7);
      }

      if (batchCue !== null) {
        playSfxCue(batchCue, sfxMutedRef.current);
      }
      if (addedEffects.length > 0) {
        const addedIds = new Set(addedEffects.map((fx) => fx.id));
        setVfxEffects((cur) => [...cur, ...addedEffects]);
        const tid = setTimeout(() => {
          vfxTimersRef.current.delete(tid);
          setVfxEffects((cur) => cur.filter((fx) => !addedIds.has(fx.id)));
        }, 650);
        vfxTimersRef.current.add(tid);
      }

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
    const unlock = () => resumeSfxContext();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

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

  const handlePlayPauseRef = useRef<() => void>(() => {});
  const handleStepActionRef = useRef<() => void>(() => {});
  const handleRunInstantRef = useRef<() => void>(() => {});

  const hasSyntaxErrors = diagnostics.some((d) => d.severity !== "warning");

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isInteractiveTarget =
        target instanceof Element &&
        Boolean(
          target.closest(
            "input, textarea, select, button, a, [role='button'], [contenteditable='true'], .monaco-editor"
          )
        );
      const isEditing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof Element && Boolean(target.closest(".monaco-editor"))) ||
        Boolean(target instanceof HTMLElement && target.isContentEditable);

      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        if (target instanceof Element && target.closest(".monaco-editor")) {
          return;
        }
        if (!hasSyntaxErrors) {
          event.preventDefault();
          handleRunInstantRef.current();
        }
        return;
      }

      if (
        isEditing ||
        isInteractiveTarget ||
        event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      ) {
        return;
      }

      if (event.key === " " || event.code === "Space") {
        if (!hasSyntaxErrors) {
          event.preventDefault();
          handlePlayPauseRef.current();
        }
      } else if (event.key === "n" || event.key === "N") {
        if (!autoRunning && !hasSyntaxErrors) {
          event.preventDefault();
          handleStepActionRef.current();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [autoRunning, hasSyntaxErrors]);

  function selectMission(nextIndex: number) {
    const nextMission = PUZZLE_MISSIONS[nextIndex];
    setAutoRunning(false);
    setMissionIndex(nextIndex);
    const fresh = createPuzzleSession(nextMission);
    sessionRef.current = fresh;
    setSession(fresh);
    setDraftPlan(nextMission.solutionOutline);
    setSelectedTile(null);
    setHighlightedTile(null);
    setSimulationPreview(null);
    setValidationNotice(null);
    setShowHints(false);
  }

  function handleReset() {
    setAutoRunning(false);
    const fresh = createPuzzleSession(mission);
    sessionRef.current = fresh;
    setSession(fresh);
    setHighlightedTile(null);
    setSimulationPreview(null);
  }

  function handleRunInstant() {
    setAutoRunning(false);
    setSimulationPreview(null);
    setValidationNotice(null);
    const fresh = createPuzzleSession(mission);
    commitAndSetSession(runPuzzleToCompletion(fresh, draftPlan), { suppressVfx: true });
  }

  function handlePlayPause() {
    const cur = sessionRef.current;
    const dirtyInActiveRun =
      cur.phase !== "INIT_PLANNING" && draftPlan !== cur.seats[0]?.planSource;
    if (
      cur.phase === "INIT_PLANNING" ||
      cur.phase === "GAME_OVER" ||
      dirtyInActiveRun
    ) {
      setValidationNotice(null);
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
    setValidationNotice(null);
    const cur = sessionRef.current;
    const dirtyInActiveRun =
      cur.phase !== "INIT_PLANNING" && draftPlan !== cur.seats[0]?.planSource;
    const base =
      cur.phase === "INIT_PLANNING" ||
      cur.phase === "GAME_OVER" ||
      dirtyInActiveRun
        ? submitPuzzlePlan(createPuzzleSession(mission), draftPlan)
        : cur;
    if (base.outcome !== "IN_PROGRESS") {
      commitAndSetSession(base);
      return;
    }
    commitAndSetSession(stepPuzzleExecution(base));
  }

  useEffect(() => {
    handlePlayPauseRef.current = handlePlayPause;
    handleStepActionRef.current = handleStepAction;
    handleRunInstantRef.current = handleRunInstant;
  });

  function handleCheckSyntax() {
    const issues = validateHexScript(draftPlan);
    const errors = issues.filter((issue) => issue.severity === "error");
    if (issues.length === 0) {
      setValidationNotice({
        ok: true,
        message: "Syntax valid — ready to run or simulate.",
      });
    } else if (errors.length === 0) {
      const first = issues[0]!;
      setValidationNotice({
        ok: true,
        message: `Ready to run with ${issues.length} ${issues.length === 1 ? "warning" : "warnings"} (Line ${first.line}: ${first.message})`,
      });
    } else {
      const first = errors[0]!;
      setValidationNotice({
        ok: false,
        message: `${errors.length} syntax ${errors.length === 1 ? "issue" : "issues"} found (Line ${first.line}: ${first.message})`,
      });
    }
  }

  function handleToggleSfx() {
    setSfxMuted((prev) => {
      const next = !(prev ?? loadSfxMuted());
      saveSfxMuted(next);
      if (!next) {
        resumeSfxContext();
      }
      return next;
    });
  }

  function handleSimulate() {
    const simRoom =
      session.phase === "GAME_OVER"
        ? toRoomViewResponse(createPuzzleSession(mission))
        : roomView;
    const preview = simulateTurnPreview({
      room: simRoom,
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
  const centerTile =
    viewerPlayer &&
    viewerPlayer.cityCenterRow !== null &&
    viewerPlayer.cityCenterCol !== null
      ? roomView.tiles.find(
          (t) =>
            t.row === viewerPlayer.cityCenterRow &&
            t.col === viewerPlayer.cityCenterCol
        )
      : undefined;

  return (
    <div className="hex-tactical-bg min-h-dvh">
      <main id="main-content" className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-4 py-6 sm:px-6">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border/80 pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/icon.svg"
                alt=""
                aria-hidden="true"
                width={24}
                height={24}
                className="h-6 w-6 shrink-0 rounded-md"
              />
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                HexScript Puzzle Missions
              </h1>
              <Badge variant="secondary" className="gap-1">
                <Cpu className="h-3.5 w-3.5 text-primary" />
                Client-Side Sandbox (0 Server Slots)
              </Badge>
              <Badge variant="outline" className="font-mono tabular-nums">
                {solvedCount}/{PUZZLE_MISSIONS.length} Solved
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Practice economy, Gold Veins, Fog-of-War radar, and obstacle pathing offline in your browser.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-8 w-8"
              onClick={handleToggleSfx}
              aria-label={sfxMuted ? "Unmute sound effects" : "Mute sound effects"}
              aria-pressed={sfxMuted}
              title={sfxMuted ? "Unmute sound effects" : "Mute sound effects"}
            >
              {sfxMuted ? (
                <VolumeX className="h-4 w-4 text-muted-foreground" />
              ) : (
                <Volume2 className="h-4 w-4 text-primary" />
              )}
            </Button>
            <RangeSlider
              min={0}
              max={100}
              step={5}
              value={Math.round(sfxVolume * 100)}
              aria-label="Sound effects volume"
              title={`Sound effects volume: ${Math.round(sfxVolume * 100)}%`}
              onChange={(e) => {
                const next = Number(e.target.value) / 100;
                setSfxVolume(next);
                setSfxVolumeOverride(getSfxVolume());
              }}
              className="w-16"
            />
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

        <div className="lg:hidden">
          <Select
            data-testid="mobile-puzzle-mission-select"
            aria-label="Select puzzle mission"
            value={String(missionIndex)}
            onChange={(e) => selectMission(Number(e.target.value))}
            className="w-full bg-card text-xs font-medium"
          >
            {PUZZLE_MISSIONS.map((item, idx) => (
              <option key={item.id} value={String(idx)}>
                {item.title} {progress[item.id]?.solved ? "✓" : ""}
              </option>
            ))}
          </Select>
        </div>

        <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
          <aside aria-label="Puzzle missions" className="hidden space-y-2 lg:block">
            {PUZZLE_MISSIONS.map((item, idx) => {
              const entry = progress[item.id];
              const active = idx === missionIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => selectMission(idx)}
                  className={cn(
                    "flex w-full flex-col gap-1 rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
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
                      {entry.stars ? ` · ${"★".repeat(entry.stars)}${"☆".repeat(3 - entry.stars)}` : ""}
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
                <div className="flex flex-wrap items-center gap-2">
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
                    aria-expanded={showHints}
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
                role="status"
                aria-live="polite"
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

            <div
              data-testid="mobile-puzzle-tabs"
              className="grid grid-cols-3 gap-1.5 rounded-lg border border-border bg-card/95 p-1 lg:hidden"
              role="tablist"
              aria-label="Puzzle workspace sections"
            >
              {(
                [
                  { id: "board", label: "Board" },
                  { id: "code", label: "Code" },
                  { id: "intel", label: "Intel" },
                ] as const
              ).map((tab) => (
                <Button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={mobileTab === tab.id}
                  size="sm"
                  variant={mobileTab === tab.id ? "default" : "ghost"}
                  onClick={() => setMobileTab(tab.id)}
                >
                  {tab.label}
                </Button>
              ))}
            </div>

            <div className="grid gap-4 xl:grid-cols-[1.25fr_1fr]">
              <div className="min-w-0 space-y-4">
                <div className={cn(mobileTab === "board" ? "block" : "hidden lg:block")}>
                  <HexBoard
                    key={mission.id}
                    rows={roomView.rows}
                    cols={roomView.cols}
                    tiles={roomView.tiles}
                    players={roomView.players}
                    viewerSeat={0}
                    activeSeatIndex={roomView.activeSeatIndex}
                    selectedTile={selectedTile}
                    highlightedTile={highlightedTile}
                    onSelectTile={setSelectedTile}
                    vfxEffects={vfxEffects}
                    playbackSpeed={speed}
                    simulationPreview={simulationPreview}
                    followAction={followAction}
                    onToggleFollowAction={setFollowAction}
                  />
                </div>

                <div
                  className={cn(
                    "grid-cols-1 gap-4 xl:grid-cols-2",
                    mobileTab === "intel" ? "grid" : "hidden lg:grid"
                  )}
                >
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

              <div
                className={cn(
                  "min-w-0 space-y-4",
                  mobileTab === "code" ? "block" : "hidden lg:block"
                )}
              >
                <Card className="border-border bg-card/90">
                  <CardContent className="flex flex-wrap items-center gap-2 p-3">
                    <Button
                      type="button"
                      size="sm"
                      disabled={hasSyntaxErrors}
                      onClick={handleRunInstant}
                    >
                      <Zap className="h-3.5 w-3.5" />
                      Run Instant
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={hasSyntaxErrors}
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
                      disabled={hasSyntaxErrors}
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
                    <div
                      className="ml-auto flex items-center gap-1"
                      role="group"
                      aria-label="Playback Speed"
                    >
                      {(["X1", "X2", "X4"] as const).map((opt) => (
                        <Button
                          key={opt}
                          type="button"
                          variant={speed === opt ? "default" : "outline"}
                          size="sm"
                          aria-pressed={speed === opt}
                          className="h-8 px-2.5 text-xs"
                          onClick={() => setSpeed(opt)}
                        >
                          {opt}
                        </Button>
                      ))}
                    </div>
                  </CardContent>
                </Card>

                {validationNotice && (
                  <div
                    role="status"
                    data-testid="puzzle-validation-banner"
                    className={cn(
                      "rounded-lg border px-3 py-2 text-xs",
                      validationNotice.ok
                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                        : "border-amber-500/50 bg-amber-500/10 text-amber-200"
                    )}
                  >
                    {validationNotice.message}
                  </div>
                )}

                <HexScriptEditor
                  value={draftPlan}
                  onChange={(next) => {
                    setDraftPlan(next);
                    setSimulationPreview(null);
                    setValidationNotice(null);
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
                  canSubmit={!hasSyntaxErrors}
                  validating={false}
                  onValidate={handleCheckSyntax}
                  onSubmitPlan={handleRunInstant}
                  hideSubmitButton={true}
                  skipLocalMonacoBootstrap={skipLocalMonacoBootstrap}
                  myVariables={roomView.myVariables}
                  currentExecutingLine={roomView.currentExecutingLine}
                  onSimulate={handleSimulate}
                  simulationPreview={simulationPreview}
                  onClearSimulation={() => setSimulationPreview(null)}
                  onSelectSimStep={(step) => setSelectedTile(step.to)}
                  randomSeedValue={simSeed}
                  onChangeRandomSeed={(nextSeed) => {
                    setSimSeed(nextSeed);
                    if (simulationPreview !== null && roomView) {
                      const simRoom =
                        session.phase === "GAME_OVER"
                          ? toRoomViewResponse(createPuzzleSession(mission))
                          : roomView;
                      setSimulationPreview(
                        simulateTurnPreview({
                          room: simRoom,
                          script: draftPlan,
                          isDirtyDraft:
                            session.phase === "GAME_OVER"
                              ? true
                              : draftPlan !== (session.seats[0]?.planSource ?? ""),
                          randomSeedValue: nextSeed,
                        })
                      );
                    }
                  }}
                  viewerTelemetry={
                    viewerPlayer
                      ? {
                          budget: viewerPlayer.budget,
                          crewRow: viewerPlayer.crewRow,
                          crewCol: viewerPlayer.crewCol,
                          crewDeposit: crewTile?.deposit ?? null,
                          centerDeposit: centerTile?.deposit ?? null,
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
