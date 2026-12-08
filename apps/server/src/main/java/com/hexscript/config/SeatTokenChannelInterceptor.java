package com.hexscript.config;

import com.hexscript.room.RoomAccessDeniedException;
import com.hexscript.room.RoomManager;
import com.hexscript.room.SeatPrincipal;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Authenticates STOMP {@code CONNECT} frames via {@code X-Seat-Token} and isolates room destinations.
 */
@Component
public class SeatTokenChannelInterceptor implements ChannelInterceptor {

    private static final Logger log = LoggerFactory.getLogger(SeatTokenChannelInterceptor.class);
    public static final String SEAT_TOKEN_HEADER = "X-Seat-Token";

    private static final String USER_QUEUE_STATE = "/user/queue/state";
    private static final String USER_QUEUE_ERRORS = "/user/queue/errors";
    private static final String USER_QUEUE_EMOTES = "/user/queue/emotes";
    private static final String TOPIC_ROOMS_PREFIX = "/topic/rooms/";
    private static final String APP_ROOMS_PREFIX = "/app/rooms/";
    private static final long SEND_RATE_WINDOW_MS = 10_000L;
    private static final int MAX_SEND_FRAMES_PER_WINDOW = 60;
    private static final int MAX_SEND_RATE_BUCKETS = 4_096;
    static final int MAX_SUBSCRIPTIONS_PER_SESSION = 8;
    private static final int MAX_TRACKED_SESSIONS = 1_024;

    private record SendRateWindow(long windowStartMs, int count) {
    }

    private static final class TrackedSessionSubscriptions {
        final java.util.Set<String> ids = ConcurrentHashMap.newKeySet();
        volatile long lastAccessMs;

        TrackedSessionSubscriptions(long lastAccessMs) {
            this.lastAccessMs = lastAccessMs;
        }
    }

    private final RoomManager roomManager;
    private final Clock clock;
    private final OperationalMetrics metrics;
    private final Object sendRateEvictionLock = new Object();
    private final Object subscriptionEvictionLock = new Object();
    private final ConcurrentHashMap<String, SendRateWindow> sendRateBuckets = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, TrackedSessionSubscriptions> sessionSubscriptions = new ConcurrentHashMap<>();

    @Autowired
    public SeatTokenChannelInterceptor(
            RoomManager roomManager,
            @Autowired(required = false) OperationalMetrics metrics
    ) {
        this(roomManager, Clock.systemUTC(), metrics);
    }

    public SeatTokenChannelInterceptor(RoomManager roomManager) {
        this(roomManager, Clock.systemUTC(), null);
    }

    public SeatTokenChannelInterceptor(RoomManager roomManager, Clock clock) {
        this(roomManager, clock, null);
    }

    public SeatTokenChannelInterceptor(RoomManager roomManager, Clock clock, OperationalMetrics metrics) {
        this.roomManager = Objects.requireNonNull(roomManager, "roomManager must not be null");
        this.clock = Objects.requireNonNull(clock, "clock must not be null");
        this.metrics = metrics;
    }

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (accessor == null || accessor.getCommand() == null) {
            return message;
        }

