package com.hexscript.room;

import com.hexscript.api.dto.CreateRoomRequest;
import com.hexscript.api.dto.CreateRoomResponse;
import com.hexscript.api.dto.JoinRoomRequest;
import com.hexscript.api.dto.JoinRoomResponse;
import com.hexscript.api.dto.RoomBrowserResponse;
import com.hexscript.api.dto.RoomSummaryItem;
import com.hexscript.api.dto.SpectateRoomRequest;
import com.hexscript.api.dto.SpectateRoomResponse;
import com.hexscript.bot.BotDifficulty;
import com.hexscript.engine.GameConfig;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.security.SecureRandom;
import java.time.Clock;
import java.util.Base64;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Concurrent registry managing active game rooms, capacity enforcement, eviction, and per-seat tokens.
 */
@Service
public class RoomManager {

    private static final Logger log = LoggerFactory.getLogger(RoomManager.class);
    public static final int DEFAULT_MAX_ACTIVE_ROOMS = 3;

    private static final String ROOM_ID_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    private static final int ROOM_ID_LENGTH = 6;
    private static final int SEAT_TOKEN_BYTES = 24;

    public record AuthorizedSession(GameSession session, SeatPrincipal principal) {
    }

    public static final long DEFAULT_PLAYER_DISCONNECT_GRACE_MS = 60_000L;
    public static final long DEFAULT_SPECTATOR_GRACE_MS = 10_000L;
    public static final long DEFAULT_ABANDONED_ROOM_GRACE_MS = 60_000L;

    private final Object roomCreationLock = new Object();
    private final ConcurrentHashMap<String, GameSession> sessions = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, SeatPrincipal> seatTokens = new ConcurrentHashMap<>();
    private final SecureRandom secureRandom = new SecureRandom();
    private final Clock clock;
    private final int maxActiveRooms;
    private final long idleTtlMs;
    private final long finishedTtlMs;
    private final long playerDisconnectGraceMs;
    private final long spectatorGraceMs;
    private final long abandonedRoomGraceMs;
    private volatile Runnable onRoomCreatedListener;
    private volatile java.util.function.BooleanSupplier shuttingDownSupplier = () -> false;

    public void setShuttingDownSupplier(java.util.function.BooleanSupplier shuttingDownSupplier) {
        this.shuttingDownSupplier = shuttingDownSupplier != null ? shuttingDownSupplier : () -> false;
    }
    private volatile RoomBroadcaster roomBroadcaster;

    @Autowired
    public RoomManager(
            @Value("${hexscript.rooms.max-active:" + DEFAULT_MAX_ACTIVE_ROOMS + "}") int maxActiveRooms,
            @Value("${hexscript.scheduler.idle-ttl-ms:" + TurnScheduler.DEFAULT_IDLE_TTL_MS + "}") long idleTtlMs,
            @Value("${hexscript.scheduler.finished-ttl-ms:" + TurnScheduler.DEFAULT_FINISHED_TTL_MS + "}") long finishedTtlMs,
            @Value("${hexscript.scheduler.player-disconnect-grace-ms:" + DEFAULT_PLAYER_DISCONNECT_GRACE_MS + "}") long playerDisconnectGraceMs,
            @Value("${hexscript.scheduler.spectator-grace-ms:" + DEFAULT_SPECTATOR_GRACE_MS + "}") long spectatorGraceMs,
            @Value("${hexscript.scheduler.abandoned-room-grace-ms:" + DEFAULT_ABANDONED_ROOM_GRACE_MS + "}") long abandonedRoomGraceMs
    ) {
        this(Clock.systemUTC(), maxActiveRooms, idleTtlMs, finishedTtlMs,
                playerDisconnectGraceMs, spectatorGraceMs, abandonedRoomGraceMs);
    }

    public RoomManager() {
        this(Clock.systemUTC());
    }

    public RoomManager(Clock clock) {
        this(clock, DEFAULT_MAX_ACTIVE_ROOMS, TurnScheduler.DEFAULT_IDLE_TTL_MS, TurnScheduler.DEFAULT_FINISHED_TTL_MS);
    }

