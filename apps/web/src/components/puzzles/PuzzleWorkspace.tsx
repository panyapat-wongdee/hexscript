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
  ChevronDown,
  Code2,
  Coins,
  Lightbulb,
  Pause,
  Play,
  RotateCcw,
  ScrollText,
  SlidersHorizontal,
  Sparkles,
  StepForward,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";
import { ActionFeed } from "@/components/game/ActionFeed";
import { type BoardVfxEffect, HexBoard } from "@/components/game/HexBoard";
import { HexScriptCheatSheet } from "@/components/game/HexScriptCheatSheet";
import { HexScriptEditor } from "@/components/game/HexScriptEditor";
import { TileInspector } from "@/components/game/TileInspector";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { RangeSlider } from "@/components/ui/range-slider";
import { ViewportNotice } from "@/components/ui/viewport-notice";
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
  const [rightTab, setRightTab] = useState<"code" | "log" | "ref">("code");
  const [editorExpanded, setEditorExpanded] = useState(false);
  const [missionMenuOpen, setMissionMenuOpen] = useState(false);
  const [volumeOpen, setVolumeOpen] = useState(false);
  const missionMenuRef = useRef<HTMLDivElement | null>(null);
  const hintMenuRef = useRef<HTMLDivElement | null>(null);
  const volumeMenuRef = useRef<HTMLDivElement | null>(null);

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

  useEffect(() => {
    if (!missionMenuOpen && !showHints && !volumeOpen) {
      return;
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMissionMenuOpen(false);
        setShowHints(false);
        setVolumeOpen(false);
      }
    };
    const handlePointer = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) {
        return;
      }
      if (
        missionMenuOpen &&
        missionMenuRef.current &&
        !missionMenuRef.current.contains(event.target)
      ) {
        setMissionMenuOpen(false);
      }
      if (showHints && hintMenuRef.current && !hintMenuRef.current.contains(event.target)) {
        setShowHints(false);
      }
      if (
        volumeOpen &&
        volumeMenuRef.current &&
        !volumeMenuRef.current.contains(event.target)
      ) {
        setVolumeOpen(false);
      }
    };
    window.addEventListener("keydown", handleKey);
    window.addEventListener("pointerdown", handlePointer);
    return () => {
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener("pointerdown", handlePointer);
    };
  }, [missionMenuOpen, showHints, volumeOpen]);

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
    setMissionMenuOpen(false);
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

  const handleInsertSnippet = (snippet: string) => {
    const prefix =
      draftPlan.trim().length === 0 ? "" : draftPlan.endsWith("\n") ? "" : "\n";
    setDraftPlan(`${draftPlan}${prefix}${snippet}`);
    setSimulationPreview(null);
    setValidationNotice(null);
    setRightTab("code");
  };

  return (
    <main id="main-content" className="bg-[var(--surface-canvas)]">
      <h1 className="sr-only">HexScript Puzzle Missions</h1>

      <ViewportNotice title="Puzzle Missions" />

      <div className="hidden h-dvh flex-col overflow-hidden bg-[var(--surface-canvas)] md:flex">
        <header className="sticky top-0 z-30 flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border bg-[var(--surface-panel)] px-3">
          <div className="flex min-w-0 items-center gap-2">
            <Link
              href="/"
              aria-label="Back to Lobby"
              title="Back to Lobby"
              className={cn(
                buttonVariants({ variant: "ghost", size: "icon" }),
                "h-7 w-7 px-0"
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/icon.svg"
                alt=""
                aria-hidden="true"
                width={18}
                height={18}
                className="h-4.5 w-4.5 shrink-0 rounded-xs"
              />
              <ArrowLeft className="sr-only" aria-hidden="true" />
            </Link>

            <span className="h-4 w-px bg-border" aria-hidden="true" />

            <div ref={missionMenuRef} className="relative">
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="puzzle-mission-selector"
                aria-haspopup="listbox"
                aria-expanded={missionMenuOpen}
                onClick={() => setMissionMenuOpen((prev) => !prev)}
                className="h-7 gap-1.5 border-border/80 bg-[var(--surface-elevated)] px-2.5 text-xs font-medium"
              >
                <span className="font-mono text-primary">
                  M{missionIndex + 1}/{PUZZLE_MISSIONS.length}
                </span>
                <span className="max-w-[14rem] truncate text-foreground">
                  {mission.title}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              </Button>

              {missionMenuOpen && (
                <div
                  role="listbox"
                  aria-label="Puzzle missions"
                  className="absolute left-0 top-full z-40 mt-1.5 max-h-[70dvh] w-80 space-y-1 overflow-y-auto rounded-md border border-border bg-[var(--surface-panel)] p-1.5 shadow-2xl"
                >
                  {PUZZLE_MISSIONS.map((item, idx) => {
                    const entry = progress[item.id];
                    const active = idx === missionIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={active}
                        onClick={() => selectMission(idx)}
                        className={cn(
                          "flex w-full flex-col gap-0.5 rounded px-2.5 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          active
                            ? "bg-primary/15 text-foreground"
                            : "text-muted-foreground hover:bg-[var(--surface-elevated)] hover:text-foreground"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-foreground">
                            {item.title}
                          </span>
                          {entry?.solved && (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
                          )}
                        </div>
                        <span className="text-[11px] text-muted-foreground">
                          {item.subtitle}
                        </span>
                        {entry?.solved && (
                          <span className="font-mono text-[10px] text-emerald-400">
                            Best: {entry.bestTurns} {entry.bestTurns === 1 ? "turn" : "turns"}
                            {entry.stars
                              ? ` · ${"★".repeat(entry.stars)}${"☆".repeat(3 - entry.stars)}`
                              : ""}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <Badge
              variant="outline"
              className="h-5 px-1.5 font-mono text-[10px] tabular-nums text-muted-foreground"
              title="Missions solved"
            >
              {solvedCount}/{PUZZLE_MISSIONS.length}
            </Badge>
          </div>

          <div className="flex items-center gap-1.5">
            <Badge
              variant="outline"
              className="h-6 border-border/80 bg-[var(--surface-elevated)] px-2 font-mono text-xs tabular-nums"
            >
              Turn {session.realTurn}/{mission.maxTurns}
            </Badge>
            <Badge
              variant="outline"
              className="h-6 gap-1 border-border/80 bg-[var(--surface-elevated)] px-2 font-mono text-xs tabular-nums"
              title="Current puzzle budget"
            >
              <Coins className="h-3 w-3 text-amber-400" aria-hidden="true" />
              {viewerPlayer?.budget ?? 0}
            </Badge>

            <span className="mx-0.5 h-4 w-px bg-border" aria-hidden="true" />

            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-xs"
              aria-label="Load Outline"
              title="Load mission starter outline"
              onClick={() => {
                setDraftPlan(mission.solutionOutline);
                setSimulationPreview(null);
              }}
            >
              <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              Outline
            </Button>

            <div ref={hintMenuRef} className="relative">
              <Button
                type="button"
                variant={showHints ? "default" : "ghost"}
                size="icon"
                className="h-7 w-7"
                aria-expanded={showHints}
                aria-label={showHints ? "Hide Hint" : "Show Hint"}
                title={showHints ? "Hide Hint" : "Show Hint"}
                onClick={() => setShowHints((prev) => !prev)}
              >
                <Lightbulb className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
              </Button>
              {showHints && (
                <div
                  data-testid="puzzle-hints-panel"
                  className="absolute right-0 top-full z-40 mt-1.5 w-80 rounded-md border border-border bg-[var(--surface-panel)] p-3 text-xs text-amber-200/90 shadow-xl"
                >
                  <p className="mb-1.5 font-semibold text-amber-300">Mission Hints</p>
                  <ul className="list-disc space-y-1 pl-4">
                    {mission.hints.map((hint, idx) => (
                      <li key={idx}>{hint}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div ref={volumeMenuRef} className="relative flex items-center gap-0.5">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={handleToggleSfx}
                aria-label={sfxMuted ? "Unmute sound effects" : "Mute sound effects"}
                aria-pressed={sfxMuted}
                title={sfxMuted ? "Unmute sound effects" : "Mute sound effects"}
              >
                {sfxMuted ? (
                  <VolumeX className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                )}
              </Button>
              <Button
                type="button"
                variant={volumeOpen ? "default" : "ghost"}
                size="icon"
                className="h-7 w-7"
                aria-label="Sound volume settings"
                aria-expanded={volumeOpen}
                title={`Volume ${Math.round(sfxVolume * 100)}%`}
                onClick={() => setVolumeOpen((prev) => !prev)}
              >
                <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
              </Button>
              {volumeOpen && (
                <div className="absolute right-0 top-full z-40 mt-1.5 flex items-center gap-2 rounded-md border border-border bg-[var(--surface-panel)] px-3 py-2 shadow-xl">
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
                    className="w-24"
                  />
                  <span className="w-8 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
                    {Math.round(sfxVolume * 100)}%
                  </span>
                </div>
              )}
            </div>

            <Link
              href="/how-to-play"
              aria-label="How to Play"
              title="How to Play"
              className={cn(
                buttonVariants({ variant: "ghost", size: "icon" }),
                "h-7 w-7"
              )}
            >
              <BookOpen className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            </Link>
          </div>
        </header>

        {session.outcome !== "IN_PROGRESS" && (
          <div
            role="status"
            aria-live="polite"
            data-testid="puzzle-outcome-banner"
            className={cn(
              "flex shrink-0 flex-wrap items-center justify-between gap-3 border-b px-3 py-1.5 text-xs",
              session.outcome === "VICTORY"
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-100"
                : "border-destructive/40 bg-destructive/15 text-rose-100"
            )}
          >
            <div className="flex items-center gap-2 font-medium">
              <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
              {session.outcome === "VICTORY"
                ? `VICTORY! Cleared in ${session.realTurn} ${session.realTurn === 1 ? "turn" : "turns"}.`
                : `FAILED: ${session.failureReason ?? "Mission objective not met."}`}
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-xs"
                onClick={handleReset}
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                Retry Mission
              </Button>
              {session.outcome === "VICTORY" &&
                missionIndex < PUZZLE_MISSIONS.length - 1 && (
                  <Button
                    type="button"
                    size="sm"
                    className="h-7 px-2.5 text-xs"
                    onClick={() => selectMission(missionIndex + 1)}
                  >
                    Next Mission
                  </Button>
                )}
            </div>
          </div>
        )}

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div
            className={cn(
              "flex min-w-0 flex-col border-r border-border transition-[width] duration-200",
              editorExpanded ? "w-[35%]" : "w-[58%] lg:w-[60%]"
            )}
          >
            <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-border bg-[var(--surface-panel)] px-3 text-xs">
              <span className="truncate text-foreground">{mission.objectiveSummary}</span>
              <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                {mission.subtitle}
              </span>
            </div>

            <div className="relative min-h-0 flex-1 overflow-hidden">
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
                floatingBottomLeft={
                  <TileInspector
                    variant="floating"
                    selectedTile={selectedTile}
                    tiles={roomView.tiles}
                    players={roomView.players}
                    viewerSeat={0}
                    onClose={() => setSelectedTile(null)}
                  />
                }
              />
            </div>

            <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-t border-border bg-[var(--surface-panel)] px-3">
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  className="h-7 gap-1 px-2.5 text-xs font-semibold"
                  disabled={hasSyntaxErrors}
                  aria-label="Run Instant"
                  title="Run Instant (Ctrl+Enter)"
                  onClick={handleRunInstant}
                >
                  <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                  Instant
                </Button>
                <Button
                  type="button"
                  variant={autoRunning ? "default" : "ghost"}
                  size="icon"
                  className="h-7 w-7"
                  disabled={hasSyntaxErrors}
                  aria-label={autoRunning ? "Pause" : "Play"}
                  title={autoRunning ? "Pause (Space)" : "Play (Space)"}
                  onClick={handlePlayPause}
                >
                  {autoRunning ? (
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  disabled={hasSyntaxErrors}
                  aria-label="Step (+1 Action)"
                  title="Step (+1 Action) [N]"
                  onClick={handleStepAction}
                >
                  <StepForward className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  aria-label="Reset"
                  title="Reset puzzle"
                  onClick={handleReset}
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>

              <div
                className="inline-flex items-center gap-0.5 rounded border border-border bg-[var(--surface-canvas)] p-0.5"
                role="group"
                aria-label="Playback Speed"
              >
                {(["X1", "X2", "X4"] as const).map((opt) => (
                  <Button
                    key={opt}
                    type="button"
                    variant={speed === opt ? "default" : "ghost"}
                    size="sm"
                    aria-pressed={speed === opt}
                    aria-label={opt}
                    className={cn(
                      "h-6 px-2 font-mono text-[11px] tabular-nums",
                      speed !== opt && "text-muted-foreground"
                    )}
                    onClick={() => setSpeed(opt)}
                  >
                    {opt === "X1" ? "1×" : opt === "X2" ? "2×" : "4×"}
                  </Button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex min-w-0 flex-1 flex-col bg-[var(--surface-panel)]">
            <div
              role="tablist"
              aria-label="Puzzle workspace tools"
              className="flex h-9 shrink-0 items-center justify-between border-b border-border bg-[var(--surface-panel)] px-2"
            >
              <div className="flex items-center gap-1">
                <button
                  id="puzzle-tab-code"
                  type="button"
                  role="tab"
                  aria-selected={rightTab === "code"}
                  aria-controls="puzzle-panel-code"
                  onClick={() => setRightTab("code")}
                  className={cn(
                    "inline-flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    rightTab === "code"
                      ? "bg-[var(--surface-elevated)] text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Code2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  Code
                </button>
                <button
                  id="puzzle-tab-log"
                  type="button"
                  role="tab"
                  aria-selected={rightTab === "log"}
                  aria-controls="puzzle-panel-log"
                  onClick={() => setRightTab("log")}
                  className={cn(
                    "inline-flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    rightTab === "log"
                      ? "bg-[var(--surface-elevated)] text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <ScrollText className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  Log
                  {roomView.recentEvents.length > 0 && (
                    <span className="rounded bg-[var(--surface-canvas)] px-1 font-mono text-[10px] tabular-nums text-muted-foreground">
                      {roomView.recentEvents.length}
                    </span>
                  )}
                </button>
                <button
                  id="puzzle-tab-ref"
                  type="button"
                  role="tab"
                  aria-selected={rightTab === "ref"}
                  aria-controls="puzzle-panel-ref"
                  onClick={() => setRightTab("ref")}
                  className={cn(
                    "inline-flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    rightTab === "ref"
                      ? "bg-[var(--surface-elevated)] text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <BookOpen className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  Ref
                </button>
              </div>
            </div>

            {validationNotice && (
              <div
                role="status"
                data-testid="puzzle-validation-banner"
                className={cn(
                  "shrink-0 border-b px-3 py-1.5 text-xs",
                  validationNotice.ok
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                    : "border-amber-500/50 bg-amber-500/10 text-amber-200"
                )}
              >
                {validationNotice.message}
              </div>
            )}

            {rightTab === "code" && (
              <div
                id="puzzle-panel-code"
                role="tabpanel"
                aria-labelledby="puzzle-tab-code"
                className="flex min-h-0 flex-1 flex-col overflow-hidden"
              >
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
                  fillHeight={true}
                  hideCheatSheetButton={true}
                  expanded={editorExpanded}
                  onToggleExpand={() => setEditorExpanded((prev) => !prev)}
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
            )}

            {rightTab === "log" && (
              <div
                id="puzzle-panel-log"
                role="tabpanel"
                aria-labelledby="puzzle-tab-log"
                className="flex min-h-0 flex-1 flex-col overflow-hidden"
              >
                <ActionFeed
                  borderless={true}
                  events={roomView.recentEvents}
                  players={roomView.players}
                  viewerSeat={0}
                  onFocusTile={setSelectedTile}
                />
              </div>
            )}

            {rightTab === "ref" && (
              <div
                id="puzzle-panel-ref"
                role="tabpanel"
                aria-labelledby="puzzle-tab-ref"
                className="min-h-0 flex-1 overflow-y-auto p-3"
              >
                <HexScriptCheatSheet onInsertSnippet={handleInsertSnippet} />
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
