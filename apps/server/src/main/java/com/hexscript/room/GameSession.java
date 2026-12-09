package com.hexscript.room;

import com.hexscript.api.dto.EmoteEvent;
import com.hexscript.api.dto.MatchStatsSummary;
import com.hexscript.api.dto.PlayerMatchStatsView;
import com.hexscript.api.dto.RoomSummaryItem;
import com.hexscript.api.dto.RoomViewResponse;
import com.hexscript.api.dto.SpectateRoomResponse;
import com.hexscript.bot.BotDifficulty;
import com.hexscript.bot.BotPersonality;
import com.hexscript.bot.BotPlanLibrary;
import com.hexscript.engine.GameConfig;
import com.hexscript.engine.GameEngine;
import com.hexscript.engine.HexGrid;
import com.hexscript.engine.TurnEvent;
import com.hexscript.lang.LexicalError;
import com.hexscript.lang.PlanAction;
import com.hexscript.lang.PlanExecutor;
import com.hexscript.lang.PlanParser;
import com.hexscript.lang.PlanProgram;
import com.hexscript.lang.SyntaxDiagnostic;
import com.hexscript.lang.SyntaxError;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Random;
import java.util.concurrent.locks.ReentrantLock;

/**
 * Thread-safe, single-room match state machine coordinating lifecycle phases, deadlines, and AST execution.
 */
public final class GameSession {

    public static final int MAX_SPECTATORS_PER_ROOM = 3;
    public static final long EMOTE_COOLDOWN_MS = 1_500L;
    private static final int MAX_EVENT_HISTORY = 200;
    private static final int MAX_REPLAY_EVENTS = 2_000;

    private static final class MatchStatsAccumulator {
        int shotsFired;
        long totalDamageDealt;
        long totalInvested;
        long totalCollected;
        int peakOwnedRegions;
        int peakBudget;

        void reset(int initRegions, int initBudget) {
            shotsFired = 0;
            totalDamageDealt = 0L;
            totalInvested = 0L;
            totalCollected = 0L;
            peakOwnedRegions = initRegions;
            peakBudget = initBudget;
        }

        void record(GameEngine.ActionMetrics metrics) {
            shotsFired += metrics.shotsFiredDelta();
            totalDamageDealt += metrics.damageDealtDelta();
            totalInvested += metrics.investedDelta();
            totalCollected += metrics.collectedDelta();
        }

        void observePeaks(int ownedRegions, int budget) {
            if (ownedRegions > peakOwnedRegions) {
                peakOwnedRegions = ownedRegions;
            }
            if (budget > peakBudget) {
                peakBudget = budget;
            }
        }

        PlayerMatchStatsView toView(int seatIndex) {
            return new PlayerMatchStatsView(
                    seatIndex,
                    shotsFired,
                    totalDamageDealt,
                    totalInvested,
                    totalCollected,
                    peakOwnedRegions,
                    peakBudget
            );
        }
    }

    record SequencedEvent(long seq, TurnEvent event, boolean[] visibleToSeatsAtRecord) {
        SequencedEvent(long seq, TurnEvent event) {
            this(seq, event, null);
        }

        Boolean wasVisibleAtRecord(int seatIndex) {
            if (visibleToSeatsAtRecord == null || seatIndex < 0 || seatIndex >= visibleToSeatsAtRecord.length) {
                return null;
            }
            return visibleToSeatsAtRecord[seatIndex];
        }
    }

    public record PresenceOutcome(boolean stateChanged, List<String> revokedTokens) {
    }

    private static final class SpectatorEntry {
        final String displayName;
        final long joinedAtEpochMs;
        boolean connected;
        boolean wsConnected;
        Long disconnectDeadlineEpochMs;

        SpectatorEntry(String displayName, long joinedAtEpochMs) {
            this.displayName = displayName;
            this.joinedAtEpochMs = joinedAtEpochMs;
            this.connected = true;
            this.wsConnected = false;
            this.disconnectDeadlineEpochMs = null;
        }
    }

    private static final long UNCONNECTED_JOIN_GRACE_MS = 90_000L;
    static final int MAX_INSTANT_STEPS_PER_TICK = 1_000;
    private static final long MAX_INSTANT_TICK_NANOS = 20_000_000L;

    private final ReentrantLock lock = new ReentrantLock();
    private final String roomId;
    private GameMode mode;
    private final GameConfig config;
    private GameEngine engine;
    private final PlayerSeat[] seats;
    private List<com.hexscript.api.dto.TileView> initialTiles;
    private final List<com.hexscript.api.dto.TurnEventView> replayEvents = new ArrayList<>();
    private boolean replayTruncated;
    private final java.util.Deque<SequencedEvent> eventLog = new java.util.ArrayDeque<>();
    private final MatchStatsAccumulator[] matchStats = { new MatchStatsAccumulator(), new MatchStatsAccumulator() };
    private final java.util.Map<String, SpectatorEntry> spectatorTokens = new java.util.LinkedHashMap<>();
    private final long[] lastEmoteEpochMs = { Long.MIN_VALUE / 2, Long.MIN_VALUE / 2 };

    private static final int MAX_UNATTENDED_AUTOPLAY_TURNS_WITHOUT_TURN_LIMIT = 50;

    private boolean allowSpectators;
    private volatile boolean quickPlayLobby;
    private volatile boolean closed;
    private int autoPlayTurnsSinceHumanInteraction;
    private TurnPhase phase;
    private boolean paused;
    private PlaybackSpeed speed = PlaybackSpeed.X1;
    private long stateSeq = 0L;
    private long nextEventSeq = 1L;
    private long lastActivityEpochMs;
    private long ownerLastActivityEpochMs;
    private long lastObservedEpochMs;
    private Long phaseDeadlineEpochMs;
    private Long finishedEpochMs;
    private long lastTickEpochMs;
    private boolean forfeitedByDisconnect;
    private Integer forfeitWinnerSeat;
    private Integer forfeitedSeat;
    private String forfeitedSeatToken;
    private TurnPhase preForfeitPhase;
    private Long abandonedDeadlineEpochMs;
    private boolean[] rematchReady = new boolean[2];

    public GameSession(
            String roomId,
            GameMode mode,
            GameConfig config,
            BotDifficulty botDifficulty,
            String seat0Name,
            String seat0Token,
            long nowMs
    ) {
        this(roomId, mode, config, botDifficulty, seat0Name, seat0Token, nowMs,
                mode == GameMode.ONE_PLAYER_BOT && !Boolean.TRUE.equals(config.fogOfWar()));
    }

    public GameSession(
            String roomId,
            GameMode mode,
            GameConfig config,
            BotDifficulty botDifficulty,
            String seat0Name,
            String seat0Token,
            long nowMs,
            boolean allowSpectators
    ) {
        this(roomId, mode, config, botDifficulty, BotPersonality.BALANCED, seat0Name, seat0Token, nowMs,
                new GameEngine(config, 2, new Random()), allowSpectators);
    }

    public GameSession(
            String roomId,
            GameMode mode,
            GameConfig config,
            BotDifficulty botDifficulty,
            BotPersonality botPersonality,
            String seat0Name,
            String seat0Token,
            long nowMs,
            boolean allowSpectators
    ) {
        this(roomId, mode, config, botDifficulty, botPersonality, seat0Name, seat0Token, nowMs,
                new GameEngine(config, 2, new Random()), allowSpectators);
    }

    public static GameSession withSpawns(
            String roomId,
            GameMode mode,
            GameConfig config,
            BotDifficulty botDifficulty,
            String seat0Name,
            String seat0Token,
            long nowMs,
            List<HexGrid.Coord> spawns
    ) {
        return withSpawns(roomId, mode, config, botDifficulty, seat0Name, seat0Token, nowMs, spawns,
                mode == GameMode.ONE_PLAYER_BOT && !Boolean.TRUE.equals(config.fogOfWar()));
    }

    public static GameSession withSpawns(
            String roomId,
            GameMode mode,
            GameConfig config,
            BotDifficulty botDifficulty,
            String seat0Name,
            String seat0Token,
            long nowMs,
            List<HexGrid.Coord> spawns,
            boolean allowSpectators
    ) {
        return withSpawns(roomId, mode, config, botDifficulty, BotPersonality.BALANCED,
                seat0Name, seat0Token, nowMs, spawns, allowSpectators);
    }

    public static GameSession withSpawns(
            String roomId,
            GameMode mode,
            GameConfig config,
            BotDifficulty botDifficulty,
            BotPersonality botPersonality,
            String seat0Name,
            String seat0Token,
            long nowMs,
            List<HexGrid.Coord> spawns,
            boolean allowSpectators
    ) {
        return new GameSession(
                roomId,
                mode,
                config,
                botDifficulty,
                botPersonality,
                seat0Name,
                seat0Token,
                nowMs,
                GameEngine.withSpawns(config, spawns),
                allowSpectators
        );
    }