    public RoomManager(Clock clock, int maxActiveRooms) {
        this(clock, maxActiveRooms, TurnScheduler.DEFAULT_IDLE_TTL_MS, TurnScheduler.DEFAULT_FINISHED_TTL_MS);
    }

    public RoomManager(Clock clock, int maxActiveRooms, long idleTtlMs, long finishedTtlMs) {
        this(clock, maxActiveRooms, idleTtlMs, finishedTtlMs,
                DEFAULT_PLAYER_DISCONNECT_GRACE_MS, DEFAULT_SPECTATOR_GRACE_MS, DEFAULT_ABANDONED_ROOM_GRACE_MS);
    }

    public RoomManager(
            Clock clock,
            int maxActiveRooms,
            long idleTtlMs,
            long finishedTtlMs,
            long playerDisconnectGraceMs,
            long spectatorGraceMs,
            long abandonedRoomGraceMs
    ) {
        this.clock = Objects.requireNonNull(clock, "clock must not be null");
        if (maxActiveRooms <= 0) {
            throw new IllegalArgumentException("maxActiveRooms must be positive");
        }
        this.maxActiveRooms = maxActiveRooms;
        this.idleTtlMs = idleTtlMs;
        this.finishedTtlMs = finishedTtlMs;
        this.playerDisconnectGraceMs = playerDisconnectGraceMs;
        this.spectatorGraceMs = spectatorGraceMs;
        this.abandonedRoomGraceMs = abandonedRoomGraceMs;
    }

    public void setOnRoomCreatedListener(Runnable listener) {
        this.onRoomCreatedListener = listener;
    }

    public long idleTtlMs() {
        return idleTtlMs;
    }

    public long finishedTtlMs() {
        return finishedTtlMs;
    }

    public int maxActiveRooms() {
        return maxActiveRooms;
    }

    public boolean isEmpty() {
        return sessions.isEmpty();
    }

    public CreateRoomResponse createRoom(CreateRoomRequest request) {
        return createRoomInternal(request, false);
    }

    private CreateRoomResponse createRoomInternal(CreateRoomRequest request, boolean quickPlayLobby) {
        Objects.requireNonNull(request, "request must not be null");
        if (shuttingDownSupplier.getAsBoolean()) {
            throw new ServerShuttingDownException("Server is restarting; please try again shortly.");
        }
        GameMode mode = request.resolvedMode();
        GameConfig config = request.resolvedConfig();
        String playerName = request.resolvedPlayerName();
        long nowMs = clock.millis();

        List<GameSession> evicted = List.of();
        CreateRoomResponse response;
        try {
            synchronized (roomCreationLock) {
                evicted = collectExpiredRooms(nowMs, idleTtlMs, finishedTtlMs);
                if (sessions.size() >= maxActiveRooms) {
                    log.warn("Room creation rejected: capacity reached ({}/{})", sessions.size(), maxActiveRooms);
                    throw new RoomCapacityException(
                            "Room capacity reached (" + maxActiveRooms + "/" + maxActiveRooms
                                    + "). Join an open room or wait for an inactive room to close.");
                }

                String seatToken = generateUniqueSeatToken();
                GameSession created = null;
                String roomId = null;

                while (created == null) {
                    String candidateId = generateRoomId();
                    GameSession[] holder = new GameSession[1];
                    sessions.computeIfAbsent(candidateId, id -> {
                        GameSession candidateSession = new GameSession(
                                id,
                                mode,
                                config,
                                request.resolvedBotDifficulty(),
                                request.resolvedBotPersonality(),
                                playerName,
                                seatToken,
                                nowMs,
                                request.resolvedAllowSpectators()
                        );
                        if (quickPlayLobby) {
                            candidateSession.markQuickPlayLobby();
                        }
                        seatTokens.put(seatToken, new SeatPrincipal(id, 0, seatToken));
                        holder[0] = candidateSession;
                        return candidateSession;
                    });
                    if (holder[0] != null) {
                        created = holder[0];
                        roomId = candidateId;
                    }
                }

                response = new CreateRoomResponse(roomId, seatToken, 0, created.mode(), created.phase());
                log.info("Room created roomId={} mode={} activeRooms={}", roomId, mode, sessions.size());
                Runnable listener = onRoomCreatedListener;
                if (listener != null) {
                    listener.run();
                }
            }
        } finally {
            notifyExpiredRooms(evicted);
        }
        return response;
    }

