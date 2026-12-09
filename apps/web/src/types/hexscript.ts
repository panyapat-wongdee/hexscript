export type GameMode = "ONE_PLAYER_BOT" | "TWO_PLAYER_ONLINE";

export type BotDifficulty = "EASY" | "NORMAL" | "HARD" | "EXPERT";

export type BotPersonality = "BALANCED" | "RUSHER" | "ECONOMIST" | "FORTRESS" | "HUNTER";

export type TurnPhase =
  | "LOBBY"
  | "INIT_PLANNING"
  | "REVISION"
  | "EXECUTING"
  | "GAME_OVER";

export type PlaybackSpeed = "X1" | "X2" | "X4" | "INSTANT";

export type EmoteType =
  | "GLHF"
  | "NICE_MOVE"
  | "GOOD_SHOT"
  | "THINKING"
  | "GG"
  | "CLOSE_CALL";

export interface EmoteEvent {
  seatIndex: number;
  senderName: string;
  emote: EmoteType;
  sentEpochMs: number;
}

export interface PlayerMatchStatsView {
  seatIndex: number;
  shotsFired: number;
  totalDamageDealt: number;
  totalInvested: number;
  totalCollected: number;
  peakOwnedRegions: number;
  peakBudget: number;
}

export interface MatchStatsSummary {
  players: PlayerMatchStatsView[];
}

export interface SpectateRoomRequest {
  viewerName?: string;
}

export interface SpectateRoomResponse {
  roomId: string;
  spectatorToken: string;
  seatIndex: number;
  mode: GameMode;
  phase: TurnPhase;
}

export interface GameConfig {
  rows: number;
  cols: number;
  initPlanSeconds: number;
  planRevSeconds: number;
  initBudget: number;
  initCenterDeposit: number;
  revCost: number;
  maxDeposit: number;
  interestPct: number;
  unlimitedTimers: boolean;
  maxStatementsPerTurn: number;
  minSpawnDistance?: number;
  maxTurns?: number;
  enableTerrain?: boolean;
  fogOfWar?: boolean;
  territoryWinPercent?: number;
  maxActionsPerTurn?: number;
  secondPlayerBudgetBonusPct?: number;
}

export const DEFAULT_GAME_CONFIG: GameConfig = {
  rows: 14,
  cols: 14,
  initPlanSeconds: 180,
  planRevSeconds: 60,
  initBudget: 2_000,
  initCenterDeposit: 400,
  revCost: 80,
  maxDeposit: 25_000,
  interestPct: 3,
  unlimitedTimers: true,
  maxStatementsPerTurn: 10_000,
  minSpawnDistance: 9,
  maxTurns: 45,
  enableTerrain: true,
  fogOfWar: false,
  territoryWinPercent: 55,
  maxActionsPerTurn: 10,
  secondPlayerBudgetBonusPct: 10,
};

export const GAME_CONFIG_LIMITS = {
  minGridSize: 4,
  maxGridSize: 30,
  minInitPlanSeconds: 0,
  maxInitPlanSeconds: 3_600,
  minPlanRevSeconds: 0,
  maxPlanRevSeconds: 3_600,
  minInitBudget: 0,
  maxInitBudget: 1_000_000,
  minInitCenterDeposit: 1,
  maxInitCenterDeposit: 100_000,
  minRevCost: 0,
  maxRevCost: 100_000,
  maxDepositLimit: 10_000_000,
  minInterestPct: 0,
  maxInterestPct: 100,
  minStatementsPerTurn: 100,
  maxStatementsPerTurn: 50_000,
  defaultMaxStatementsPerTurn: 10_000,
  minSpawnDistance: 1,
  minMaxTurns: 0,
  maxMaxTurns: 500,
  defaultMaxTurns: 45,
  minTerritoryWinPercent: 40,
  maxTerritoryWinPercent: 90,
  minActionsPerTurn: 0,
  maxActionsPerTurn: 100,
  defaultMaxActionsPerTurn: 10,
  minSecondPlayerBonusPct: 0,
  maxSecondPlayerBonusPct: 50,
  defaultSecondPlayerBonusPct: 10,
} as const;