    private GameSession(
            String roomId,
            GameMode mode,
            GameConfig config,
            BotDifficulty botDifficulty,
            BotPersonality botPersonality,
            String seat0Name,
            String seat0Token,
            long nowMs,
            GameEngine engine,
            boolean allowSpectators
    ) {
        this.roomId = Objects.requireNonNull(roomId, "roomId must not be null");
        this.mode = Objects.requireNonNull(mode, "mode must not be null");
        this.config = Objects.requireNonNull(config, "config must not be null");
        this.engine = Objects.requireNonNull(engine, "engine must not be null");
        if (engine.playerCount() != 2) {
            throw new IllegalArgumentException("GameSession requires exactly 2 seats");
        }
        this.allowSpectators = allowSpectators;

        this.seats = new PlayerSeat[2];
        this.seats[0] = PlayerSeat.humanJoined(0, seat0Name, seat0Token, nowMs);
        this.initialTiles = snapshotUnmaskedTiles(engine);

        if (mode == GameMode.ONE_PLAYER_BOT) {
            this.seats[1] = PlayerSeat.bot(1, botDifficulty, botPersonality);
            this.phase = TurnPhase.INIT_PLANNING;
            this.phaseDeadlineEpochMs = config.unlimitedTimers()
                    ? null
                    : nowMs + config.initPlanSeconds() * 1000L;
        } else {
            this.seats[1] = PlayerSeat.humanPending(1);
            this.phase = TurnPhase.LOBBY;
            this.phaseDeadlineEpochMs = null;
        }

        this.lastActivityEpochMs = nowMs;
        this.ownerLastActivityEpochMs = nowMs;
        this.lastObservedEpochMs = nowMs;
        this.lastTickEpochMs = nowMs;
        resetMatchStatsLocked();
    }

    public String roomId() {
        return roomId;
    }

    public GameMode mode() {
        lock.lock();
        try {
            return mode;
        } finally {
            lock.unlock();
        }
    }

    public GameConfig config() {
        return config;
    }

    GameEngine engine() {
        return engine;
    }

    public TurnPhase phase() {
        lock.lock();
        try {
            return phase;
        } finally {
            lock.unlock();
        }
    }

    public boolean isPaused() {
        lock.lock();
        try {
            return paused;
        } finally {
            lock.unlock();
        }
    }

    public PlaybackSpeed speed() {
        lock.lock();
        try {
            return speed;
        } finally {
            lock.unlock();
        }
    }

    public long lastActivityEpochMs() {
        lock.lock();
        try {
            return lastActivityEpochMs;
        } finally {
            lock.unlock();
        }
    }

    public long ownerLastActivityEpochMs() {
        lock.lock();
        try {
            return ownerLastActivityEpochMs;
        } finally {
            lock.unlock();
        }
    }

    public Long phaseDeadlineEpochMs() {
        lock.lock();
        try {
            return phaseDeadlineEpochMs;
        } finally {
            lock.unlock();
        }
    }

    public Long finishedEpochMs() {
        lock.lock();
        try {
            return finishedEpochMs;
        } finally {
            lock.unlock();
        }
    }

    public RoomSummaryItem summaryView() {
        return summaryView(600_000L, 60_000L, System.currentTimeMillis());
    }

    public RoomSummaryItem summaryView(long idleTtlMs, long finishedTtlMs) {
        return summaryView(idleTtlMs, finishedTtlMs, System.currentTimeMillis());
    }

    public RoomSummaryItem summaryView(long idleTtlMs, long finishedTtlMs, long nowMs) {
        lock.lock();
        try {
            int joinedPlayers = 0;
            BotDifficulty botDifficulty = null;
            for (PlayerSeat seat : seats) {
                if (seat.isJoined()) {
                    joinedPlayers++;
                }
                if (botDifficulty == null && seat.isBot() && seat.botDifficulty() != null) {
                    botDifficulty = seat.botDifficulty();
                }
            }
            return new RoomSummaryItem(
                    roomId,
                    mode,
                    phase,
                    seats[0].displayName(),
                    seats[1].isJoined() ? seats[1].displayName() : null,
                    botDifficulty,
                    joinedPlayers,
                    seats.length,
                    config.rows(),
                    config.cols(),
                    engine.realTurn(),
                    lastActivityEpochMs,
                    finishedEpochMs,
                    allowSpectators,
                    spectatorTokens.size(),
                    evictionDeadlineLocked(idleTtlMs, finishedTtlMs, nowMs),
                    evictionReasonLocked(idleTtlMs, finishedTtlMs, nowMs)
            );
        } finally {
            lock.unlock();
        }
    }

    private boolean isUnconnectedZombieLocked(long nowMs) {
        return !seats[0].isWsConnected()
                && seats[0].joinedAtEpochMs() > 0
                && abandonedDeadlineEpochMs == null
                && !seats[0].hasSubmittedInitialPlan()
                && !seats[0].isAutoPlay()
                && !(mode == GameMode.TWO_PLAYER_ONLINE && seats[1].isJoined())
                && nowMs - seats[0].joinedAtEpochMs() >= UNCONNECTED_JOIN_GRACE_MS;
    }

    public boolean isEvictable(long nowMs, long idleTtlMs, long finishedTtlMs) {
        lock.lock();
        try {
            if (isUnconnectedZombieLocked(nowMs)) {
                return true;
            }
            if (abandonedDeadlineEpochMs != null && nowMs >= abandonedDeadlineEpochMs) {
                return true;
            }
            if (phase == TurnPhase.GAME_OVER
                    && finishedTtlMs > 0
                    && finishedEpochMs != null
                    && nowMs - finishedEpochMs >= finishedTtlMs) {
                return true;
            }
            return idleTtlMs > 0 && nowMs - ownerLastActivityEpochMs >= idleTtlMs;
        } finally {
            lock.unlock();
        }
    }

    public boolean isQuickPlayLobby() {
        return quickPlayLobby;
    }

    public boolean isJoinExpired(long nowMs, long idleTtlMs, long finishedTtlMs) {
        lock.lock();
        try {
            if (abandonedDeadlineEpochMs != null && nowMs >= abandonedDeadlineEpochMs) {
                return true;
            }
            if (phase == TurnPhase.GAME_OVER && finishedTtlMs > 0 && finishedEpochMs != null
                    && nowMs - finishedEpochMs >= finishedTtlMs) {
                return true;
            }
            return idleTtlMs > 0 && nowMs - ownerLastActivityEpochMs >= idleTtlMs;
        } finally {
            lock.unlock();
        }
    }

    void markQuickPlayLobby() {
        this.quickPlayLobby = true;
    }

    public Long evictionDeadlineEpochMs(long idleTtlMs, long finishedTtlMs) {
        lock.lock();
        try {
            return evictionDeadlineLocked(idleTtlMs, finishedTtlMs, lastObservedEpochMs);
        } finally {
            lock.unlock();
        }
    }

    public Long evictionDeadlineEpochMs(long idleTtlMs, long finishedTtlMs, long nowMs) {
        lock.lock();
        try {
            return evictionDeadlineLocked(idleTtlMs, finishedTtlMs, nowMs);
        } finally {
            lock.unlock();
        }
    }

    public String evictionReason(long idleTtlMs, long finishedTtlMs) {
        lock.lock();
        try {
            return evictionReasonLocked(idleTtlMs, finishedTtlMs, lastObservedEpochMs);
        } finally {
            lock.unlock();
        }
    }

    public String evictionReason(long idleTtlMs, long finishedTtlMs, long nowMs) {
        lock.lock();
        try {
            return evictionReasonLocked(idleTtlMs, finishedTtlMs, nowMs);
        } finally {
            lock.unlock();
        }
    }

    public void markClosed() {
        this.closed = true;
    }

    public boolean isClosed() {
        return closed;
    }

    private record EvictionCandidate(long deadlineEpochMs, String reason) {
    }