    public JoinRoomResponse joinRoom(String roomId, String playerName) {
        return joinRoom(roomId, new JoinRoomRequest(playerName));
    }

    public JoinRoomResponse joinRoom(String roomId, JoinRoomRequest request) {
        if (shuttingDownSupplier.getAsBoolean()) {
            throw new ServerShuttingDownException("Server is restarting; please try again shortly.");
        }
        String normalizedRoomId = normalizeRoomId(roomId);
        String resolvedName = request != null ? request.resolvedPlayerName() : "Player 2";
        String seat1Token = generateUniqueSeatToken();
        long nowMs = clock.millis();
        AtomicReference<JoinRoomResponse> responseRef = new AtomicReference<>();
        AtomicReference<GameSession> evictedRef = new AtomicReference<>();

        sessions.computeIfPresent(normalizedRoomId, (id, session) -> {
            if (session.isJoinExpired(nowMs, idleTtlMs, finishedTtlMs)) {
                for (String token : session.seatTokens()) {
                    seatTokens.remove(token);
                }
                evictedRef.set(session);
                return null;
            }
            session.joinSecondPlayer(resolvedName, seat1Token, nowMs);
            seatTokens.put(seat1Token, new SeatPrincipal(id, 1, seat1Token));
            responseRef.set(new JoinRoomResponse(id, seat1Token, 1, session.mode(), session.phase()));
            return session;
        });

        GameSession evicted = evictedRef.get();
        if (evicted != null) {
            evicted.markClosed();
            RoomBroadcaster broadcaster = this.roomBroadcaster;
            if (broadcaster != null) {
                broadcaster.broadcastRoomClosed(evicted, "ROOM_EXPIRED", "Room expired due to inactivity or completion.");
            }
        }

        JoinRoomResponse response = responseRef.get();
        if (response == null) {
            throw new RoomNotFoundException("Room not found: " + roomId);
        }
        return response;
    }

    public JoinRoomResponse quickPlay(String playerName) {
        if (shuttingDownSupplier.getAsBoolean()) {
            throw new ServerShuttingDownException("Server is restarting; please try again shortly.");
        }
        String resolvedName = (playerName == null || playerName.isBlank()) ? "Quick Player" : playerName.trim();
        List<GameSession> evicted = List.of();
        try {
            synchronized (roomCreationLock) {
                evicted = collectExpiredRooms(clock.millis(), idleTtlMs, finishedTtlMs);
                for (GameSession session : sessions.values()) {
                    if (session.mode() == GameMode.TWO_PLAYER_ONLINE
                            && session.phase() == TurnPhase.LOBBY
                            && session.isQuickPlayLobby()
                            && !session.summaryView().allowSpectators()) {
                        try {
                            return joinRoom(session.roomId(), resolvedName);
                        } catch (RoomJoinException | RoomNotFoundException | IllegalRoomStateException | IllegalStateException ignored) {
                            // Raced with another joiner or room closed/evicted; continue searching or create new room.
                        }
                    }
                }
                GameConfig defaults = GameConfig.defaults(false);
                GameConfig quickPlayConfig = new GameConfig(
                        defaults.rows(),
                        defaults.cols(),
                        defaults.initPlanSeconds(),
                        defaults.planRevSeconds(),
                        defaults.initBudget(),
                        defaults.initCenterDeposit(),
                        defaults.revCost(),
                        defaults.maxDeposit(),
                        defaults.interestPct(),
                        false,
                        defaults.maxStatementsPerTurn(),
                        defaults.minSpawnDistance(),
                        defaults.maxTurns(),
                        true,
                        true,
                        55,
                        10,
                        10
                );
                CreateRoomResponse created = createRoomInternal(new CreateRoomRequest(
                        GameMode.TWO_PLAYER_ONLINE,
                        resolvedName,
                        null,
                        quickPlayConfig,
                        false,
                        false,
                        null
                ), true);
                return new JoinRoomResponse(
                        created.roomId(),
                        created.seatToken(),
                        created.seatIndex(),
                        created.mode(),
                        created.phase()
                );
            }
        } finally {
            notifyExpiredRooms(evicted);
        }
    }