export interface SyntaxDiagnostic {
  line: number;
  column: number;
  endColumn?: number;
  severity?: "error" | "warning";
  message: string;
}

export interface SyntaxCheckRequest {
  script: string;
}

export interface SyntaxCheckResponse {
  valid: boolean;
  diagnostics: SyntaxDiagnostic[];
}

export interface HealthResponse {
  status: string;
  service?: string;
  activeRooms?: number;
}

export interface RoomSummaryItem {
  roomId: string;
  mode: GameMode;
  phase: TurnPhase;
  hostName: string | null;
  guestName: string | null;
  botDifficulty: BotDifficulty | null;
  joinedPlayers: number;
  maxPlayers: number;
  rows: number;
  cols: number;
  realTurn: number;
  lastActivityEpochMs: number;
  finishedEpochMs: number | null;
  allowSpectators?: boolean;
  spectatorCount?: number;
  evictionDeadlineEpochMs?: number | null;
  evictionReason?: string | null;
}

export interface RoomBrowserResponse {
  activeCount: number;
  maxRooms: number;
  rooms: RoomSummaryItem[];
  serverNowEpochMs?: number;
}

export interface ApiErrorResponse {
  status: number;
  error: string;
  message: string;
  diagnostics: SyntaxDiagnostic[];
}

export interface CreateRoomRequest {
  mode?: GameMode;
  playerName?: string;
  botDifficulty?: BotDifficulty | null;
  botPersonality?: BotPersonality | null;
  config?: GameConfig;
  unlimitedTimers?: boolean | null;
  allowSpectators?: boolean | null;
}

export interface CreateRoomResponse {
  roomId: string;
  seatToken: string;
  seatIndex: number;
  mode: GameMode;
  phase: TurnPhase;
}

export interface JoinRoomRequest {
  playerName?: string;
}

export interface JoinRoomResponse {
  roomId: string;
  seatToken: string;
  seatIndex: number;
  mode: GameMode;
  phase: TurnPhase;
}

export interface PlayerSummaryView {
  seatIndex: number;
  displayName: string | null;
  bot: boolean;
  botDifficulty: BotDifficulty | null;
  joined: boolean;
  submittedInitialPlan: boolean;
  autoPlay: boolean;
  defeated: boolean;
  budget: number | null;
  ownedRegionCount: number | null;
  cityCenterRow: number | null;
  cityCenterCol: number | null;
  crewRow: number | null;
  crewCol: number | null;
  connected?: boolean;
  disconnectDeadlineEpochMs?: number | null;
}

export type TileVisibility =
  | "OWNED"
  | "ENEMY"
  | "NEUTRAL"
  | "SCOUTED"
  | "FOG";

export type TileType = "CITY_CENTER" | "TERRITORY" | "NEUTRAL" | "HIDDEN";

export type TileTerrain = "NORMAL" | "GOLD_VEIN" | "OBSTACLE" | "FORTRESS" | "WATCHTOWER" | "RUIN";

export interface TileView {
  row: number;
  col: number;
  visibility: TileVisibility;
  ownerSeat: number | null;
  type: TileType;
  deposit: number | null;
  terrain?: TileTerrain;
}

export interface TurnEventView {
  turn: number;
  seatIndex: number;
  type: string;
  message: string;
  row: number | null;
  col: number | null;
  redacted: boolean;
  seq?: number;
  tileDepositAfter?: number | null;
  tileOwnerAfter?: number | null;
  tileTypeAfter?: string | null;
  crewRowAfter?: number | null;
  crewColAfter?: number | null;
  centerRowAfter?: number | null;
  centerColAfter?: number | null;
  ruinClaimed?: boolean | null;
}