    private EvictionCandidate earliestEvictionLocked(long idleTtlMs, long finishedTtlMs, long nowMs) {
        EvictionCandidate earliest = null;
        if (abandonedDeadlineEpochMs != null) {
            earliest = new EvictionCandidate(abandonedDeadlineEpochMs, "ABANDONED");
        }
        if (!seats[0].isWsConnected()
                && seats[0].joinedAtEpochMs() > 0
                && !seats[0].hasSubmittedInitialPlan()
                && !seats[0].isAutoPlay()
                && !(mode == GameMode.TWO_PLAYER_ONLINE && seats[1].isJoined())
                && nowMs - seats[0].joinedAtEpochMs() >= 30_000L) {
            EvictionCandidate unconnected = new EvictionCandidate(
                    seats[0].joinedAtEpochMs() + UNCONNECTED_JOIN_GRACE_MS, "UNCONNECTED");
            if (earliest == null || unconnected.deadlineEpochMs() < earliest.deadlineEpochMs()) {
                earliest = unconnected;
            }
        }
        if (phase == TurnPhase.GAME_OVER && finishedTtlMs > 0 && finishedEpochMs != null) {
            EvictionCandidate finished = new EvictionCandidate(finishedEpochMs + finishedTtlMs, "GAME_OVER");
            if (earliest == null || finished.deadlineEpochMs() < earliest.deadlineEpochMs()) {
                earliest = finished;
            }
        }
        if (idleTtlMs > 0) {
            long idleDeadline = ownerLastActivityEpochMs + idleTtlMs;
            boolean showIdle = earliest != null || idleDeadline - nowMs < 120_000L;
            if (showIdle) {
                EvictionCandidate idle = new EvictionCandidate(idleDeadline, "IDLE");
                if (earliest == null || idle.deadlineEpochMs() < earliest.deadlineEpochMs()) {
                    earliest = idle;
                }
            }
        }
        return earliest;
    }

    private Long evictionDeadlineLocked(long idleTtlMs, long finishedTtlMs, long nowMs) {
        EvictionCandidate earliest = earliestEvictionLocked(idleTtlMs, finishedTtlMs, nowMs);
        return earliest != null ? earliest.deadlineEpochMs() : null;
    }

    private String evictionReasonLocked(long idleTtlMs, long finishedTtlMs, long nowMs) {
        EvictionCandidate earliest = earliestEvictionLocked(idleTtlMs, finishedTtlMs, nowMs);
        return earliest != null ? earliest.reason() : null;
    }

    public long lastTickEpochMs() {
        lock.lock();
        try {
            return lastTickEpochMs;
        } finally {
            lock.unlock();
        }
    }

    public int realTurn() {
        lock.lock();
        try {
            return engine.realTurn();
        } finally {
            lock.unlock();
        }
    }

    public int totalTurn() {
        lock.lock();
        try {
            return engine.totalTurn();
        } finally {
            lock.unlock();
        }
    }

    public int activeSeatIndex() {
        lock.lock();
        try {
            return engine.activeSeatIndex();
        } finally {
            lock.unlock();
        }
    }

    public Optional<Integer> winnerSeat() {
        lock.lock();
        try {
            return Optional.ofNullable(forfeitWinnerSeat).or(engine::winnerSeat);
        } finally {
            lock.unlock();
        }
    }

    PlayerSeat seat(int seatIndex) {
        lock.lock();
        try {
            if (seatIndex < 0 || seatIndex >= seats.length) {
                throw new IllegalArgumentException("Invalid seatIndex: " + seatIndex);
            }
            return seats[seatIndex];
        } finally {
            lock.unlock();
        }
    }

    public List<String> seatTokens() {
        lock.lock();
        try {
            List<String> tokens = new ArrayList<>(2 + spectatorTokens.size());
            for (PlayerSeat seat : seats) {
                if (seat.seatToken() != null) {
                    tokens.add(seat.seatToken());
                }
            }
            tokens.addAll(spectatorTokens.keySet());
            return List.copyOf(tokens);
        } finally {
            lock.unlock();
        }
    }

    public List<SeatPrincipal> humanPrincipals() {
        lock.lock();
        try {
            List<SeatPrincipal> principals = new ArrayList<>(2);
            for (PlayerSeat seat : seats) {
                if (!seat.isBot() && seat.isJoined() && seat.seatToken() != null) {
                    principals.add(new SeatPrincipal(roomId, seat.seatIndex(), seat.seatToken()));
                }
            }
            return List.copyOf(principals);
        } finally {
            lock.unlock();
        }
    }

    public List<SeatPrincipal> spectatorPrincipals() {
        lock.lock();
        try {
            List<SeatPrincipal> principals = new ArrayList<>(spectatorTokens.size());
            for (String token : spectatorTokens.keySet()) {
                principals.add(new SeatPrincipal(roomId, SeatPrincipal.SPECTATOR_SEAT, token));
            }
            return List.copyOf(principals);
        } finally {
            lock.unlock();
        }
    }

    public boolean isViewerConnected(SeatPrincipal principal) {
        if (principal == null) {
            return false;
        }
        lock.lock();
        try {
            if (principal.isSpectator()) {
                SpectatorEntry entry = spectatorTokens.get(principal.seatToken());
                return entry != null && entry.wsConnected && entry.connected;
            }
            int idx = principal.seatIndex();
            if (idx < 0 || idx >= seats.length) {
                return false;
            }
            PlayerSeat seat = seats[idx];
            return seat.isJoined()
                    && Objects.equals(principal.seatToken(), seat.seatToken())
                    && seat.isWsConnected()
                    && seat.isConnected();
        } finally {
            lock.unlock();
        }
    }

    public List<SeatPrincipal> allViewerPrincipals() {
        lock.lock();
        try {
            List<SeatPrincipal> all = new ArrayList<>(2 + spectatorTokens.size());
            for (PlayerSeat seat : seats) {
                if (!seat.isBot() && seat.isJoined() && seat.seatToken() != null) {
                    all.add(new SeatPrincipal(roomId, seat.seatIndex(), seat.seatToken()));
                }
            }
            for (String token : spectatorTokens.keySet()) {
                all.add(new SeatPrincipal(roomId, SeatPrincipal.SPECTATOR_SEAT, token));
            }
            return List.copyOf(all);
        } finally {
            lock.unlock();
        }
    }

    public void joinSecondPlayer(String playerName, String seat1Token, long nowMs) {
        lock.lock();
        try {
            if (mode != GameMode.TWO_PLAYER_ONLINE) {
                throw new RoomJoinException("Cannot join a 1-player bot room");
            }
            if (phase != TurnPhase.LOBBY || seats[1].isJoined()) {
                throw new RoomJoinException("Room " + roomId + " is already full");
            }
            seats[1].markJoined(playerName, seat1Token, nowMs);
            abandonedDeadlineEpochMs = null;
            phase = TurnPhase.INIT_PLANNING;
            phaseDeadlineEpochMs = config.unlimitedTimers()
                    ? null
                    : nowMs + config.initPlanSeconds() * 1000L;
            lastActivityEpochMs = nowMs;
            stateSeq++;
        } finally {
            lock.unlock();
        }
    }

    public void convertToBot(int callerSeat, BotDifficulty difficulty, long nowMs) {
        lock.lock();
        try {
            if (callerSeat != 0) {
                throw new RoomAccessDeniedException("Only host (Seat 0) can switch the room to a bot match");
            }
            if (mode != GameMode.TWO_PLAYER_ONLINE || phase != TurnPhase.LOBBY || seats[1].isJoined()) {
                throw new IllegalRoomStateException(
                        "Room " + roomId + " can only switch to a bot while waiting in LOBBY");
            }
            BotDifficulty resolved = difficulty != null ? difficulty : BotDifficulty.NORMAL;
            seats[1] = PlayerSeat.bot(1, resolved);
            mode = GameMode.ONE_PLAYER_BOT;
            if (!Boolean.TRUE.equals(config.fogOfWar())) {
                allowSpectators = true;
            }
            phase = TurnPhase.INIT_PLANNING;
            phaseDeadlineEpochMs = config.unlimitedTimers()
                    ? null
                    : nowMs + config.initPlanSeconds() * 1000L;
            lastActivityEpochMs = nowMs;
            ownerLastActivityEpochMs = nowMs;
            stateSeq++;
        } finally {
            lock.unlock();
        }
    }