    public com.hexscript.api.dto.MatchReplayResponse getReplay(String roomId) {
        return getReplay(roomId, null);
    }

    public com.hexscript.api.dto.MatchReplayResponse getReplay(String roomId, String seatToken) {
        GameSession session = findSession(roomId)
                .orElseThrow(() -> new RoomNotFoundException("Room not found: " + roomId));
        if (seatToken != null && !seatToken.isBlank()) {
            SeatPrincipal principal = resolveSeat(seatToken)
                    .filter(p -> p.roomId().equals(session.roomId()))
                    .orElseThrow(() -> session.isForfeitedSeatToken(seatToken)
                            ? new RoomAccessDeniedException("DISCONNECT_FORFEITED",
                                    "You forfeited this match due to disconnect timeout.")
                            : new RoomAccessDeniedException("Invalid or unauthorized seat token for replay"));
            if (principal.roomId().equals(session.roomId())) {
                return replayAtGameOverOrConflict(session);
            }
        }
        if (!session.isPublicReplayAccessible()) {
            throw new RoomAccessDeniedException("Replay requires a valid seat token for this room");
        }
        return replayAtGameOverOrConflict(session);
    }

    private com.hexscript.api.dto.MatchReplayResponse replayAtGameOverOrConflict(GameSession session) {
        try {
            return session.replayAtGameOver(clock.millis());
        } catch (IllegalStateException ex) {
            throw new IllegalRoomStateException("REPLAY_NOT_READY", ex.getMessage());
        }
    }

    public GameSession convertLobbyToBot(String roomId, String seatToken, BotDifficulty difficulty) {
        return convertLobbyToBotAuthorized(roomId, seatToken, difficulty).session();
    }

    public AuthorizedSession convertLobbyToBotAuthorized(String roomId, String seatToken, BotDifficulty difficulty) {
        AuthorizedSession auth = getAuthorizedSession(roomId, seatToken);
        auth.session().convertToBot(auth.principal().seatIndex(), difficulty, clock.millis());
        return auth;
    }

    public GameSession continueVsBot(String roomId, String seatToken, BotDifficulty difficulty) {
        return continueVsBotAuthorized(roomId, seatToken, difficulty).session();
    }

    public AuthorizedSession continueVsBotAuthorized(String roomId, String seatToken, BotDifficulty difficulty) {
        AuthorizedSession auth = getAuthorizedSession(roomId, seatToken);
        auth.session().continueVsBot(auth.principal().seatIndex(), difficulty, clock.millis());
        return auth;
    }

    public boolean onPrincipalConnected(SeatPrincipal principal, long nowMs) {
        if (principal == null) {
            return false;
        }
        GameSession session = sessions.get(principal.roomId());
        if (session == null) {
            return false;
        }
        return session.markSeatConnected(principal.seatIndex(), principal.seatToken(), nowMs);
    }

    public boolean onPrincipalDisconnected(SeatPrincipal principal, long nowMs) {
        if (principal == null) {
            return false;
        }
        GameSession session = sessions.get(principal.roomId());
        if (session == null) {
            return false;
        }
        return session.markSeatDisconnected(
                principal.seatIndex(),
                principal.seatToken(),
                nowMs,
                playerDisconnectGraceMs,
                spectatorGraceMs,
                abandonedRoomGraceMs
        );
    }