export interface RoomViewResponse {
  roomId: string;
  mode: GameMode;
  phase: TurnPhase;
  viewerSeat: number;
  realTurn: number;
  totalTurn: number;
  activeSeatIndex: number;
  winnerSeat: number | null;
  paused: boolean;
  speed: PlaybackSpeed;
  unlimitedTimers: boolean;
  phaseDeadlineEpochMs: number | null;
  rows: number;
  cols: number;
  config: GameConfig;
  myPlan: string;
  players: PlayerSummaryView[];
  tiles: TileView[];
  recentEvents: TurnEventView[];
  myVariables: Record<string, number>;
  currentExecutingLine: number | null;
  kind?: "SNAPSHOT";
  stateSeq?: number;
  postMatchStats?: MatchStatsSummary | null;
  revealedPlans?: Record<string, string> | null;
  allowSpectators?: boolean;
  spectatorCount?: number;
  forfeitedByDisconnect?: boolean;
  canContinueVsBot?: boolean;
  evictionDeadlineEpochMs?: number | null;
  evictionReason?: string | null;
  serverNowEpochMs?: number;
  rematchReady?: boolean[];
  winReason?: string | null;
  territoryControlStreak?: number[];
}

export interface RoomDeltaMessage {
  kind: "DELTA";
  roomId: string;
  stateSeq: number;
  baseSeq: number;
  phase: TurnPhase;
  realTurn: number;
  totalTurn: number;
  activeSeatIndex: number;
  winnerSeat: number | null;
  paused: boolean;
  speed: PlaybackSpeed;
  phaseDeadlineEpochMs: number | null;
  players: PlayerSummaryView[];
  changedTiles: TileView[];
  appendedEvents: TurnEventView[];
  myVariables: Record<string, number>;
  currentExecutingLine: number | null;
  postMatchStats?: MatchStatsSummary | null;
  revealedPlans?: Record<string, string> | null;
  forfeitedByDisconnect?: boolean;
  canContinueVsBot?: boolean;
  evictionDeadlineEpochMs?: number | null;
  evictionReason?: string | null;
  spectatorCount?: number;
  allowSpectators?: boolean;
  serverNowEpochMs?: number;
  rematchReady?: boolean[];
  winReason?: string | null;
  territoryControlStreak?: number[];
}

export type RoomStateWireMessage = RoomViewResponse | RoomDeltaMessage;

export interface BotFillRequest {
  botDifficulty?: BotDifficulty | null;
}

export interface PlanSubmitRequest {
  script: string;
}

export interface AutoPlayRequest {
  enabled: boolean;
}

export interface PlaybackRequest {
  paused?: boolean | null;
  speed?: PlaybackSpeed | null;
}

function isSyntaxDiagnostic(value: unknown): value is SyntaxDiagnostic {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.line === "number" &&
    typeof candidate.column === "number" &&
    typeof candidate.message === "string"
  );
}

/**
 * Type guard for {@link SyntaxCheckResponse} payloads returned by REST or `/user/queue/errors`.
 */
export function isSyntaxCheckResponse(
  payload: unknown
): payload is SyntaxCheckResponse {
  if (typeof payload !== "object" || payload === null) {
    return false;
  }
  const candidate = payload as Record<string, unknown>;
  return (
    typeof candidate.valid === "boolean" &&
    Array.isArray(candidate.diagnostics) &&
    candidate.diagnostics.every(isSyntaxDiagnostic)
  );
}

/**
 * Type guard for {@link ApiErrorResponse} payloads returned by REST or `/user/queue/errors`.
 */
export function isApiErrorResponse(
  payload: unknown
): payload is ApiErrorResponse {
  if (typeof payload !== "object" || payload === null) {
    return false;
  }
  const candidate = payload as Record<string, unknown>;
  return (
    typeof candidate.status === "number" &&
    typeof candidate.error === "string" &&
    typeof candidate.message === "string" &&
    Array.isArray(candidate.diagnostics) &&
    candidate.diagnostics.every(isSyntaxDiagnostic)
  );
}
