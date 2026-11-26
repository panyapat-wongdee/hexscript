package com.hexscript.room;

import com.hexscript.api.dto.CreateRoomRequest;
import com.hexscript.api.dto.CreateRoomResponse;
import com.hexscript.api.dto.JoinRoomRequest;
import com.hexscript.api.dto.JoinRoomResponse;
import com.hexscript.engine.GameConfig;
import org.springframework.stereotype.Service;

import java.security.SecureRandom;
import java.time.Clock;
import java.util.Base64;
import java.util.Collection;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Concurrent registry managing active game rooms and cryptographic per-seat authorization tokens.
 */
@Service
public class RoomManager {

    private static final String ROOM_ID_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    private static final int ROOM_ID_LENGTH = 6;
    private static final int SEAT_TOKEN_BYTES = 24;

    public record AuthorizedSession(GameSession session, SeatPrincipal principal) {
    }

    private final ConcurrentHashMap<String, GameSession> sessions = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, SeatPrincipal> seatTokens = new ConcurrentHashMap<>();
    private final SecureRandom secureRandom = new SecureRandom();
    private final Clock clock;

    public RoomManager() {
        this(Clock.systemUTC());
    }

    public RoomManager(Clock clock) {
        this.clock = Objects.requireNonNull(clock, "clock must not be null");
    }

    public CreateRoomResponse createRoom(CreateRoomRequest request) {
        Objects.requireNonNull(request, "request must not be null");
        GameMode mode = request.resolvedMode();
        GameConfig config = request.resolvedConfig();
        String playerName = request.resolvedPlayerName();
        long nowMs = clock.millis();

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
                        playerName,
                        seatToken,
                        nowMs
                );
                seatTokens.put(seatToken, new SeatPrincipal(id, 0, seatToken));
                holder[0] = candidateSession;
                return candidateSession;
            });
            if (holder[0] != null) {
                created = holder[0];
                roomId = candidateId;
            }
        }

        return new CreateRoomResponse(roomId, seatToken, 0, created.mode(), created.phase());
    }

    public JoinRoomResponse joinRoom(String roomId, String playerName) {
        return joinRoom(roomId, new JoinRoomRequest(playerName));
    }

    public JoinRoomResponse joinRoom(String roomId, JoinRoomRequest request) {
        String normalizedRoomId = normalizeRoomId(roomId);
        String resolvedName = request != null ? request.resolvedPlayerName() : "Player 2";
        String seat1Token = generateUniqueSeatToken();
        AtomicReference<JoinRoomResponse> responseRef = new AtomicReference<>();

        sessions.computeIfPresent(normalizedRoomId, (id, session) -> {
            session.joinSecondPlayer(resolvedName, seat1Token, clock.millis());
            seatTokens.put(seat1Token, new SeatPrincipal(id, 1, seat1Token));
            responseRef.set(new JoinRoomResponse(id, seat1Token, 1, session.mode(), session.phase()));
            return session;
        });

        JoinRoomResponse response = responseRef.get();
        if (response == null) {
            throw new RoomNotFoundException("Room not found: " + roomId);
        }
        return response;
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

    public AuthorizedSession getAuthorizedSession(String roomId, String seatToken) {
        String normalizedRoomId = normalizeRoomId(roomId);
        GameSession session = sessions.get(normalizedRoomId);
        if (session == null) {
            throw new RoomNotFoundException("Room not found: " + roomId);
        }
        SeatPrincipal principal = resolveSeat(seatToken)
                .filter(p -> p.roomId().equals(normalizedRoomId))
                .orElseThrow(() -> new RoomAccessDeniedException(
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

    public int evictIdleRooms(long cutoffEpochMs) {
        int evicted = 0;
        for (String roomId : sessions.keySet()) {
            boolean[] removed = new boolean[1];
            sessions.computeIfPresent(roomId, (id, session) -> {
                if (session.lastActivityEpochMs() < cutoffEpochMs) {
                    for (String token : session.seatTokens()) {
                        seatTokens.remove(token);
                    }
                    removed[0] = true;
                    return null;
                }
                return session;
            });
            if (removed[0]) {
                evicted++;
            }
        }
        return evicted;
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
