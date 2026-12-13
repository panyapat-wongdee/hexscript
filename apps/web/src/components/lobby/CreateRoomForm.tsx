"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  Bot,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  Mountain,
  SlidersHorizontal,
  Swords,
  Users,
  Wrench,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { createRoom, HexScriptApiError } from "@/lib/api";
import { sanitizeUserErrorMessage } from "@/lib/errorMessages";
import { maxCornerHexDistance } from "@/lib/hexGeometry";
import { MAX_PLAYER_NAME_LENGTH, saveSeatSession } from "@/lib/storage";
import { cn } from "@/lib/utils";
import {
  type BotDifficulty,
  type BotPersonality,
  DEFAULT_GAME_CONFIG,
  GAME_CONFIG_LIMITS,
  type GameConfig,
  type GameMode,
} from "@/types/hexscript";

const BOT_DIFFICULTIES: readonly {
  value: BotDifficulty;
  label: string;
  hint: string;
}[] = [
  { value: "EASY", label: "Easy", hint: "Passive · Slow economy & border defense" },
  { value: "NORMAL", label: "Normal", hint: "Balanced · Steady expansion & counter-strikes" },
  { value: "HARD", label: "Hard", hint: "Raider · Fast sweeps & aggressive shots" },
  { value: "EXPERT", label: "Expert", hint: "Tactical Hunter · Efficient economy & lethal finishers" },
];

const BOT_PERSONALITIES: readonly {
  value: BotPersonality;
  label: string;
}[] = [
  { value: "BALANCED", label: "Balanced" },
  { value: "RUSHER", label: "Rusher" },
  { value: "ECONOMIST", label: "Economist" },
  { value: "FORTRESS", label: "Fortress" },
  { value: "HUNTER", label: "Hunter" },
];

type MatchArchetypeId = "quick_duel" | "standard" | "gold_rush_frontier" | "mega_map" | "custom";

const MATCH_ARCHETYPES: readonly {
  id: Exclude<MatchArchetypeId, "custom">;
  label: string;
  subtitle: string;
  patch: Partial<GameConfig>;
}[] = [
  {
    id: "quick_duel",
    label: "Quick Duel",
    subtitle: "10×10 · Fast tactical",
    patch: {
      rows: 10,
      cols: 10,
      initPlanSeconds: 120,
      planRevSeconds: 45,
      initBudget: 1500,
      initCenterDeposit: 300,
      revCost: 50,
      maxDeposit: 15000,
      interestPct: 4,
      unlimitedTimers: true,
      minSpawnDistance: 6,
      maxTurns: 30,
      enableTerrain: true,
      territoryWinPercent: 0,
      maxActionsPerTurn: 8,
      secondPlayerBudgetBonusPct: 10,
    },
  },
  {
    id: "standard",
    label: "Standard",
    subtitle: "14×14 · Balanced terrain",
    patch: { ...DEFAULT_GAME_CONFIG },
  },
  {
    id: "gold_rush_frontier",
    label: "Gold Rush Frontier",
    subtitle: "14×12 · Terrain + Territory 50%",
    patch: {
      rows: 14,
      cols: 12,
      initPlanSeconds: 180,
      planRevSeconds: 60,
      initBudget: 2500,
      initCenterDeposit: 450,
      revCost: 100,
      maxDeposit: 30000,
      interestPct: 3,
      unlimitedTimers: true,
      minSpawnDistance: 8,
      maxTurns: 45,
      enableTerrain: true,
      territoryWinPercent: 50,
      maxActionsPerTurn: 10,
      secondPlayerBudgetBonusPct: 10,
    },
  },
  {
    id: "mega_map",
    label: "Grand Arena",
    subtitle: "20×18 · Extended economy",
    patch: {
      rows: 20,
      cols: 18,
      initPlanSeconds: 240,
      planRevSeconds: 90,
      initBudget: 4000,
      initCenterDeposit: 600,
      revCost: 120,
      maxDeposit: 60000,
      interestPct: 3,
      unlimitedTimers: true,
      minSpawnDistance: 12,
      maxTurns: 70,
      enableTerrain: true,
      territoryWinPercent: 55,
      maxActionsPerTurn: 14,
      secondPlayerBudgetBonusPct: 10,
    },
  },
];

interface FormNumericConfig {
  rows: string;
  cols: string;
  initPlanSeconds: string;
  planRevSeconds: string;
  initBudget: string;
  initCenterDeposit: string;
  revCost: string;
  maxDeposit: string;
  interestPct: string;
  maxStatementsPerTurn: string;
  minSpawnDistance: string;
  maxTurns: string;
  territoryWinPercent: string;
  maxActionsPerTurn: string;
  secondPlayerBudgetBonusPct: string;
}