    public boolean processRoomPresence(GameSession session, long nowMs) {
        if (session == null) {
            return false;
        }
        GameSession.PresenceOutcome outcome = session.processPresenceAndTimeouts(nowMs, finishedTtlMs, spectatorGraceMs);
        RoomBroadcaster rb = roomBroadcaster;
        for (String revokedToken : outcome.revokedTokens()) {
            seatTokens.remove(revokedToken);
            if (rb != null) {
                rb.clearPrincipalBaseline(session.roomId(), revokedToken);
            }
        }
        return outcome.stateChanged();
    }

    public AuthorizedSession rematchRoom(String roomId, String seatToken) {
        if (shuttingDownSupplier.getAsBoolean()) {
            throw new ServerShuttingDownException("Server is restarting; please try again shortly.");
        }
        AuthorizedSession auth = getAuthorizedSession(roomId, seatToken);
        auth.session().rematch(auth.principal().seatIndex(), clock.millis());
        return auth;
    }

    public AuthorizedSession resignRoom(String roomId, String seatToken) {
        AuthorizedSession auth = getAuthorizedSession(roomId, seatToken);
        auth.session().resign(auth.principal().seatIndex(), clock.millis());
        return auth;
    }

    public SpectateRoomResponse spectateRoom(String roomId, String viewerName) {
        return spectateRoom(roomId, new SpectateRoomRequest(viewerName));
    }

    public SpectateRoomResponse spectateRoom(String roomId, SpectateRoomRequest request) {
        if (shuttingDownSupplier.getAsBoolean()) {
            throw new ServerShuttingDownException("Server is restarting; please try again shortly.");
        }
        String normalizedRoomId = normalizeRoomId(roomId);
        String resolvedViewerName = request != null ? request.resolvedViewerName() : "Spectator";
        String spectatorToken = generateUniqueSeatToken();
        long nowMs = clock.millis();
        AtomicReference<SpectateRoomResponse> responseRef = new AtomicReference<>();
        AtomicReference<GameSession> evictedRef = new AtomicReference<>();

        sessions.computeIfPresent(normalizedRoomId, (id, session) -> {
            if (session.isEvictable(nowMs, idleTtlMs, finishedTtlMs)) {
                for (String token : session.seatTokens()) {
                    seatTokens.remove(token);
                }
                evictedRef.set(session);
                return null;
            }
            SpectateRoomResponse response = session.addSpectator(spectatorToken, resolvedViewerName, nowMs);
            seatTokens.put(spectatorToken, new SeatPrincipal(id, SeatPrincipal.SPECTATOR_SEAT, spectatorToken));
            responseRef.set(response);
            return session;
        });

        GameSession evicted = evictedRef.get();
        if (evicted != null) {
            evicted.markClosed();
            RoomBroadcaster broadcaster = this.roomBroadcaster;
            if (broadcaster != null) {
                broadcaster.broadcastRoomClosed(evicted, "ROOM_EXPIRED", "Room expired due to inactivity or completion.");
            }
        }

        SpectateRoomResponse response = responseRef.get();
        if (response == null) {
            throw new RoomNotFoundException("Room not found: " + roomId);
        }
        return response;
    }

    public void leaveSpectate(String roomId, String seatToken) {
        AuthorizedSession auth = getAuthorizedSession(roomId, seatToken);
        if (!auth.principal().isSpectator()) {
            throw new RoomAccessDeniedException("Only spectators can leave spectate mode");
        }
        auth.session().removeSpectator(seatToken);
        seatTokens.remove(seatToken);
    }

    public Optional<SeatPrincipal> resolveSeat(String seatToken) {
        if (seatToken == null || seatToken.isBlank()) {
            return Optional.empty();
        }
        SeatPrincipal principal = seatTokens.get(seatToken);
        if (principal == null) {
            return Optional.empty();
        }
        if (!sessions.containsKey(principal.roomId())) {
            seatTokens.remove(seatToken, principal);
            return Optional.empty();
        }
        return Optional.of(principal);
    }