    public void rematch(int callerSeat, long nowMs) {
        lock.lock();
        try {
            requireHumanJoinedSeat(callerSeat);
            if (phase != TurnPhase.GAME_OVER) {
                throw new IllegalRoomStateException(
                        "Room " + roomId + " can only rematch after GAME_OVER");
            }
            if (forfeitedByDisconnect) {
                throw new IllegalRoomStateException(
                        "Room " + roomId + " ended by forfeit; use Continue vs Bot instead of rematch");
            }
            if (mode == GameMode.TWO_PLAYER_ONLINE) {
                if (!seats[callerSeat].isConnected()) {
                    throw new IllegalRoomStateException(
                            "CALLER_DISCONNECTED",
                            "Reconnect to the room before requesting a rematch."
                    );
                }
                int otherSeat = 1 - callerSeat;
                if (!seats[otherSeat].isJoined() || !seats[otherSeat].isConnected()) {
                    throw new IllegalRoomStateException(
                            "OPPONENT_DISCONNECTED",
                            "Opponent is disconnected; wait for reconnect before rematch."
                    );
                }
                rematchReady[callerSeat] = true;
                if (!rematchReady[0] || !rematchReady[1]) {
                    this.finishedEpochMs = nowMs;
                    this.lastActivityEpochMs = nowMs;
                    this.stateSeq++;
                    return;
                }
            }
            this.engine = new GameEngine(config, seats.length, new Random());
            this.initialTiles = snapshotUnmaskedTiles(this.engine);
            this.replayEvents.clear();
            this.replayTruncated = false;
            this.eventLog.clear();
            this.paused = false;
            this.speed = PlaybackSpeed.X1;
            this.finishedEpochMs = null;
            this.forfeitWinnerSeat = null;
            this.forfeitedSeat = null;
            this.forfeitedSeatToken = null;
            this.preForfeitPhase = null;
            this.forfeitedByDisconnect = false;
            this.lastEmoteEpochMs[0] = Long.MIN_VALUE / 2;
            this.lastEmoteEpochMs[1] = Long.MIN_VALUE / 2;
            this.rematchReady = new boolean[2];
            this.phase = TurnPhase.INIT_PLANNING;
            this.phaseDeadlineEpochMs = config.unlimitedTimers()
                    ? null
                    : nowMs + config.initPlanSeconds() * 1000L;
            this.lastActivityEpochMs = nowMs;
            this.ownerLastActivityEpochMs = nowMs;
            this.lastTickEpochMs = nowMs;
            this.abandonedDeadlineEpochMs = null;
            this.autoPlayTurnsSinceHumanInteraction = 0;
            this.stateSeq++;

            for (PlayerSeat seat : seats) {
                seat.mutableVariables().clear();
                seat.setActiveExecutor(null);
                seat.setLastExecutedLine(null);
                if (seat.isConnected()) {
                    seat.clearDisconnectDeadline();
                }
                seat.resetConsecutiveRevisionTimeouts();
                if (seat.isBot()) {
                    seat.setAutoPlay(true);
                    seat.setSubmittedInitialPlan(true);
                    seat.setLastAdaptiveRevisionTurn(-10);
                    BotDifficulty diff = seat.botDifficulty() != null ? seat.botDifficulty() : BotDifficulty.NORMAL;
                    BotPersonality pers = seat.botPersonality() != null ? seat.botPersonality() : BotPersonality.BALANCED;
                    seat.setPlan(BotPlanLibrary.planSource(diff, pers), BotPlanLibrary.planProgram(diff, pers));
                } else {
                    seat.setAutoPlay(false);
                    seat.setSubmittedInitialPlan(false);
                }
            }
            resetMatchStatsLocked();
        } finally {
            lock.unlock();
        }
    }

    public void resign(int callerSeat, long nowMs) {
        lock.lock();
        try {
            PlayerSeat seat = requireHumanJoinedSeat(callerSeat);
            if (phase != TurnPhase.INIT_PLANNING
                    && phase != TurnPhase.EXECUTING
                    && phase != TurnPhase.REVISION) {
                throw new IllegalRoomStateException("Cannot resign while room is in phase " + phase);
            }
            int winner = 1 - callerSeat;
            engine.player(callerSeat).markDefeated();
            this.forfeitWinnerSeat = winner;
            this.rematchReady = new boolean[2];
            for (PlayerSeat s : seats) {
                s.setActiveExecutor(null);
            }
            recordEventLocked(TurnEvent.publicEvent(
                    engine.realTurn(),
                    callerSeat,
                    TurnEvent.EventType.DEFEAT,
                    seat.displayName() + " Resigned"
            ));
            markGameOverLocked(nowMs);
            this.lastActivityEpochMs = nowMs;
            if (callerSeat == 0 || mode == GameMode.ONE_PLAYER_BOT) {
                this.ownerLastActivityEpochMs = nowMs;
            }
            this.stateSeq++;
        } finally {
            lock.unlock();
        }
    }

    public SpectateRoomResponse addSpectator(String spectatorToken, String viewerName) {
        return addSpectator(spectatorToken, viewerName, System.currentTimeMillis());
    }

    public SpectateRoomResponse addSpectator(String spectatorToken, String viewerName, long nowMs) {
        Objects.requireNonNull(spectatorToken, "spectatorToken must not be null");
        lock.lock();
        try {
            if (!allowSpectators) {
                throw new RoomAccessDeniedException("Spectators are disabled for room " + roomId);
            }
            if (spectatorTokens.size() >= MAX_SPECTATORS_PER_ROOM) {
                throw new RoomJoinException(
                        "Spectator limit reached (" + MAX_SPECTATORS_PER_ROOM + "/" + MAX_SPECTATORS_PER_ROOM + ")");
            }
            String resolvedName = (viewerName == null || viewerName.isBlank()) ? "Spectator" : viewerName.trim();
            spectatorTokens.put(spectatorToken, new SpectatorEntry(resolvedName, nowMs));
            stateSeq++;
            return new SpectateRoomResponse(roomId, spectatorToken, SeatPrincipal.SPECTATOR_SEAT, mode, phase);
        } finally {
            lock.unlock();
        }
    }

    public int spectatorCount() {
        lock.lock();
        try {
            return spectatorTokens.size();
        } finally {
            lock.unlock();
        }
    }

    public boolean removeSpectator(String spectatorToken) {
        if (spectatorToken == null || spectatorToken.isBlank()) {
            return false;
        }
        lock.lock();
        try {
            boolean removed = spectatorTokens.remove(spectatorToken) != null;
            if (removed) {
                stateSeq++;
            }
            return removed;
        } finally {
            lock.unlock();
        }
    }

    public EmoteEvent createEmote(int seatIndex, EmoteType emote, long nowMs) {
        Objects.requireNonNull(emote, "emote must not be null");
        lock.lock();
        try {
            if (seatIndex == SeatPrincipal.SPECTATOR_SEAT) {
                throw new RoomAccessDeniedException("Spectators cannot send emotes");
            }
            PlayerSeat seat = requireHumanJoinedSeat(seatIndex);
            if (mode != GameMode.TWO_PLAYER_ONLINE) {
                throw new IllegalRoomStateException("Quick emotes are only available in 2P Online matches");
            }
            if (nowMs - lastEmoteEpochMs[seatIndex] < EMOTE_COOLDOWN_MS) {
                throw new IllegalRoomStateException("Emote cooldown active; please wait briefly");
            }
            lastEmoteEpochMs[seatIndex] = nowMs;
            lastActivityEpochMs = nowMs;
            if (seatIndex == 0 || mode == GameMode.ONE_PLAYER_BOT) {
                ownerLastActivityEpochMs = nowMs;
                autoPlayTurnsSinceHumanInteraction = 0;
            }
            return new EmoteEvent(seatIndex, seat.displayName(), emote, nowMs);
        } finally {
            lock.unlock();
        }
    }

    public void submitPlan(int seatIndex, String script, long nowMs) {
        PlanProgram compiled = compilePlan(script);
        lock.lock();
        try {
            PlayerSeat seat = requireHumanJoinedSeat(seatIndex);

            if (phase == TurnPhase.INIT_PLANNING) {
                seat.setPlan(script, compiled);
                this.autoPlayTurnsSinceHumanInteraction = 0;
                lastActivityEpochMs = nowMs;
                if (seatIndex == 0 || mode == GameMode.ONE_PLAYER_BOT) {
                    ownerLastActivityEpochMs = nowMs;
                }
                if (allSeatsSubmittedInitialPlan()) {
                    beginFirstTurnLocked(nowMs);
                }
                stateSeq++;
                return;
            }

            if (phase == TurnPhase.REVISION) {
                if (engine.activeSeatIndex() != seatIndex) {
                    throw new IllegalRoomStateException("Seat " + seatIndex + " cannot revise plan during Seat "
                            + engine.activeSeatIndex() + "'s turn");
                }
                if (!script.equals(seat.planSource())) {
                    if (!engine.spendRevisionCost(seatIndex)) {
                        throw new IllegalRoomStateException(
                                "Insufficient budget to revise construction plan (requires " + config.revCost() + ")");
                    }
                    seat.setPlan(script, compiled);
                    recordEventLocked(TurnEvent.publicEvent(
                            engine.realTurn(),
                            seatIndex,
                            TurnEvent.EventType.PLAN_REVISED,
                            "Seat " + seatIndex + " revised construction plan"
                    ));
                }
                seat.resetConsecutiveRevisionTimeouts();
                this.autoPlayTurnsSinceHumanInteraction = 0;
                lastActivityEpochMs = nowMs;
                if (seatIndex == 0 || mode == GameMode.ONE_PLAYER_BOT) {
                    ownerLastActivityEpochMs = nowMs;
                }
                stateSeq++;
                return;
            }

            throw new IllegalRoomStateException("Cannot submit plan while room is in phase " + phase);
        } finally {
            lock.unlock();
        }
    }