function toInitialNumericConfig(): FormNumericConfig {
  return {
    rows: String(DEFAULT_GAME_CONFIG.rows),
    cols: String(DEFAULT_GAME_CONFIG.cols),
    initPlanSeconds: String(DEFAULT_GAME_CONFIG.initPlanSeconds),
    planRevSeconds: String(DEFAULT_GAME_CONFIG.planRevSeconds),
    initBudget: String(DEFAULT_GAME_CONFIG.initBudget),
    initCenterDeposit: String(DEFAULT_GAME_CONFIG.initCenterDeposit),
    revCost: String(DEFAULT_GAME_CONFIG.revCost),
    maxDeposit: String(DEFAULT_GAME_CONFIG.maxDeposit),
    interestPct: String(DEFAULT_GAME_CONFIG.interestPct),
    maxStatementsPerTurn: String(DEFAULT_GAME_CONFIG.maxStatementsPerTurn),
    minSpawnDistance: String(DEFAULT_GAME_CONFIG.minSpawnDistance ?? 9),
    maxTurns: String(DEFAULT_GAME_CONFIG.maxTurns ?? GAME_CONFIG_LIMITS.defaultMaxTurns),
    territoryWinPercent: String(DEFAULT_GAME_CONFIG.territoryWinPercent ?? 0),
    maxActionsPerTurn: String(
      DEFAULT_GAME_CONFIG.maxActionsPerTurn ??
        GAME_CONFIG_LIMITS.defaultMaxActionsPerTurn
    ),
    secondPlayerBudgetBonusPct: String(
      DEFAULT_GAME_CONFIG.secondPlayerBudgetBonusPct ??
        GAME_CONFIG_LIMITS.defaultSecondPlayerBonusPct
    ),
  };
}

function parseIntField(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const num = Number(trimmed);
  return Number.isInteger(num) ? num : null;
}