    public boolean isForfeitedSeatToken(String seatToken) {
        if (seatToken == null || seatToken.isBlank()) {
            return false;
        }
        for (GameSession session : sessions.values()) {
            if (session.isForfeitedSeatToken(seatToken)) {
                return true;
            }
        }
        return false;
    }

    public AuthorizedSession getAuthorizedSession(String roomId, String seatToken) {
        String normalizedRoomId = normalizeRoomId(roomId);
        GameSession session = sessions.get(normalizedRoomId);
        if (session == null) {
            throw new RoomNotFoundException("Room not found: " + roomId);
        }
        SeatPrincipal principal = resolveSeat(seatToken)
                .filter(p -> p.roomId().equals(normalizedRoomId))
                .orElseThrow(() -> session.isForfeitedSeatToken(seatToken)
                        ? new RoomAccessDeniedException("DISCONNECT_FORFEITED",
                                "You forfeited this match due to disconnect timeout.")
                        : new RoomAccessDeniedException(
                                "Invalid or unauthorized seat token for room " + normalizedRoomId));
        return new AuthorizedSession(session, principal);
    }

    public Optional<GameSession> findSession(String roomId) {
        if (roomId == null || roomId.isBlank()) {
            return Optional.empty();
        }
        return Optional.ofNullable(sessions.get(normalizeRoomId(roomId)));
    }

    public Collection<GameSession> activeSessions() {
        return List.copyOf(sessions.values());
    }

    public RoomBrowserResponse listRoomSummaries() {
        long nowMs = clock.millis();
        evictExpiredRooms(nowMs);
        List<RoomSummaryItem> rooms = sessions.values().stream()
                .map(s -> s.summaryView(idleTtlMs, finishedTtlMs, nowMs))
                .sorted(Comparator
                        .comparingInt((RoomSummaryItem item) -> phaseSortOrder(item.phase()))
                        .thenComparing(Comparator.comparingLong(RoomSummaryItem::lastActivityEpochMs).reversed())
                        .thenComparing(RoomSummaryItem::roomId))
                .toList();
        return new RoomBrowserResponse(rooms.size(), maxActiveRooms, rooms, nowMs);
    }

    public void setRoomBroadcaster(RoomBroadcaster roomBroadcaster) {
        this.roomBroadcaster = roomBroadcaster;
        if (roomBroadcaster != null) {
            roomBroadcaster.configureLifecycle(idleTtlMs, finishedTtlMs, clock);
        }
    }

    public com.hexscript.api.dto.RoomViewResponse projectSession(AuthorizedSession auth) {
        Objects.requireNonNull(auth, "auth must not be null");
        return auth.session().viewForSeat(auth.principal().seatIndex(), idleTtlMs, finishedTtlMs, clock.millis());
    }

    public void closeRoom(String roomId, String seatToken) {
        AuthorizedSession auth = getAuthorizedSession(roomId, seatToken);
        boolean isSoleHumanInBotMode = auth.session().mode() == GameMode.ONE_PLAYER_BOT
                && auth.session().isHumanParticipant(auth.principal().seatIndex());
        if (auth.principal().seatIndex() != 0 && !isSoleHumanInBotMode) {
            throw new RoomAccessDeniedException("Only the room owner can close this room.");
        }
        String targetRoomId = auth.session().roomId();
        GameSession removed;
        synchronized (roomCreationLock) {
            removed = sessions.remove(targetRoomId);
            if (removed != null) {
                for (String token : removed.seatTokens()) {
                    seatTokens.remove(token);
                }
            }
        }
        if (removed != null) {
            removed.markClosed();
            log.info("Room closed by host roomId={} activeRooms={}", targetRoomId, sessions.size());
            RoomBroadcaster broadcaster = this.roomBroadcaster;
            if (broadcaster != null) {
                broadcaster.broadcastRoomClosed(removed, "ROOM_CLOSED", "Room closed by host.");
            }
        }
    }