    public void executeTurn(int seatIndex, long nowMs) {
        lock.lock();
        try {
            requireHumanJoinedSeat(seatIndex);
            if (phase != TurnPhase.REVISION) {
                throw new IllegalRoomStateException("Cannot execute turn while room is in phase " + phase);
            }
            if (engine.activeSeatIndex() != seatIndex) {
                throw new IllegalRoomStateException("Only active seat " + engine.activeSeatIndex() + " can execute turn");
            }
            if (seatIndex == 0 || mode == GameMode.ONE_PLAYER_BOT) {
                ownerLastActivityEpochMs = nowMs;
                autoPlayTurnsSinceHumanInteraction = 0;
            }
            seats[seatIndex].resetConsecutiveRevisionTimeouts();
            startExecutingActiveSeatLocked(nowMs);
            stateSeq++;
        } finally {
            lock.unlock();
        }
    }

    public void setAutoPlay(int seatIndex, boolean enabled, long nowMs) {
        lock.lock();
        try {
            PlayerSeat seat = requireHumanJoinedSeat(seatIndex);
            if (phase == TurnPhase.GAME_OVER) {
                throw new IllegalRoomStateException("Cannot toggle auto-play after game over");
            }
            seat.setAutoPlay(enabled);
            seat.resetConsecutiveRevisionTimeouts();
            lastActivityEpochMs = nowMs;
            if (seatIndex == 0 || mode == GameMode.ONE_PLAYER_BOT) {
                ownerLastActivityEpochMs = nowMs;
                autoPlayTurnsSinceHumanInteraction = 0;
            }
            if (enabled && phase == TurnPhase.REVISION && engine.activeSeatIndex() == seatIndex) {
                startExecutingActiveSeatLocked(nowMs);
            }
            stateSeq++;
        } finally {
            lock.unlock();
        }
    }

    public void setPlayback(int seatIndex, Boolean paused, PlaybackSpeed speed, long nowMs) {
        lock.lock();
        try {
            authorizePlaybackControlLocked(seatIndex);
            if (Boolean.TRUE.equals(paused) && isPauseDisabledLocked()) {
                throw new IllegalRoomStateException("Pause is disabled in timed 2-player online matches");
            }

            if (paused != null) {
                this.paused = paused;
            }
            if (speed != null) {
                this.speed = speed;
            }
            this.lastActivityEpochMs = nowMs;
            if (seatIndex == 0 || mode == GameMode.ONE_PLAYER_BOT) {
                this.ownerLastActivityEpochMs = nowMs;
                this.autoPlayTurnsSinceHumanInteraction = 0;
            }
            this.stateSeq++;
        } finally {
            lock.unlock();
        }
    }

    public void stepSinglePlayback(int seatIndex, long nowMs) {
        lock.lock();
        try {
            authorizePlaybackControlLocked(seatIndex);
            if (isPauseDisabledLocked()) {
                throw new IllegalRoomStateException("Single-step playback is disabled in timed 2-player online matches");
            }
            if (phase != TurnPhase.EXECUTING || !paused) {
                throw new IllegalRoomStateException("Playback must be paused during EXECUTING to step");
            }
            stepSingleActionLocked(nowMs, true);
            this.lastTickEpochMs = nowMs;
            this.lastActivityEpochMs = nowMs;
            if (seatIndex == 0 || mode == GameMode.ONE_PLAYER_BOT) {
                this.ownerLastActivityEpochMs = nowMs;
                this.autoPlayTurnsSinceHumanInteraction = 0;
            }
            this.stateSeq++;
        } finally {
            lock.unlock();
        }
    }

    private void authorizePlaybackControlLocked(int seatIndex) {
        PlayerSeat seat = requireHumanJoinedSeat(seatIndex);
        if (phase == TurnPhase.GAME_OVER) {
            throw new IllegalRoomStateException("Cannot alter playback after game over");
        }
        if (mode == GameMode.ONE_PLAYER_BOT) {
            if (seat.isBot() || !seat.isJoined()) {
                throw new IllegalRoomStateException("Only the human player can alter playback in 1-player bot mode");
            }
        } else if (phase == TurnPhase.LOBBY || phase == TurnPhase.INIT_PLANNING) {
            if (seatIndex != 0) {
                throw new IllegalRoomStateException("Only host (Seat 0) can alter playback during " + phase);
            }
        } else if (engine.activeSeatIndex() != seatIndex) {
            throw new IllegalRoomStateException(
                    "Only active seat " + engine.activeSeatIndex() + " can alter playback during " + phase);
        }
    }

    private boolean isPauseDisabledLocked() {
        return mode == GameMode.TWO_PLAYER_ONLINE && !config.unlimitedTimers();
    }

    public boolean stepExecution(long nowMs) {
        lock.lock();
        try {
            return stepExecutionLocked(nowMs);
        } finally {
            lock.unlock();
        }
    }

    public boolean stepExecutionIfDue(long nowMs) {
        lock.lock();
        try {
            if (phase != TurnPhase.EXECUTING || paused) {
                return false;
            }
            if (nowMs - lastTickEpochMs < speed.intervalMs()) {
                return false;
            }
            return stepExecutionLocked(nowMs);
        } finally {
            lock.unlock();
        }
    }

    public boolean checkDeadline(long nowMs) {
        lock.lock();
        try {
            if (config.unlimitedTimers() || phaseDeadlineEpochMs == null || nowMs < phaseDeadlineEpochMs) {
                return false;
            }
            if (phase == TurnPhase.INIT_PLANNING) {
                for (PlayerSeat seat : seats) {
                    if (!seat.isBot() && seat.isJoined() && !seat.hasSubmittedInitialPlan()) {
                        seat.setPlan(BotPlanLibrary.fallbackPlanSource(), BotPlanLibrary.fallbackPlanProgram());
                    }
                }
                if (allSeatsSubmittedInitialPlan()) {
                    beginFirstTurnLocked(nowMs);
                    lastActivityEpochMs = nowMs;
                    stateSeq++;
                    return true;
                }
                return false;
            }
            if (phase == TurnPhase.REVISION) {
                PlayerSeat activeSeat = seats[engine.activeSeatIndex()];
                if (!activeSeat.isBot() && activeSeat.incrementConsecutiveRevisionTimeouts() >= 2) {
                    activeSeat.setAutoPlay(true);
                    recordEventLocked(TurnEvent.publicEvent(
                            engine.realTurn(),
                            activeSeat.seatIndex(),
                            TurnEvent.EventType.PLAN_REVISED,
                            activeSeat.displayName() + " switched to Auto-Play after 2 consecutive timeouts"
                    ));
                }
                startExecutingActiveSeatLocked(nowMs);
                stateSeq++;
                return true;
            }
            return false;
        } finally {
            lock.unlock();
        }
    }

    public RoomViewResponse viewForSeat(int viewerSeat) {
        return viewForSeat(viewerSeat, 600_000L, 60_000L);
    }

    public RoomViewResponse viewForSeat(int viewerSeat, long idleTtlMs, long finishedTtlMs) {
        return viewForSeat(viewerSeat, idleTtlMs, finishedTtlMs, System.currentTimeMillis());
    }

    public RoomViewResponse viewForSeat(int viewerSeat, long idleTtlMs, long finishedTtlMs, long nowMs) {
        lock.lock();
        try {
            return projectLockedForSeat(viewerSeat, idleTtlMs, finishedTtlMs, nowMs);
        } finally {
            lock.unlock();
        }
    }

    private RoomViewResponse projectLockedForSeat(int viewerSeat, long idleTtlMs, long finishedTtlMs, long nowMs) {
        boolean canContinueVsBot = phase == TurnPhase.GAME_OVER
                && forfeitedByDisconnect
                && forfeitWinnerSeat != null
                && viewerSeat == forfeitWinnerSeat
                && forfeitedSeat != null;
        return RoomViewProjection.projectLocked(
                roomId,
                mode,
                phase,
                paused,
                speed,
                phaseDeadlineEpochMs,
                engine,
                seats,
                new ArrayList<>(eventLog),
                stateSeq,
                matchStatsSummaryLocked(),
                allowSpectators,
                spectatorTokens.size(),
                viewerSeat,
                forfeitWinnerSeat,
                forfeitedByDisconnect,
                canContinueVsBot,
                evictionDeadlineLocked(idleTtlMs, finishedTtlMs, nowMs),
                evictionReasonLocked(idleTtlMs, finishedTtlMs, nowMs),
                nowMs,
                List.of(rematchReady[0], rematchReady[1])
        );
    }