        return switch (accessor.getCommand()) {
            case CONNECT, STOMP -> authenticateConnect(message, accessor);
            case SUBSCRIBE -> {
                authorizeSubscribe(accessor);
                yield message;
            }
            case UNSUBSCRIBE -> {
                handleUnsubscribe(accessor);
                yield message;
            }
            case DISCONNECT -> {
                clearSession(accessor.getSessionId());
                yield message;
            }
            case SEND -> {
                authorizeSend(accessor);
                yield message;
            }
            default -> message;
        };
    }

    private Message<?> authenticateConnect(Message<?> message, StompHeaderAccessor accessor) {
        String token = extractSeatToken(accessor);
        SeatPrincipal principal = roomManager.resolveSeat(token)
                .orElseThrow(() -> roomManager.isForfeitedSeatToken(token)
                        ? new RoomAccessDeniedException("DISCONNECT_FORFEITED",
                                "DISCONNECT_FORFEITED: You forfeited this match due to disconnect timeout.")
                        : new RoomAccessDeniedException("Missing or invalid X-Seat-Token"));

        if (accessor.isMutable()) {
            accessor.setUser(principal);
            return message;
        }
        StompHeaderAccessor mutable = StompHeaderAccessor.wrap(message);
        mutable.setUser(principal);
        return MessageBuilder.createMessage(message.getPayload(), mutable.getMessageHeaders());
    }

    private void authorizeSubscribe(StompHeaderAccessor accessor) {
        SeatPrincipal principal = requireActiveSeatPrincipal(accessor);
        String destination = accessor.getDestination();
        if (destination == null || destination.isBlank()) {
            throw new RoomAccessDeniedException("Missing STOMP subscription destination");
        }
        boolean allowedDestination = USER_QUEUE_STATE.equals(destination)
                || USER_QUEUE_ERRORS.equals(destination)
                || USER_QUEUE_EMOTES.equals(destination);
        if (!allowedDestination && destination.startsWith(TOPIC_ROOMS_PREFIX)) {
            String targetRoomId = extractRoomIdSegment(destination, TOPIC_ROOMS_PREFIX);
            allowedDestination = !targetRoomId.isEmpty() && targetRoomId.equals(principal.roomId());
        }
        if (!allowedDestination) {
            throw new RoomAccessDeniedException("Unauthorized STOMP subscription destination: " + LogSanitizer.sanitize(destination));
        }
        enforcePreDeserializationSendRateLimit(principal.seatToken(), principal.roomId());
        String sessionId = accessor.getSessionId();
        if (sessionId != null && !sessionId.isBlank()) {
            long nowMs = clock.millis();
            String subId = accessor.getSubscriptionId();
            String trackedId = (subId != null && !subId.isBlank()) ? subId : destination;
            if (sessionSubscriptions.size() >= MAX_TRACKED_SESSIONS && !sessionSubscriptions.containsKey(sessionId)) {
                evictOldestTrackedSessions();
            }
            boolean[] capExceeded = new boolean[1];
            sessionSubscriptions.compute(sessionId, (id, existing) -> {
                TrackedSessionSubscriptions tracked = existing != null ? existing : new TrackedSessionSubscriptions(nowMs);
                tracked.lastAccessMs = nowMs;
                if (!tracked.ids.contains(trackedId) && tracked.ids.size() >= MAX_SUBSCRIPTIONS_PER_SESSION) {
                    capExceeded[0] = true;
                    return tracked;
                }
                tracked.ids.add(trackedId);
                return tracked;
            });
            if (capExceeded[0]) {
                throw new RoomAccessDeniedException("Maximum STOMP subscriptions per session exceeded");
            }
        }
    }

    private void evictOldestTrackedSessions() {
        synchronized (subscriptionEvictionLock) {
            if (sessionSubscriptions.size() < MAX_TRACKED_SESSIONS) {
                return;
            }
            int toEvict = Math.max(1, sessionSubscriptions.size() - MAX_TRACKED_SESSIONS + Math.max(1, MAX_TRACKED_SESSIONS / 10));
            record SessionAge(String sessionId, long lastAccessMs) {}
            sessionSubscriptions.entrySet().stream()
                    .map(e -> new SessionAge(e.getKey(), e.getValue().lastAccessMs))
                    .sorted(java.util.Comparator.comparingLong(SessionAge::lastAccessMs))
                    .limit(toEvict)
                    .map(SessionAge::sessionId)
                    .toList()
                    .forEach(sessionSubscriptions::remove);
        }
    }

    private void handleUnsubscribe(StompHeaderAccessor accessor) {
        String sessionId = accessor.getSessionId();
        String subId = accessor.getSubscriptionId();
        if (sessionId == null || sessionId.isBlank() || subId == null || subId.isBlank()) {
            return;
        }
        sessionSubscriptions.computeIfPresent(sessionId, (id, tracked) -> {
            tracked.ids.remove(subId);
            return tracked.ids.isEmpty() ? null : tracked;
        });
    }

    public void clearSession(String sessionId) {
        if (sessionId != null && !sessionId.isBlank()) {
            sessionSubscriptions.remove(sessionId);
        }
    }

    private void authorizeSend(StompHeaderAccessor accessor) {
        SeatPrincipal principal = requireActiveSeatPrincipal(accessor);
        String destination = accessor.getDestination();
        String safeDest = LogSanitizer.sanitize(destination);
        if (destination == null || !destination.startsWith(APP_ROOMS_PREFIX)) {
            log.warn("Rejected STOMP SEND to unauthorized destination={}", safeDest);
            throw new RoomAccessDeniedException("Unauthorized STOMP send destination: " + safeDest);
        }
        String rest = destination.substring(APP_ROOMS_PREFIX.length());
        int slashIdx = rest.indexOf('/');
        String rawRoomId = (slashIdx >= 0 ? rest.substring(0, slashIdx) : rest).trim();
        if (!isAsciiRoomIdSegment(rawRoomId)) {
            log.warn("Rejected STOMP SEND with invalid room segment destination={}", safeDest);
            throw new RoomAccessDeniedException("Seat token is not authorized for room destination: " + safeDest);
        }
        String targetRoomId = rawRoomId.toUpperCase(Locale.ROOT);
        if (!targetRoomId.equals(principal.roomId())) {
            log.warn("Rejected STOMP SEND for mismatched room destination={} principalRoom={}", safeDest, principal.roomId());
            throw new RoomAccessDeniedException("Seat token is not authorized for room destination: " + safeDest);
        }
        if (principal.isSpectator()) {
            String suffix = slashIdx >= 0 ? rest.substring(slashIdx) : "";
            if (!"/sync".equals(suffix)) {
                log.warn("Rejected spectator STOMP SEND to non-sync destination={}", safeDest);
                throw new RoomAccessDeniedException(
                        "Spectator token cannot send commands to destination: " + safeDest);
            }
        }
        enforcePreDeserializationSendRateLimit(principal.seatToken(), principal.roomId());
    }

    private static boolean isAsciiRoomIdSegment(String segment) {
        if (segment.isEmpty() || segment.length() > 16) {
            return false;
        }
        for (int i = 0; i < segment.length(); i++) {
            char ch = segment.charAt(i);
            boolean alnum = (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9');
            if (!alnum) {
                return false;
            }
        }
        return true;
    }

    private void enforcePreDeserializationSendRateLimit(String seatToken, String roomId) {
        long nowMs = clock.millis();
        if (sendRateBuckets.size() >= MAX_SEND_RATE_BUCKETS) {
            synchronized (sendRateEvictionLock) {
                if (sendRateBuckets.size() >= MAX_SEND_RATE_BUCKETS) {
                    sendRateBuckets.entrySet().removeIf(e -> nowMs - e.getValue().windowStartMs() >= SEND_RATE_WINDOW_MS * 2);
                    if (sendRateBuckets.size() >= MAX_SEND_RATE_BUCKETS && !sendRateBuckets.containsKey(seatToken)) {
                        int toEvict = Math.max(1, sendRateBuckets.size() - MAX_SEND_RATE_BUCKETS + Math.max(1, MAX_SEND_RATE_BUCKETS / 10));
                        record BucketAge(String key, long windowStartMs) {}
                        sendRateBuckets.entrySet().stream()
                                .map(e -> new BucketAge(e.getKey(), e.getValue().windowStartMs()))
                                .sorted(java.util.Comparator.comparingLong(BucketAge::windowStartMs))
                                .limit(toEvict)
                                .map(BucketAge::key)
                                .toList()
                                .forEach(sendRateBuckets::remove);
                    }
                }
            }
        }
        boolean[] allowed = new boolean[1];
        sendRateBuckets.compute(seatToken, (token, existing) -> {
            if (existing == null || nowMs - existing.windowStartMs() >= SEND_RATE_WINDOW_MS) {
                allowed[0] = true;
                return new SendRateWindow(nowMs, 1);
            }
            if (existing.count() >= MAX_SEND_FRAMES_PER_WINDOW) {
                allowed[0] = false;
                return existing;
            }
            allowed[0] = true;
            return new SendRateWindow(existing.windowStartMs(), existing.count() + 1);
        });
        if (!allowed[0]) {
            if (metrics != null) {
                metrics.recordStompRateLimitRejection();
            }
            log.warn("STOMP send rate limit exceeded for room={}", roomId);
            throw new RoomAccessDeniedException("RATE_LIMITED", "STOMP send rate limit exceeded; please slow down.");
        }
    }

    private SeatPrincipal requireActiveSeatPrincipal(StompHeaderAccessor accessor) {
        SeatPrincipal principal = requireSeatPrincipal(accessor);
        if (roomManager.resolveSeat(principal.seatToken()).isEmpty()) {
            if (roomManager.isForfeitedSeatToken(principal.seatToken())) {
                throw new RoomAccessDeniedException("DISCONNECT_FORFEITED",
                        "DISCONNECT_FORFEITED: You forfeited this match due to disconnect timeout.");
            }
            throw new RoomAccessDeniedException("STOMP seat token has been revoked or room closed");
        }
        return principal;
    }

    private static SeatPrincipal requireSeatPrincipal(StompHeaderAccessor accessor) {
        if (accessor.getUser() instanceof SeatPrincipal principal) {
            return principal;
        }
        throw new RoomAccessDeniedException("STOMP session is not authenticated with a valid seat token");
    }

    private static String extractSeatToken(StompHeaderAccessor accessor) {
        String direct = accessor.getFirstNativeHeader(SEAT_TOKEN_HEADER);
        if (direct != null) {
            return direct;
        }
        for (Map.Entry<String, List<String>> entry : accessor.toNativeHeaderMap().entrySet()) {
            if (SEAT_TOKEN_HEADER.equalsIgnoreCase(entry.getKey())
                    && entry.getValue() != null
                    && !entry.getValue().isEmpty()) {
                return entry.getValue().get(0);
            }
        }
        return null;
    }

    private static String extractRoomIdSegment(String destination, String prefix) {
        String rest = destination.substring(prefix.length());
        int slashIdx = rest.indexOf('/');
        String segment = slashIdx >= 0 ? rest.substring(0, slashIdx) : rest;
        return segment.trim().toUpperCase(Locale.ROOT);
    }
}