function validateAndBuildConfig(
  numeric: FormNumericConfig,
  unlimitedTimers: boolean
): { config?: GameConfig; error?: string } {
  const rows = parseIntField(numeric.rows);
  const cols = parseIntField(numeric.cols);
  const initPlanSeconds = parseIntField(numeric.initPlanSeconds);
  const planRevSeconds = parseIntField(numeric.planRevSeconds);
  const initBudget = parseIntField(numeric.initBudget);
  const initCenterDeposit = parseIntField(numeric.initCenterDeposit);
  const revCost = parseIntField(numeric.revCost);
  const maxDeposit = parseIntField(numeric.maxDeposit);
  const interestPct = parseIntField(numeric.interestPct);
  const maxStatementsPerTurn = parseIntField(numeric.maxStatementsPerTurn);
  const minSpawnDistance = parseIntField(numeric.minSpawnDistance);
  const maxTurns = parseIntField(numeric.maxTurns);
  const territoryWinPercent = parseIntField(numeric.territoryWinPercent);
  const maxActionsPerTurn = parseIntField(numeric.maxActionsPerTurn);
  const secondPlayerBudgetBonusPct = parseIntField(
    numeric.secondPlayerBudgetBonusPct
  );

  if (
    rows === null ||
    rows < GAME_CONFIG_LIMITS.minGridSize ||
    rows > GAME_CONFIG_LIMITS.maxGridSize
  ) {
    return {
      error: `Rows must be an integer between ${GAME_CONFIG_LIMITS.minGridSize} and ${GAME_CONFIG_LIMITS.maxGridSize}.`,
    };
  }
  if (
    cols === null ||
    cols < GAME_CONFIG_LIMITS.minGridSize ||
    cols > GAME_CONFIG_LIMITS.maxGridSize
  ) {
    return {
      error: `Columns must be an integer between ${GAME_CONFIG_LIMITS.minGridSize} and ${GAME_CONFIG_LIMITS.maxGridSize}.`,
    };
  }
  const minTimerSeconds = unlimitedTimers ? GAME_CONFIG_LIMITS.minInitPlanSeconds : 1;
  const minRevTimerSeconds = unlimitedTimers ? GAME_CONFIG_LIMITS.minPlanRevSeconds : 1;
  if (
    initPlanSeconds === null ||
    initPlanSeconds < minTimerSeconds ||
    initPlanSeconds > GAME_CONFIG_LIMITS.maxInitPlanSeconds
  ) {
    return {
      error: `Initial plan seconds must be between ${minTimerSeconds} and ${GAME_CONFIG_LIMITS.maxInitPlanSeconds}.`,
    };
  }
  if (
    planRevSeconds === null ||
    planRevSeconds < minRevTimerSeconds ||
    planRevSeconds > GAME_CONFIG_LIMITS.maxPlanRevSeconds
  ) {
    return {
      error: `Plan revision seconds must be between ${minRevTimerSeconds} and ${GAME_CONFIG_LIMITS.maxPlanRevSeconds}.`,
    };
  }
  if (
    initBudget === null ||
    initBudget < GAME_CONFIG_LIMITS.minInitBudget ||
    initBudget > GAME_CONFIG_LIMITS.maxInitBudget
  ) {
    return {
      error: `Initial budget must be between ${GAME_CONFIG_LIMITS.minInitBudget} and ${GAME_CONFIG_LIMITS.maxInitBudget}.`,
    };
  }
  if (
    initCenterDeposit === null ||
    initCenterDeposit < GAME_CONFIG_LIMITS.minInitCenterDeposit ||
    initCenterDeposit > GAME_CONFIG_LIMITS.maxInitCenterDeposit
  ) {
    return {
      error: `Initial center deposit must be between ${GAME_CONFIG_LIMITS.minInitCenterDeposit} and ${GAME_CONFIG_LIMITS.maxInitCenterDeposit}.`,
    };
  }
  if (
    revCost === null ||
    revCost < GAME_CONFIG_LIMITS.minRevCost ||
    revCost > GAME_CONFIG_LIMITS.maxRevCost
  ) {
    return {
      error: `Revision cost must be between ${GAME_CONFIG_LIMITS.minRevCost} and ${GAME_CONFIG_LIMITS.maxRevCost}.`,
    };
  }
  if (
    maxDeposit === null ||
    maxDeposit < initCenterDeposit ||
    maxDeposit > GAME_CONFIG_LIMITS.maxDepositLimit
  ) {
    return {
      error: `Max deposit must be between initial center deposit and ${GAME_CONFIG_LIMITS.maxDepositLimit}.`,
    };
  }
  if (
    interestPct === null ||
    interestPct < GAME_CONFIG_LIMITS.minInterestPct ||
    interestPct > GAME_CONFIG_LIMITS.maxInterestPct
  ) {
    return {
      error: `Interest percentage must be between ${GAME_CONFIG_LIMITS.minInterestPct} and ${GAME_CONFIG_LIMITS.maxInterestPct}.`,
    };
  }
  if (
    maxStatementsPerTurn === null ||
    maxStatementsPerTurn < GAME_CONFIG_LIMITS.minStatementsPerTurn ||
    maxStatementsPerTurn > GAME_CONFIG_LIMITS.maxStatementsPerTurn
  ) {
    return {
      error: `Max statements per turn must be between ${GAME_CONFIG_LIMITS.minStatementsPerTurn} and ${GAME_CONFIG_LIMITS.maxStatementsPerTurn}.`,
    };
  }
  const maxCornerDist = maxCornerHexDistance(rows, cols);
  if (
    minSpawnDistance === null ||
    minSpawnDistance < GAME_CONFIG_LIMITS.minSpawnDistance ||
    minSpawnDistance > maxCornerDist
  ) {
    return {
      error: `Min spawn distance must be between ${GAME_CONFIG_LIMITS.minSpawnDistance} and ${maxCornerDist} for a ${rows}×${cols} grid.`,
    };
  }
  if (
    maxTurns === null ||
    maxTurns < GAME_CONFIG_LIMITS.minMaxTurns ||
    maxTurns > GAME_CONFIG_LIMITS.maxMaxTurns
  ) {
    return {
      error: `Max turns must be between ${GAME_CONFIG_LIMITS.minMaxTurns} and ${GAME_CONFIG_LIMITS.maxMaxTurns} (0 = unlimited).`,
    };
  }
  if (
    territoryWinPercent === null ||
    (territoryWinPercent !== 0 &&
      (territoryWinPercent < GAME_CONFIG_LIMITS.minTerritoryWinPercent ||
        territoryWinPercent > GAME_CONFIG_LIMITS.maxTerritoryWinPercent))
  ) {
    return {
      error: `Territory win threshold must be 0 (off) or between ${GAME_CONFIG_LIMITS.minTerritoryWinPercent}% and ${GAME_CONFIG_LIMITS.maxTerritoryWinPercent}%.`,
    };
  }
  if (
    maxActionsPerTurn === null ||
    maxActionsPerTurn < GAME_CONFIG_LIMITS.minActionsPerTurn ||
    maxActionsPerTurn > GAME_CONFIG_LIMITS.maxActionsPerTurn
  ) {
    return {
      error: `Max actions per turn must be between ${GAME_CONFIG_LIMITS.minActionsPerTurn} and ${GAME_CONFIG_LIMITS.maxActionsPerTurn} (0 = unlimited).`,
    };
  }
  if (
    secondPlayerBudgetBonusPct === null ||
    secondPlayerBudgetBonusPct < GAME_CONFIG_LIMITS.minSecondPlayerBonusPct ||
    secondPlayerBudgetBonusPct > GAME_CONFIG_LIMITS.maxSecondPlayerBonusPct
  ) {
    return {
      error: `Second-player budget bonus must be between ${GAME_CONFIG_LIMITS.minSecondPlayerBonusPct}% and ${GAME_CONFIG_LIMITS.maxSecondPlayerBonusPct}%.`,
    };
  }

  return {
    config: {
      rows,
      cols,
      initPlanSeconds,
      planRevSeconds,
      initBudget,
      initCenterDeposit,
      revCost,
      maxDeposit,
      interestPct,
      unlimitedTimers,
      maxStatementsPerTurn,
      minSpawnDistance,
      maxTurns,
      territoryWinPercent,
      maxActionsPerTurn,
      secondPlayerBudgetBonusPct,
    },
  };
}