    public boolean markSeatConnected(int seatIndex, String seatToken, long nowMs) {
        lock.lock();
        try {
            if (seatIndex == SeatPrincipal.SPECTATOR_SEAT) {
                SpectatorEntry entry = spectatorTokens.get(seatToken);
                if (entry != null) {
                    entry.wsConnected = true;
                    entry.connected = true;
                    entry.disconnectDeadlineEpochMs = null;
                }
                return false;
            }
            if (seatIndex < 0 || seatIndex >= seats.length) {
                return false;
            }
            PlayerSeat seat = seats[seatIndex];
            if (seat.isBot() || !seat.isJoined() || !Objects.equals(seatToken, seat.seatToken())) {
                return false;
            }
            boolean changed = !seat.isConnected() || seat.disconnectDeadlineEpochMs() != null || abandonedDeadlineEpochMs != null;
            seat.markConnected();
            abandonedDeadlineEpochMs = null;
            if (changed) {
                stateSeq++;
            }
            return changed;
        } finally {
            lock.unlock();
        }
    }

    public boolean markSeatDisconnected(
            int seatIndex,
            String seatToken,
            long nowMs,
            long playerGraceMs,
            long spectatorGraceMs,
            long abandonedGraceMs
    ) {
        lock.lock();
        try {
            if (seatIndex == SeatPrincipal.SPECTATOR_SEAT) {
                SpectatorEntry entry = spectatorTokens.get(seatToken);
                if (entry != null) {
                    entry.connected = false;
                    entry.disconnectDeadlineEpochMs = nowMs + spectatorGraceMs;
                }
                return false;
            }
            if (seatIndex < 0 || seatIndex >= seats.length) {
                return false;
            }
            PlayerSeat seat = seats[seatIndex];
            if (seat.isBot() || !seat.isJoined() || !Objects.equals(seatToken, seat.seatToken())) {
                return false;
            }
            seat.markDisconnected(nowMs + playerGraceMs);
            rematchReady[seatIndex] = false;
            if (allHumanSeatsDisconnectedLocked()) {
                abandonedDeadlineEpochMs = nowMs + abandonedGraceMs;
            }
            stateSeq++;
            return true;
        } finally {
            lock.unlock();
        }
    }

    public PresenceOutcome processPresenceAndTimeouts(long nowMs, long finishedTtlMs) {
        return processPresenceAndTimeouts(nowMs, finishedTtlMs, 10_000L);
    }

    public PresenceOutcome processPresenceAndTimeouts(long nowMs, long finishedTtlMs, long spectatorGraceMs) {
        lock.lock();
        try {
            lastObservedEpochMs = Math.max(lastObservedEpochMs, nowMs);
            boolean stateChanged = false;
            List<String> revokedTokens = new ArrayList<>();

            var specIt = spectatorTokens.entrySet().iterator();
            while (specIt.hasNext()) {
                var entry = specIt.next();
                SpectatorEntry spec = entry.getValue();
                boolean zombieExpired = !spec.wsConnected && spectatorGraceMs > 0
                        && nowMs - spec.joinedAtEpochMs >= spectatorGraceMs;
                boolean disconnectExpired = !spec.connected && spec.disconnectDeadlineEpochMs != null
                        && nowMs >= spec.disconnectDeadlineEpochMs;
                if (zombieExpired || disconnectExpired) {
                    revokedTokens.add(entry.getKey());
                    specIt.remove();
                    stateChanged = true;
                }
            }

            if (mode == GameMode.TWO_PLAYER_ONLINE
                    && phase != TurnPhase.LOBBY
                    && phase != TurnPhase.GAME_OVER) {
                long joinWsGraceMs = 90_000L;
                PlayerSeat expiredSeat = null;
                for (PlayerSeat seat : seats) {
                    if (seat.isBot() || !seat.isJoined()) {
                        continue;
                    }
                    boolean disconnectExpired = !seat.isConnected()
                            && seat.disconnectDeadlineEpochMs() != null
                            && nowMs >= seat.disconnectDeadlineEpochMs();
                    boolean zombieJoinExpired = !seat.isWsConnected()
                            && seat.joinedAtEpochMs() > 0
                            && (nowMs - seat.joinedAtEpochMs() >= joinWsGraceMs);
                    if (disconnectExpired || zombieJoinExpired) {
                        if (expiredSeat == null) {
                            expiredSeat = seat;
                        } else if (seat.isWsConnected() != expiredSeat.isWsConnected()) {
                            if (!seat.isWsConnected()) {
                                expiredSeat = seat;
                            }
                        } else if (seat.disconnectDeadlineEpochMs() != null
                                && (expiredSeat.disconnectDeadlineEpochMs() == null
                                || seat.disconnectDeadlineEpochMs() < expiredSeat.disconnectDeadlineEpochMs())) {
                            expiredSeat = seat;
                        }
                    }
                }
                if (expiredSeat != null) {
                    int loser = expiredSeat.seatIndex();
                    int winner = 1 - loser;
                    preForfeitPhase = phase;
                    forfeitedByDisconnect = true;
                    forfeitWinnerSeat = winner;
                    forfeitedSeat = loser;
                    String oldToken = expiredSeat.seatToken();
                    if (oldToken != null) {
                        forfeitedSeatToken = oldToken;
                        revokedTokens.add(oldToken);
                        expiredSeat.clearSeatToken();
                    }
                    recordEventLocked(TurnEvent.publicEvent(
                            engine.realTurn(),
                            winner,
                            TurnEvent.EventType.VICTORY,
                            expiredSeat.displayName() + " disconnected — forfeit victory for " + seats[winner].displayName()
                    ));
                    markGameOverLocked(nowMs);
                    stateChanged = true;
                }
            }

            if (stateChanged) {
                stateSeq++;
            }
            return new PresenceOutcome(stateChanged, List.copyOf(revokedTokens));
        } finally {
            lock.unlock();
        }
    }

    public void continueVsBot(int callerSeat, BotDifficulty difficulty, long nowMs) {
        lock.lock();
        try {
            requireHumanJoinedSeat(callerSeat);
            if (phase != TurnPhase.GAME_OVER
                    || !forfeitedByDisconnect
                    || forfeitWinnerSeat == null
                    || callerSeat != forfeitWinnerSeat
                    || forfeitedSeat == null) {
                throw new IllegalRoomStateException(
                        "Room " + roomId + " can only continue vs Bot after a disconnect forfeit victory");
            }
            BotDifficulty resolved = difficulty != null ? difficulty : BotDifficulty.NORMAL;
            int botSeatIndex = forfeitedSeat;
            seats[botSeatIndex] = PlayerSeat.bot(botSeatIndex, resolved);
            mode = GameMode.ONE_PLAYER_BOT;
            if (!Boolean.TRUE.equals(config.fogOfWar())) {
                allowSpectators = true;
            }

            TurnPhase resumePhase = preForfeitPhase;
            forfeitedByDisconnect = false;
            forfeitWinnerSeat = null;
            forfeitedSeat = null;
            forfeitedSeatToken = null;
            preForfeitPhase = null;
            finishedEpochMs = null;
            abandonedDeadlineEpochMs = null;
            paused = false;
            lastActivityEpochMs = nowMs;
            ownerLastActivityEpochMs = nowMs;
            lastTickEpochMs = nowMs;

            if (resumePhase == TurnPhase.INIT_PLANNING) {
                if (allSeatsSubmittedInitialPlan()) {
                    beginFirstTurnLocked(nowMs);
                } else {
                    phase = TurnPhase.INIT_PLANNING;
                    phaseDeadlineEpochMs = config.unlimitedTimers()
                            ? null
                            : nowMs + config.initPlanSeconds() * 1000L;
                }
            } else if (resumePhase == TurnPhase.EXECUTING
                    && engine.activeSeatIndex() != botSeatIndex
                    && seats[engine.activeSeatIndex()].activeExecutor() != null) {
                phase = TurnPhase.EXECUTING;
                phaseDeadlineEpochMs = null;
            } else {
                enterActiveSeatPhaseLocked(nowMs);
            }
            stateSeq++;
        } finally {
            lock.unlock();
        }
    }

    public boolean isForfeitedSeatToken(String token) {
        if (token == null || token.isBlank()) {
            return false;
        }
        lock.lock();
        try {
            return forfeitedByDisconnect && token.equals(forfeitedSeatToken);
        } finally {
            lock.unlock();
        }
    }

    public boolean isHumanParticipant(int seatIndex) {
        lock.lock();
        try {
            return seatIndex >= 0
                    && seatIndex < seats.length
                    && seats[seatIndex].isJoined()
                    && !seats[seatIndex].isBot();
        } finally {
            lock.unlock();
        }
    }

    private boolean allHumanSeatsDisconnectedLocked() {
        boolean hasJoinedHuman = false;
        for (PlayerSeat seat : seats) {
            if (!seat.isBot() && seat.isJoined()) {
                hasJoinedHuman = true;
                if (seat.isConnected()) {
                    return false;
                }
            }
        }
        return hasJoinedHuman;
    }

