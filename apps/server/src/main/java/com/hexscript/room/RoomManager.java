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
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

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
            GameSession candidateSession = new GameSession(
                    candidateId,
                    mode,
                    config,
                    request.resolvedBotDifficulty(),
                    playerName,
                    seatToken,
                    nowMs
            );
            if (sessions.putIfAbsent(candidateId, candidateSession) == null) {
                created = candidateSession;
                roomId = candidateId;
            }
        }

        seatTokens.put(seatToken, new SeatPrincipal(roomId, 0, seatToken));
        if (!sessions.containsKey(roomId)) {
            seatTokens.remove(seatToken);
        }
        return new CreateRoomResponse(roomId, seatToken, 0, created.mode(), created.phase());
    }

    public JoinRoomResponse joinRoom(String roomId, String playerName) {
        return joinRoom(roomId, new JoinRoomRequest(playerName));
    }

    public JoinRoomResponse joinRoom(String roomId, JoinRoomRequest request) {
        String normalizedRoomId = normalizeRoomId(roomId);
        GameSession session = sessions.get(normalizedRoomId);
        if (session == null) {
            throw new RoomNotFoundException("Room not found: " + roomId);
        }
        String resolvedName = request != null ? request.resolvedPlayerName() : "Player 2";
        String seat1Token = generateUniqueSeatToken();
        session.joinSecondPlayer(resolvedName, seat1Token, clock.millis());
        seatTokens.put(seat1Token, new SeatPrincipal(normalizedRoomId, 1, seat1Token));
        if (!sessions.containsKey(normalizedRoomId)) {
            seatTokens.remove(seat1Token);
        }
        return new JoinRoomResponse(normalizedRoomId, seat1Token, 1, session.mode(), session.phase());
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
        for (Map.Entry<String, GameSession> entry : sessions.entrySet()) {
            String roomId = entry.getKey();
            GameSession session = entry.getValue();
            if (session.lastActivityEpochMs() < cutoffEpochMs && sessions.remove(roomId, session)) {
                for (String token : session.seatTokens()) {
                    seatTokens.remove(token);
                }
                evicted++;
            }
        }
        return evicted;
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