export interface CreateRoomFormProps {
  playerName?: string;
  runWithWakeup?: <T>(
    action: (signal?: AbortSignal) => Promise<T>
  ) => Promise<T>;
  capacityFull?: boolean;
  activeCount?: number;
  maxRooms?: number;
  onCapacityReached?: () => void;
}

function formatEnumTitle(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1).toLowerCase() : value;
}

function CollapsibleSection({
  open,
  openMarginClass = "mt-3.5",
  children,
}: {
  open: boolean;
  openMarginClass?: string;
  children: ReactNode;
}) {
  return (
    <div
      aria-hidden={!open}
      inert={!open ? true : undefined}
      className={cn(
        "grid transition-[grid-template-rows,opacity,margin] duration-200 ease-out motion-reduce:transition-none",
        open
          ? `${openMarginClass} grid-rows-[1fr] opacity-100`
          : "mt-0 grid-rows-[0fr] opacity-0"
      )}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}

export function CreateRoomForm({
  playerName: lockedPlayerName,
  runWithWakeup,
  capacityFull = false,
  activeCount,
  maxRooms = 5,
  onCapacityReached,
}: CreateRoomFormProps = {}) {
  const router = useRouter();
  const [localPlayerName, setLocalPlayerName] = useState("Commander 1");
  const [mode, setMode] = useState<GameMode>("ONE_PLAYER_BOT");
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>("NORMAL");
  const [botPersonality, setBotPersonality] = useState<BotPersonality>("BALANCED");
  const [allowSpectators, setAllowSpectators] = useState(false);
  const [enableTerrain, setEnableTerrain] = useState(
    Boolean(DEFAULT_GAME_CONFIG.enableTerrain)
  );
  const [fogOfWar, setFogOfWar] = useState(false);
  const [unlimitedTimers, setUnlimitedTimers] = useState(
    DEFAULT_GAME_CONFIG.unlimitedTimers
  );
  const [archetype, setArchetype] = useState<MatchArchetypeId>("standard");
  const [showCustomize, setShowCustomize] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [numericConfig, setNumericConfig] = useState<FormNumericConfig>(
    toInitialNumericConfig
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const parsedRows = parseIntField(numericConfig.rows);
  const parsedCols = parseIntField(numericConfig.cols);
  const maxSpawnDistance =
    parsedRows !== null &&
    parsedCols !== null &&
    parsedRows >= GAME_CONFIG_LIMITS.minGridSize &&
    parsedRows <= GAME_CONFIG_LIMITS.maxGridSize &&
    parsedCols >= GAME_CONFIG_LIMITS.minGridSize &&
    parsedCols <= GAME_CONFIG_LIMITS.maxGridSize
      ? maxCornerHexDistance(parsedRows, parsedCols)
      : undefined;

  function updateField(field: keyof FormNumericConfig, value: string) {
    setArchetype("custom");
    setNumericConfig((prev) => ({ ...prev, [field]: value }));
  }

  function applyArchetype(presetId: Exclude<MatchArchetypeId, "custom">) {
    const preset = MATCH_ARCHETYPES.find((item) => item.id === presetId);
    if (!preset) {
      return;
    }
    const merged: GameConfig = {
      ...DEFAULT_GAME_CONFIG,
      ...preset.patch,
    };
    setArchetype(presetId);
    setUnlimitedTimers(merged.unlimitedTimers);
    setEnableTerrain(Boolean(merged.enableTerrain));
    setFogOfWar(Boolean(merged.fogOfWar));
    setNumericConfig({
      rows: String(merged.rows),
      cols: String(merged.cols),
      initPlanSeconds: String(merged.initPlanSeconds),
      planRevSeconds: String(merged.planRevSeconds),
      initBudget: String(merged.initBudget),
      initCenterDeposit: String(merged.initCenterDeposit),
      revCost: String(merged.revCost),
      maxDeposit: String(merged.maxDeposit),
      interestPct: String(merged.interestPct),
      maxStatementsPerTurn: String(merged.maxStatementsPerTurn),
      minSpawnDistance: String(merged.minSpawnDistance ?? 9),
      maxTurns: String(merged.maxTurns ?? GAME_CONFIG_LIMITS.defaultMaxTurns),
      territoryWinPercent: String(merged.territoryWinPercent ?? 0),
      maxActionsPerTurn: String(
        merged.maxActionsPerTurn ?? GAME_CONFIG_LIMITS.defaultMaxActionsPerTurn
      ),
      secondPlayerBudgetBonusPct: String(
        merged.secondPlayerBudgetBonusPct ??
          GAME_CONFIG_LIMITS.defaultSecondPlayerBonusPct
      ),
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const validation = validateAndBuildConfig(numericConfig, unlimitedTimers);
    if (!validation.config) {
      setErrorMessage(validation.error ?? "Invalid match configuration.");
      return;
    }

    const effectiveName = lockedPlayerName ?? localPlayerName;
    const trimmedName = effectiveName.trim() || "Player 1";
    setSubmitting(true);
    try {
      const requestPayload = {
        mode,
        playerName: trimmedName,
        botDifficulty: mode === "ONE_PLAYER_BOT" ? botDifficulty : null,
        botPersonality: mode === "ONE_PLAYER_BOT" ? botPersonality : null,
        unlimitedTimers,
        ...(mode === "TWO_PLAYER_ONLINE" ? { allowSpectators } : {}),
        config: {
          ...validation.config,
          enableTerrain,
          fogOfWar: mode === "ONE_PLAYER_BOT" ? fogOfWar : true,
        },
      };
      const created = runWithWakeup
        ? await runWithWakeup((signal) => createRoom(requestPayload, signal))
        : await createRoom(requestPayload);

      saveSeatSession({
        roomId: created.roomId,
        seatToken: created.seatToken,
        seatIndex: created.seatIndex,
        mode: created.mode,
        playerName: trimmedName,
      });

      router.push(`/play/${created.roomId}`);
    } catch (error) {
      if (error instanceof HexScriptApiError) {
        if (error.code === "ROOM_CAPACITY_REACHED") {
          onCapacityReached?.();
        }
      }
      setErrorMessage(
        sanitizeUserErrorMessage(error, "Failed to create match room.")
      );
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col">
      {lockedPlayerName === undefined && (
        <div className="space-y-2">
          <Label htmlFor="create-player-name">Player Name</Label>
          <Input
            id="create-player-name"
            name="playerName"
            value={localPlayerName}
            onChange={(e) => setLocalPlayerName(e.target.value)}
            placeholder="Player 1"
            maxLength={MAX_PLAYER_NAME_LENGTH}
            autoComplete="nickname"
          />
        </div>
      )}

      <div className={cn("space-y-2", lockedPlayerName === undefined && "mt-3.5")}>
        <div className="flex items-center justify-between gap-2">
          <span id="match-archetype-label" className="text-sm font-medium leading-none">
            Match Archetype
          </span>
          {archetype === "custom" && (
            <span className="rounded-md border border-primary/40 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
              Custom
            </span>
          )}
        </div>
        <div
          role="group"
          aria-labelledby="match-archetype-label"
          className="grid grid-cols-1 gap-2 sm:grid-cols-2"
        >
          {MATCH_ARCHETYPES.map((preset) => {
            const selected = archetype === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={selected}
                onClick={() => applyArchetype(preset.id)}
                className={cn(
                  "flex flex-col items-start rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  selected
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-border bg-[var(--surface-canvas)] text-muted-foreground hover:text-foreground"
                )}
              >
                <span className="text-xs font-semibold">{preset.label}</span>
                <span className="mt-0.5 text-[11px] leading-tight text-muted-foreground">
                  {preset.subtitle}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-3.5 space-y-2">
        <span id="match-mode-label" className="block text-sm font-medium leading-none">
          Match Mode
        </span>
        <div
          role="group"
          aria-labelledby="match-mode-label"
          className="grid grid-cols-1 gap-2 sm:grid-cols-2"
        >
          <button
            type="button"
            aria-pressed={mode === "ONE_PLAYER_BOT"}
            onClick={() => setMode("ONE_PLAYER_BOT")}
            className={cn(
              "flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              mode === "ONE_PLAYER_BOT"
                ? "border-primary bg-primary/15 text-foreground"
                : "border-border bg-[var(--surface-canvas)] text-muted-foreground hover:text-foreground"
            )}
          >
            <Bot className="h-4 w-4 text-primary" />
            <span>1P vs Bot</span>
          </button>
          <button
            type="button"
            aria-pressed={mode === "TWO_PLAYER_ONLINE"}
            onClick={() => setMode("TWO_PLAYER_ONLINE")}
            className={cn(
              "flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              mode === "TWO_PLAYER_ONLINE"
                ? "border-primary bg-primary/15 text-foreground"
                : "border-border bg-[var(--surface-canvas)] text-muted-foreground hover:text-foreground"
            )}
          >
            <Users className="h-4 w-4 text-primary" />
            <span>2P Online</span>
          </button>
        </div>
      </div>

      <CollapsibleSection open={mode === "ONE_PLAYER_BOT"}>
        <div className="space-y-2">
          <span id="bot-difficulty-label" className="block text-sm font-medium leading-none">
            Bot Difficulty
          </span>
          <div
            id="bot-difficulty"
            role="group"
            aria-labelledby="bot-difficulty-label"
            className="grid grid-cols-1 gap-2 sm:grid-cols-2"
          >
            {BOT_DIFFICULTIES.map((option) => {
              const selected = botDifficulty === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setBotDifficulty(option.value)}
                  className={cn(
                    "flex flex-col items-start rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    selected
                      ? "border-primary bg-primary/15 text-foreground"
                      : "border-border bg-[var(--surface-canvas)] text-muted-foreground hover:text-foreground"
                  )}
                >
                  <span className="text-xs font-semibold">{option.label}</span>
                  <span className="mt-0.5 text-[11px] leading-tight text-muted-foreground">
                    {option.hint}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </CollapsibleSection>

      <div className="mt-3.5 rounded-lg border border-border bg-[var(--surface-canvas)]">
        <button
          type="button"
          aria-expanded={showCustomize}
          onClick={() => setShowCustomize((prev) => !prev)}
          className="flex w-full items-center justify-between rounded-lg px-3.5 py-2 text-sm font-medium text-foreground transition-colors hover:bg-secondary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-primary" />
            Customize Match
          </span>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {enableTerrain ? "Terrain On" : "Standard"}
            {mode === "ONE_PLAYER_BOT" ? ` · ${formatEnumTitle(botPersonality)}` : ""}
            {showCustomize ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </span>
        </button>

        <CollapsibleSection open={showCustomize} openMarginClass="mt-0">
          <div className="space-y-3 border-t border-border/70 p-3.5">
            {mode === "ONE_PLAYER_BOT" && (
              <div className="space-y-1.5">
                <span id="bot-personality-label" className="block text-sm font-medium leading-none">
                  Bot Personality
                </span>
                <div
                  id="bot-personality"
                  role="group"
                  aria-labelledby="bot-personality-label"
                  className="flex flex-wrap gap-1.5"
                >
                  {BOT_PERSONALITIES.map((option) => {
                    const selected = botPersonality === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setBotPersonality(option.value)}
                        className={cn(
                          "rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          selected
                            ? "border-primary bg-primary/15 text-foreground"
                            : "border-border bg-[var(--surface-canvas)] text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex items-start justify-between gap-4 rounded-lg border border-border/70 bg-[var(--surface-panel)] p-3.5">
              <div className="min-w-0 space-y-1">
                <Label
                  htmlFor="enable-terrain-switch"
                  className="flex items-center gap-1.5 leading-snug"
                >
                  <Mountain className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                  Map Terrain
                </Label>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Adds symmetric Gold Veins, impassable Obstacles, Fortresses, Watchtowers, and Ruins.
                </p>
              </div>
              <Switch
                id="enable-terrain-switch"
                aria-label="Map Terrain"
                className="mt-0.5 shrink-0"
                checked={enableTerrain}
                onCheckedChange={(checked) => {
                  setArchetype("custom");
                  setEnableTerrain(checked);
                }}
              />
            </div>
          </div>
        </CollapsibleSection>
      </div>

      <CollapsibleSection open={mode === "ONE_PLAYER_BOT"}>
        <div className="flex items-start justify-between gap-4 rounded-lg border border-border bg-[var(--surface-canvas)] p-3.5">
          <div className="min-w-0 space-y-1">
            <Label
              htmlFor="fog-of-war-switch"
              className="flex items-center gap-1.5 leading-snug"
            >
              <EyeOff className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
              Fog of War (Practice)
            </Label>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Mask unseen opponent tiles &amp; stats to practice 2P scouting solo.
            </p>
          </div>
          <Switch
            id="fog-of-war-switch"
            aria-label="Fog of War (Practice)"
            className="mt-0.5 shrink-0"
            checked={fogOfWar}
            onCheckedChange={(checked) => {
              setArchetype("custom");
              setFogOfWar(checked);
            }}
          />
        </div>
      </CollapsibleSection>

      <CollapsibleSection open={mode === "TWO_PLAYER_ONLINE"}>
        <div className="flex items-start justify-between gap-4 rounded-lg border border-border bg-[var(--surface-canvas)] p-3.5">
          <div className="min-w-0 space-y-1">
            <Label
              htmlFor="allow-spectators-switch"
              className="flex items-center gap-1.5 leading-snug"
            >
              <Eye className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
              Allow Spectators
            </Label>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Off by default to keep Fog-of-War airtight. Spectators see the full un-fogged map.
            </p>
          </div>
          <Switch
            id="allow-spectators-switch"
            aria-label="Allow Spectators"
            className="mt-0.5 shrink-0"
            checked={allowSpectators}
            onCheckedChange={setAllowSpectators}
          />
        </div>
      </CollapsibleSection>

      <div className="mt-3.5 rounded-lg border border-border bg-[var(--surface-canvas)] p-3.5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <Label
              htmlFor="unlimited-timers-switch"
              className="flex items-center gap-1.5 leading-snug"
            >
              <Clock className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
              Unlimited Timers
            </Label>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Turn off to enable planning &amp; turn countdowns.
            </p>
          </div>
          <Switch
            id="unlimited-timers-switch"
            aria-label="Unlimited Timers"
            className="mt-0.5 shrink-0"
            checked={unlimitedTimers}
            onCheckedChange={(checked) => {
              setArchetype("custom");
              setUnlimitedTimers(checked);
            }}
          />
        </div>

        <CollapsibleSection open={!unlimitedTimers} openMarginClass="mt-3">
          <div className="grid grid-cols-2 gap-3 border-t border-border/70 pt-3">
            <div className="flex flex-col justify-between gap-1.5">
              <Label htmlFor="config-init-plan-seconds">
                Initial Plan <span className="font-normal text-muted-foreground">(sec)</span>
              </Label>
              <Input
                id="config-init-plan-seconds"
                type="number"
                min={1}
                value={numericConfig.initPlanSeconds}
                onChange={(e) => updateField("initPlanSeconds", e.target.value)}
              />
            </div>
            <div className="flex flex-col justify-between gap-1.5">
              <Label htmlFor="config-plan-rev-seconds">
                Plan Revision <span className="font-normal text-muted-foreground">(sec)</span>
              </Label>
              <Input
                id="config-plan-rev-seconds"
                type="number"
                min={1}
                value={numericConfig.planRevSeconds}
                onChange={(e) => updateField("planRevSeconds", e.target.value)}
              />
            </div>
          </div>
        </CollapsibleSection>
      </div>

      <div className="mt-3.5 rounded-lg border border-border bg-[var(--surface-canvas)]">
        <button
          type="button"
          aria-expanded={showAdvanced}
          onClick={() => setShowAdvanced((prev) => !prev)}
          className="flex w-full items-center justify-between rounded-lg px-3.5 py-2 text-sm font-medium text-foreground transition-colors hover:bg-secondary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex items-center gap-2">
            <Wrench className="h-4 w-4 text-primary" />
            Match Rules
          </span>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {numericConfig.rows}×{numericConfig.cols} grid
            {showAdvanced ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </span>
        </button>

        <CollapsibleSection open={showAdvanced} openMarginClass="mt-0">
          <div className="space-y-4 border-t border-border/70 p-3.5">
            <div className="space-y-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Grid &amp; Spawns
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="flex flex-col justify-between gap-1.5">
                  <Label htmlFor="config-rows">
                    Rows <span className="font-normal text-muted-foreground">(4-30)</span>
                  </Label>
                  <Input
                    id="config-rows"
                    type="number"
                    min={GAME_CONFIG_LIMITS.minGridSize}
                    max={GAME_CONFIG_LIMITS.maxGridSize}
                    value={numericConfig.rows}
                    onChange={(e) => updateField("rows", e.target.value)}
                  />
                </div>
                <div className="flex flex-col justify-between gap-1.5">
                  <Label htmlFor="config-cols">
                    Columns <span className="font-normal text-muted-foreground">(4-30)</span>
                  </Label>
                  <Input
                    id="config-cols"
                    type="number"
                    min={GAME_CONFIG_LIMITS.minGridSize}
                    max={GAME_CONFIG_LIMITS.maxGridSize}
                    value={numericConfig.cols}
                    onChange={(e) => updateField("cols", e.target.value)}
                  />
                </div>
                <div className="flex flex-col justify-between gap-1.5">
                  <Label htmlFor="config-min-spawn-distance">
                    {maxSpawnDistance !== undefined ? (
                      <>
                        Min Spawn Distance{" "}
                        <span className="font-normal text-muted-foreground">
                          (1-{maxSpawnDistance})
                        </span>
                      </>
                    ) : (
                      "Min Spawn Distance"
                    )}
                  </Label>
                  <Input
                    id="config-min-spawn-distance"
                    type="number"
                    min={GAME_CONFIG_LIMITS.minSpawnDistance}
                    max={maxSpawnDistance}
                    value={numericConfig.minSpawnDistance}
                    onChange={(e) =>
                      updateField("minSpawnDistance", e.target.value)
                    }
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2.5 border-t border-border/60 pt-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Economy
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col justify-between gap-1.5">
                  <Label htmlFor="config-init-budget">Initial Budget</Label>
                  <Input
                    id="config-init-budget"
                    type="number"
                    min={GAME_CONFIG_LIMITS.minInitBudget}
                    value={numericConfig.initBudget}
                    onChange={(e) => updateField("initBudget", e.target.value)}
                  />
                </div>
                <div className="flex flex-col justify-between gap-1.5">
                  <Label htmlFor="config-init-center-deposit">
                    Initial Center Deposit
                  </Label>
                  <Input
                    id="config-init-center-deposit"
                    type="number"
                    min={GAME_CONFIG_LIMITS.minInitCenterDeposit}
                    value={numericConfig.initCenterDeposit}
                    onChange={(e) =>
                      updateField("initCenterDeposit", e.target.value)
                    }
                  />
                </div>
                <div className="flex flex-col justify-between gap-1.5">
                  <Label htmlFor="config-rev-cost">Revision Cost</Label>
                  <Input
                    id="config-rev-cost"
                    type="number"
                    min={GAME_CONFIG_LIMITS.minRevCost}
                    value={numericConfig.revCost}
                    onChange={(e) => updateField("revCost", e.target.value)}
                  />
                </div>
                <div className="flex flex-col justify-between gap-1.5">
                  <Label htmlFor="config-max-deposit">Max Deposit</Label>
                  <Input
                    id="config-max-deposit"
                    type="number"
                    min={GAME_CONFIG_LIMITS.minInitCenterDeposit}
                    value={numericConfig.maxDeposit}
                    onChange={(e) => updateField("maxDeposit", e.target.value)}
                  />
                </div>
                <div className="flex flex-col justify-between gap-1.5">
                  <Label htmlFor="config-interest-pct">
                    Interest <span className="font-normal text-muted-foreground">(%)</span>
                  </Label>
                  <Input
                    id="config-interest-pct"
                    type="number"
                    min={GAME_CONFIG_LIMITS.minInterestPct}
                    value={numericConfig.interestPct}
                    onChange={(e) => updateField("interestPct", e.target.value)}
                  />
                </div>
                <div className="flex flex-col justify-between gap-1.5">
                  <Label htmlFor="config-p2-bonus">
                    2nd-Player Budget Bonus{" "}
                    <span className="font-normal text-muted-foreground">(%)</span>
                  </Label>
                  <Input
                    id="config-p2-bonus"
                    type="number"
                    min={GAME_CONFIG_LIMITS.minSecondPlayerBonusPct}
                    max={GAME_CONFIG_LIMITS.maxSecondPlayerBonusPct}
                    value={numericConfig.secondPlayerBudgetBonusPct}
                    onChange={(e) =>
                      updateField("secondPlayerBudgetBonusPct", e.target.value)
                    }
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2.5 border-t border-border/60 pt-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Limits &amp; Victory
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col justify-between gap-1.5">
                  <Label htmlFor="config-max-statements">
                    Max Statements / Turn
                  </Label>
                  <Input
                    id="config-max-statements"
                    type="number"
                    min={GAME_CONFIG_LIMITS.minStatementsPerTurn}
                    max={GAME_CONFIG_LIMITS.maxStatementsPerTurn}
                    value={numericConfig.maxStatementsPerTurn}
                    onChange={(e) =>
                      updateField("maxStatementsPerTurn", e.target.value)
                    }
                  />
                </div>
                <div className="flex flex-col justify-between gap-1.5">
                  <Label htmlFor="config-max-turns">
                    Max Turns{" "}
                    <span className="font-normal text-muted-foreground">(0 = Unlimited)</span>
                  </Label>
                  <Input
                    id="config-max-turns"
                    type="number"
                    min={GAME_CONFIG_LIMITS.minMaxTurns}
                    value={numericConfig.maxTurns}
                    onChange={(e) => updateField("maxTurns", e.target.value)}
                  />
                </div>
                <div className="flex flex-col justify-between gap-1.5">
                  <Label htmlFor="config-territory-win">
                    Territory Win %{" "}
                    <span className="font-normal text-muted-foreground">
                      (0 = Off, {GAME_CONFIG_LIMITS.minTerritoryWinPercent}–{GAME_CONFIG_LIMITS.maxTerritoryWinPercent})
                    </span>
                  </Label>
                  <Input
                    id="config-territory-win"
                    type="number"
                    min={0}
                    max={GAME_CONFIG_LIMITS.maxTerritoryWinPercent}
                    value={numericConfig.territoryWinPercent}
                    onChange={(e) => updateField("territoryWinPercent", e.target.value)}
                  />
                </div>
                <div className="flex flex-col justify-between gap-1.5">
                  <Label htmlFor="config-max-actions">
                    Max Actions / Turn{" "}
                    <span className="font-normal text-muted-foreground">(0 = Unlimited)</span>
                  </Label>
                  <Input
                    id="config-max-actions"
                    type="number"
                    min={GAME_CONFIG_LIMITS.minActionsPerTurn}
                    max={GAME_CONFIG_LIMITS.maxActionsPerTurn}
                    value={numericConfig.maxActionsPerTurn}
                    onChange={(e) => updateField("maxActionsPerTurn", e.target.value)}
                  />
                </div>
              </div>
            </div>
          </div>
        </CollapsibleSection>
      </div>

      {capacityFull && (
        <div
          role="status"
          data-testid="capacity-full-notice"
          className="mt-3.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
        >
          Server room capacity reached ({activeCount ?? maxRooms}/{maxRooms}).
          Join an open match from the Room Browser or wait for cleanup.
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="mt-3.5 rounded-md border border-destructive/50 bg-destructive/15 px-3 py-2 text-sm text-destructive-foreground"
        >
          {errorMessage}
        </div>
      )}

      <Button
        type="submit"
        className="mt-4 w-full"
        size="lg"
        disabled={submitting || capacityFull}
      >
        {submitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Creating Room...
          </>
        ) : (
          <>
            <Swords className="h-4 w-4" />
            Launch Match
          </>
        )}
      </Button>
    </form>
  );
}