    private boolean stepExecutionLocked(long nowMs) {
        if (phase != TurnPhase.EXECUTING) {
            return false;
        }
        lastTickEpochMs = nowMs;
        lastActivityEpochMs = nowMs;
        if (shouldAutoPlayRefreshOwnerActivityLocked()) {
            ownerLastActivityEpochMs = nowMs;
        }

        if (speed == PlaybackSpeed.INSTANT) {
            int startingTotalTurn = engine.totalTurn();
            int maxSteps = Math.min(config.maxStatementsPerTurn(), MAX_INSTANT_STEPS_PER_TICK);
            int steps = 0;
            long startedNanos = System.nanoTime();
            while (phase == TurnPhase.EXECUTING
                    && engine.totalTurn() == startingTotalTurn
                    && steps < maxSteps
                    && (steps == 0 || System.nanoTime() - startedNanos < MAX_INSTANT_TICK_NANOS)) {
                stepSingleActionLocked(nowMs, true);
                steps++;
            }
            if (steps == 0) {
                observePeakStatsLocked();
            }
        } else {
            stepSingleActionLocked(nowMs, true);
        }
        stateSeq++;
        return true;
    }

    private void stepSingleActionLocked(long nowMs, boolean observePeaks) {
        int activeIdx = engine.activeSeatIndex();
        PlayerSeat activeSeat = seats[activeIdx];
        PlanExecutor executor = activeSeat.activeExecutor();
        if (executor == null) {
            finishTurnAndAdvanceLocked(nowMs);
            return;
        }

        Optional<PlanAction> nextOpt = executor.nextAction();
        for (TurnEvent logEvent : engine.drainPendingLogEvents()) {
            recordEventLocked(logEvent);
        }
        if (nextOpt.isEmpty()) {
            activeSeat.setLastExecutedLine(null);
            executor.runtimeError().ifPresent(err -> recordEventLocked(TurnEvent.privateEvent(
                    engine.realTurn(),
                    activeIdx,
                    TurnEvent.EventType.SCRIPT_ERROR,
                    "Seat " + activeIdx + " script error: " + err
            )));
            recordEventLocked(TurnEvent.publicEvent(
                    engine.realTurn(),
                    activeIdx,
                    TurnEvent.EventType.DONE,
                    "Seat " + activeIdx + " finished construction plan"
            ));
            finishTurnAndAdvanceLocked(nowMs);
            return;
        }

        int executedLine = executor.currentLine();
        activeSeat.setLastExecutedLine(executedLine > 0 ? executedLine : null);

        PlanAction action = nextOpt.get();
        List<java.util.Set<HexGrid.Coord>> preVision = capturePreActionVisionLocked();
        GameEngine.ActionOutcome outcome = engine.executeAction(action);
        matchStats[activeIdx].record(outcome.metrics());
        if (observePeaks) {
            observePeakStatsLocked();
        }
        if (executor.isStepLimitReached()) {
            recordEventLocked(TurnEvent.privateEvent(
                    engine.realTurn(),
                    activeIdx,
                    TurnEvent.EventType.SCRIPT_ERROR,
                    "Seat " + activeIdx + " reached turn statement limit (" + config.maxStatementsPerTurn() + ")"
            ));
        }
        recordEventLocked(outcome.event(), preVision);

        if (outcome.winnerSeat().isPresent() || engine.isGameOver()) {
            int winner = outcome.winnerSeat().orElseGet(() -> engine.winnerSeat().orElseThrow());
            recordEventLocked(TurnEvent.publicEvent(
                    engine.realTurn(),
                    winner,
                    TurnEvent.EventType.VICTORY,
                    "Seat " + winner + " won the match"
            ));
            activeSeat.setActiveExecutor(null);
            activeSeat.setLastExecutedLine(null);
            markGameOverLocked(nowMs);
            return;
        }

        if (outcome.turnEnded()) {
            finishTurnAndAdvanceLocked(nowMs);
        }
    }

    private void beginFirstTurnLocked(long nowMs) {
        TurnEvent startEvent = engine.startTurn();
        observePeakStatsLocked();
        recordEventLocked(startEvent);
        if (engine.isGameOver()) {
            markGameOverLocked(nowMs);
            return;
        }
        enterActiveSeatPhaseLocked(nowMs);
    }

    private void finishTurnAndAdvanceLocked(long nowMs) {
        PlayerSeat previousSeat = seats[engine.activeSeatIndex()];
        previousSeat.setActiveExecutor(null);
        previousSeat.setLastExecutedLine(null);
        if (engine.isGameOver()) {
            markGameOverLocked(nowMs);
            return;
        }
        TurnEvent startEvent = engine.startTurn();
        observePeakStatsLocked();
        recordEventLocked(startEvent);
        if (engine.isGameOver()) {
            markGameOverLocked(nowMs);
            return;
        }
        enterActiveSeatPhaseLocked(nowMs);
    }

    private void markGameOverLocked(long nowMs) {
        phase = TurnPhase.GAME_OVER;
        phaseDeadlineEpochMs = null;
        for (PlayerSeat seat : seats) {
            seat.setLastExecutedLine(null);
        }
        if (finishedEpochMs == null) {
            finishedEpochMs = nowMs;
        }
    }

    private void enterActiveSeatPhaseLocked(long nowMs) {
        PlayerSeat activeSeat = seats[engine.activeSeatIndex()];
        if (activeSeat.isBot() || activeSeat.isAutoPlay()) {
            startExecutingActiveSeatLocked(nowMs);
        } else {
            phase = TurnPhase.REVISION;
            phaseDeadlineEpochMs = config.unlimitedTimers()
                    ? null
                    : nowMs + config.planRevSeconds() * 1000L;
        }
    }

    private void startExecutingActiveSeatLocked(long nowMs) {
        int activeIdx = engine.activeSeatIndex();
        PlayerSeat activeSeat = seats[activeIdx];
        maybeAdaptBotPlanLocked(activeIdx, activeSeat);
        activeSeat.setLastExecutedLine(null);
        activeSeat.setActiveExecutor(activeSeat.compiledPlan().newExecutor(
                activeSeat.mutableVariables(),
                engine.contextForSeat(activeIdx),
                config.maxStatementsPerTurn()
        ));
        phase = TurnPhase.EXECUTING;
        phaseDeadlineEpochMs = null;
        lastTickEpochMs = nowMs;
        lastActivityEpochMs = nowMs;
        if (shouldAutoPlayRefreshOwnerActivityLocked()) {
            if (config.maxTurns() == 0) {
                autoPlayTurnsSinceHumanInteraction++;
            }
            if (shouldAutoPlayRefreshOwnerActivityLocked()) {
                ownerLastActivityEpochMs = nowMs;
            }
        }
    }

    private boolean shouldAutoPlayRefreshOwnerActivityLocked() {
        boolean ownerAutoPlay;
        if (mode == GameMode.ONE_PLAYER_BOT) {
            ownerAutoPlay = hasHumanAutoPlayLocked();
        } else {
            ownerAutoPlay = !seats[0].isBot() && seats[0].isJoined() && seats[0].isAutoPlay();
        }
        if (!ownerAutoPlay) {
            return false;
        }
        return config.maxTurns() > 0
                || autoPlayTurnsSinceHumanInteraction < MAX_UNATTENDED_AUTOPLAY_TURNS_WITHOUT_TURN_LIMIT;
    }

    private boolean hasHumanAutoPlayLocked() {
        for (PlayerSeat seat : seats) {
            if (!seat.isBot() && seat.isJoined() && seat.isAutoPlay()) {
                return true;
            }
        }
        return false;
    }

    private void maybeAdaptBotPlanLocked(int activeIdx, PlayerSeat activeSeat) {
        if (!activeSeat.isBot()) {
            return;
        }
        BotDifficulty diff = activeSeat.botDifficulty();
        if (diff != BotDifficulty.HARD && diff != BotDifficulty.EXPERT) {
            return;
        }
        int turn = engine.realTurn();
        if (turn - activeSeat.lastAdaptiveRevisionTurn() < 3) {
            return;
        }
        var botState = engine.player(activeIdx);
        if (botState.isDefeated() || botState.budget() < config.revCost()) {
            return;
        }
        int centerDeposit = engine.territory().regionAt(botState.centerRow(), botState.centerCol()).depositInt();
        BotPersonality target = null;
        if (centerDeposit < config.initCenterDeposit() / 2) {
            target = BotPersonality.FORTRESS;
        } else if (config.initBudget() > 0 && botState.budget() >= Math.max(config.initBudget() * 2, 3_000)) {
            target = BotPersonality.HUNTER;
        }
        if (target == null) {
            return;
        }
        String newSource = BotPlanLibrary.planSource(diff, target);
        if (newSource.equals(activeSeat.planSource())) {
            return;
        }
        if (!engine.spendRevisionCost(activeIdx)) {
            return;
        }
        activeSeat.setPlan(newSource, BotPlanLibrary.planProgram(diff, target));
        activeSeat.setLastAdaptiveRevisionTurn(turn);
        String adaptationMessage = "Bot adapted to " + target.name() + " (paid " + config.revCost() + ")";
        recordEventLocked(Boolean.TRUE.equals(config.fogOfWar())
                ? TurnEvent.privateEvent(turn, activeIdx, TurnEvent.EventType.PLAN_REVISED, adaptationMessage)
                : TurnEvent.publicEvent(turn, activeIdx, TurnEvent.EventType.PLAN_REVISED, adaptationMessage));
    }