    public int evictExpiredRooms(long nowMs) {
        return evictExpiredRooms(nowMs, idleTtlMs, finishedTtlMs);
    }

    public int evictExpiredRooms(long nowMs, long customIdleTtlMs, long customFinishedTtlMs) {
        List<GameSession> evictedSessions = collectExpiredRooms(nowMs, customIdleTtlMs, customFinishedTtlMs);
        notifyExpiredRooms(evictedSessions);
        return evictedSessions.size();
    }

    private List<GameSession> collectExpiredRooms(long nowMs, long customIdleTtlMs, long customFinishedTtlMs) {
        List<GameSession> evictedSessions = new java.util.ArrayList<>();
        for (String roomId : sessions.keySet()) {
            sessions.computeIfPresent(roomId, (id, session) -> {
                if (session.isEvictable(nowMs, customIdleTtlMs, customFinishedTtlMs)) {
                    for (String token : session.seatTokens()) {
                        seatTokens.remove(token);
                    }
                    evictedSessions.add(session);
                    return null;
                }
                return session;
            });
        }
        if (!evictedSessions.isEmpty()) {
            log.info("Evicted {} expired rooms; activeRooms={}", evictedSessions.size(), sessions.size());
        }
        return evictedSessions;
    }

    private void notifyExpiredRooms(List<GameSession> evictedSessions) {
        if (evictedSessions == null || evictedSessions.isEmpty()) {
            return;
        }
        RoomBroadcaster broadcaster = this.roomBroadcaster;
        for (GameSession removed : evictedSessions) {
            removed.markClosed();
            if (broadcaster != null) {
                broadcaster.broadcastRoomClosed(removed, "ROOM_EXPIRED", "Room expired due to inactivity or completion.");
            }
        }
    }

    public int evictIdleRooms(long cutoffEpochMs) {
        List<GameSession> evictedSessions = new java.util.ArrayList<>();
        for (String roomId : sessions.keySet()) {
            sessions.computeIfPresent(roomId, (id, session) -> {
                if (session.ownerLastActivityEpochMs() < cutoffEpochMs) {
                    for (String token : session.seatTokens()) {
                        seatTokens.remove(token);
                    }
                    evictedSessions.add(session);
                    return null;
                }
                return session;
            });
        }
        RoomBroadcaster broadcaster = this.roomBroadcaster;
        if (broadcaster != null) {
            for (GameSession removed : evictedSessions) {
                removed.markClosed();
                broadcaster.broadcastRoomClosed(removed, "IDLE_TIMEOUT", "Room closed due to inactivity.");
            }
        }
        return evictedSessions.size();
    }

    void registerSessionForTest(GameSession session) {
        sessions.put(session.roomId(), session);
        for (SeatPrincipal principal : session.humanPrincipals()) {
            seatTokens.put(principal.seatToken(), principal);
        }
    }

    private static int phaseSortOrder(TurnPhase phase) {
        return switch (phase) {
            case LOBBY -> 0;
            case INIT_PLANNING, REVISION, EXECUTING -> 1;
            case GAME_OVER -> 2;
        };
    }

    int seatTokenCount() {
        return seatTokens.size();
    }

    private String generateRoomId() {
        char[] chars = new char[ROOM_ID_LENGTH];
        for (int i = 0; i < ROOM_ID_LENGTH; i++) {
            chars[i] = ROOM_ID_ALPHABET.charAt(secureRandom.nextInt(ROOM_ID_ALPHABET.length()));
        }
        return new String(chars);
    }

    private String generateUniqueSeatToken() {
        byte[] bytes = new byte[SEAT_TOKEN_BYTES];
        while (true) {
            secureRandom.nextBytes(bytes);
            String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
            if (!seatTokens.containsKey(token)) {
                return token;
            }
        }
    }

    private static String normalizeRoomId(String roomId) {
        return roomId == null ? "" : roomId.trim().toUpperCase(Locale.ROOT);
    }
}