    private PlayerSeat requireHumanJoinedSeat(int seatIndex) {
        if (seatIndex < 0 || seatIndex >= seats.length) {
            throw new RoomAccessDeniedException("Invalid seat index: " + seatIndex);
        }
        PlayerSeat seat = seats[seatIndex];
        if (!seat.isJoined() || seat.isBot()) {
            throw new IllegalRoomStateException("Seat " + seatIndex + " cannot perform player actions");
        }
        return seat;
    }

    private boolean allSeatsSubmittedInitialPlan() {
        for (PlayerSeat seat : seats) {
            if (!seat.isJoined() || !seat.hasSubmittedInitialPlan()) {
                return false;
            }
        }
        return true;
    }

    private void resetMatchStatsLocked() {
        for (int i = 0; i < seats.length; i++) {
            int ownedCount = engine.territory().countOwned(i);
            int budget = engine.player(i).budget();
            matchStats[i].reset(ownedCount, budget);
        }
    }

    private void observePeakStatsLocked() {
        for (int i = 0; i < seats.length; i++) {
            int ownedCount = engine.territory().countOwned(i);
            int budget = engine.player(i).budget();
            matchStats[i].observePeaks(ownedCount, budget);
        }
    }

    private MatchStatsSummary matchStatsSummaryLocked() {
        if (phase != TurnPhase.GAME_OVER) {
            return null;
        }
        List<PlayerMatchStatsView> items = new ArrayList<>(seats.length);
        for (int i = 0; i < seats.length; i++) {
            items.add(matchStats[i].toView(i));
        }
        return new MatchStatsSummary(items);
    }

    private List<java.util.Set<HexGrid.Coord>> capturePreActionVisionLocked() {
        if (!(Boolean.TRUE.equals(config.fogOfWar()) || mode == GameMode.TWO_PLAYER_ONLINE)) {
            return null;
        }
        List<java.util.Set<HexGrid.Coord>> pre = new ArrayList<>(seats.length);
        for (int s = 0; s < seats.length; s++) {
            pre.add(engine.cachedVisionSet(s));
        }
        return pre;
    }

    private void recordEventLocked(TurnEvent event) {
        recordEventLocked(event, null);
    }

    private void recordEventLocked(TurnEvent event, List<java.util.Set<HexGrid.Coord>> preVision) {
        if (eventLog.size() >= MAX_EVENT_HISTORY) {
            eventLog.removeFirst();
        }
        long seq = nextEventSeq++;
        boolean[] visibleAtRecord = null;
        if ((Boolean.TRUE.equals(config.fogOfWar()) || mode == GameMode.TWO_PLAYER_ONLINE)
                && !event.ownerOnly()
                && event.positionSensitive()
                && event.row() != null
                && event.col() != null) {
            HexGrid.Coord coord = new HexGrid.Coord(event.row(), event.col());
            visibleAtRecord = new boolean[seats.length];
            for (int s = 0; s < seats.length; s++) {
                boolean visibleBefore = preVision != null && s < preVision.size() && preVision.get(s).contains(coord);
                visibleAtRecord[s] = visibleBefore || engine.cachedVisionSet(s).contains(coord);
            }
        }
        eventLog.addLast(new SequencedEvent(seq, event, visibleAtRecord));
        if (event.type() != TurnEvent.EventType.LOG) {
            if (replayEvents.size() >= MAX_REPLAY_EVENTS) {
                replayTruncated = true;
            } else {
                Integer tileDepositAfter = null;
                Integer tileOwnerAfter = null;
                String tileTypeAfter = null;
                if (event.row() != null && event.col() != null
                        && event.row() >= 0 && event.row() < engine.territory().rows()
                        && event.col() >= 0 && event.col() < engine.territory().cols()) {
                    var region = engine.territory().regionAt(event.row(), event.col());
                    tileDepositAfter = region.depositInt();
                    tileOwnerAfter = region.isOwned() ? region.ownerSeat() : -1;
                    tileTypeAfter = region.isCityCenter()
                            ? "CITY_CENTER"
                            : (region.isOwned() ? "TERRITORY" : "NEUTRAL");
                }
                Integer crewRowAfter = null;
                Integer crewColAfter = null;
                Integer centerRowAfter = null;
                Integer centerColAfter = null;
                if (event.seatIndex() >= 0 && event.seatIndex() < engine.playerCount()) {
                    var ps = engine.player(event.seatIndex());
                    crewRowAfter = ps.crew().row();
                    crewColAfter = ps.crew().col();
                    if (event.type() == TurnEvent.EventType.RELOCATE) {
                        centerRowAfter = ps.centerRow();
                        centerColAfter = ps.centerCol();
                    }
                }
                Boolean ruinClaimed = (event.type() == TurnEvent.EventType.MOVE
                        && event.message() != null
                        && (event.message().contains("Ruin bounty") || event.message().contains("Ancient Ruin")))
                        ? Boolean.TRUE
                        : null;
                replayEvents.add(new com.hexscript.api.dto.TurnEventView(
                        event.turn(),
                        event.seatIndex(),
                        event.type().name(),
                        event.message(),
                        event.row(),
                        event.col(),
                        false,
                        seq,
                        tileDepositAfter,
                        tileOwnerAfter,
                        tileTypeAfter,
                        crewRowAfter,
                        crewColAfter,
                        centerRowAfter,
                        centerColAfter,
                        ruinClaimed
                ));
            }
        }
    }

    public boolean isPublicReplayAccessible() {
        lock.lock();
        try {
            return allowSpectators && !forfeitedByDisconnect;
        } finally {
            lock.unlock();
        }
    }

    public com.hexscript.api.dto.MatchReplayResponse replayAtGameOver(long nowMs) {
        lock.lock();
        try {
            if (phase != TurnPhase.GAME_OVER) {
                throw new IllegalStateException("Replay is only available after GAME_OVER");
            }
            if (forfeitedByDisconnect) {
                throw new IllegalStateException("Replay is unavailable after a disconnect forfeit");
            }
            var finalView = projectLockedForSeat(0, 600_000L, 60_000L, nowMs);
            java.util.Map<Integer, String> plans = new java.util.TreeMap<>();
            plans.put(0, seats[0].planSource());
            plans.put(1, seats[1].planSource());
            long recordedAt = (finishedEpochMs != null && finishedEpochMs > 0L) ? finishedEpochMs : nowMs;
            return new com.hexscript.api.dto.MatchReplayResponse(
                    "HexScriptReplayV1",
                    roomId,
                    mode,
                    config,
                    recordedAt,
                    finalView.winnerSeat(),
                    finalView.winReason(),
                    finalView.players(),
                    initialTiles,
                    List.copyOf(replayEvents),
                    plans,
                    replayTruncated
            );
        } finally {
            lock.unlock();
        }
    }

    private static List<com.hexscript.api.dto.TileView> snapshotUnmaskedTiles(GameEngine engine) {
        var territory = engine.territory();
        List<com.hexscript.api.dto.TileView> snapshot = new ArrayList<>(territory.rows() * territory.cols());
        for (int r = 0; r < territory.rows(); r++) {
            for (int c = 0; c < territory.cols(); c++) {
                var region = territory.regionAt(r, c);
                Integer ownerSeat = region.isOwned() ? region.ownerSeat() : null;
                String visibility = region.isOwnedBy(0) ? "OWNED" : (region.isOwned() ? "ENEMY" : "NEUTRAL");
                String type = region.isCityCenter() ? "CITY_CENTER" : (region.isOwned() ? "TERRITORY" : "NEUTRAL");
                snapshot.add(new com.hexscript.api.dto.TileView(
                        r, c, visibility, ownerSeat, type, region.depositInt(), region.terrain().name()));
            }
        }
        return List.copyOf(snapshot);
    }

    private static PlanProgram compilePlan(String script) {
        try {
            return PlanParser.parse(script);
        } catch (LexicalError e) {
            throw new InvalidPlanException(List.of(new SyntaxDiagnostic(e.line(), e.column(), e.getMessage())));
        } catch (SyntaxError e) {
            throw new InvalidPlanException(List.of(new SyntaxDiagnostic(e.line(), e.column(), e.getMessage())));
        }
    }
}
