package com.hexscript.api;

import com.hexscript.api.dto.ApiErrorResponse;
import com.hexscript.api.dto.AutoPlayRequest;
import com.hexscript.api.dto.EmoteEvent;
import com.hexscript.api.dto.EmoteRequest;
import com.hexscript.api.dto.PlanSubmitRequest;
import com.hexscript.api.dto.PlaybackRequest;
import com.hexscript.api.dto.SyntaxCheckResponse;
import com.hexscript.room.IllegalRoomStateException;
import com.hexscript.room.InvalidPlanException;
import com.hexscript.room.RoomAccessDeniedException;
import com.hexscript.room.RoomBroadcaster;
import com.hexscript.room.RoomJoinException;
import com.hexscript.room.RoomManager;
import com.hexscript.room.RoomNotFoundException;
import com.hexscript.room.SeatPrincipal;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.messaging.converter.MessageConversionException;
import org.springframework.messaging.handler.annotation.DestinationVariable;
import org.springframework.messaging.handler.annotation.MessageExceptionHandler;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.messaging.simp.annotation.SendToUser;
import org.springframework.stereotype.Controller;

import java.security.Principal;
import java.time.Clock;
import java.util.Locale;
import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;

/**
 * STOMP WebSocket message handlers for live plan submission, turn execution, playback, and sync.
 */
@Controller
public class RoomWebSocketController {

    private static final Logger log = LoggerFactory.getLogger(RoomWebSocketController.class);
    private static final long STOMP_RATE_WINDOW_MS = 10_000L;
    private static final int PLAN_LIMIT_PER_WINDOW = 15;
    private static final int SYNC_LIMIT_PER_WINDOW = 10;
    private static final int PLAYBACK_LIMIT_PER_WINDOW = 30;
    private static final int TURN_LIMIT_PER_WINDOW = 20;
    private static final int EMOTE_LIMIT_PER_WINDOW = 10;
    private static final int RESIGN_LIMIT_PER_WINDOW = 5;
    private static final int MAX_RATE_BUCKETS = 1_024;

    private static final class StompWindowCounter {
        volatile long windowStartMs;
        int count;

        StompWindowCounter(long windowStartMs) {
            this.windowStartMs = windowStartMs;
        }
    }

    private final RoomManager roomManager;
    private final RoomBroadcaster broadcaster;
    private final Clock clock;
    private final com.hexscript.config.OperationalMetrics metrics;
    private final Object rateBucketEvictionLock = new Object();
    private final ConcurrentHashMap<String, StompWindowCounter> rateBuckets = new ConcurrentHashMap<>();

    @Autowired
    public RoomWebSocketController(
            RoomManager roomManager,
            RoomBroadcaster broadcaster,
            @Autowired(required = false) com.hexscript.config.OperationalMetrics metrics
    ) {
        this(roomManager, broadcaster, Clock.systemUTC(), metrics);
    }

    public RoomWebSocketController(RoomManager roomManager, RoomBroadcaster broadcaster) {
        this(roomManager, broadcaster, Clock.systemUTC(), null);
    }

    public RoomWebSocketController(RoomManager roomManager, RoomBroadcaster broadcaster, Clock clock) {
        this(roomManager, broadcaster, clock, null);
    }

    public RoomWebSocketController(
            RoomManager roomManager,
            RoomBroadcaster broadcaster,
            Clock clock,
            com.hexscript.config.OperationalMetrics metrics
    ) {
        this.roomManager = Objects.requireNonNull(roomManager, "roomManager must not be null");
        this.broadcaster = Objects.requireNonNull(broadcaster, "broadcaster must not be null");
        this.clock = Objects.requireNonNull(clock, "clock must not be null");
        this.metrics = metrics;
    }

    @MessageMapping("/rooms/{roomId}/plan")
    public void submitPlan(
            @DestinationVariable String roomId,
            @Payload(required = false) PlanSubmitRequest request,
            Principal principal
    ) {
        RoomManager.AuthorizedSession auth = authorize(roomId, principal);
        enforceStompRateLimit(auth.principal(), "plan", PLAN_LIMIT_PER_WINDOW);
        String script = request != null ? request.script() : null;
        auth.session().submitPlan(auth.principal().seatIndex(), script, clock.millis());
        broadcaster.broadcastRoomState(auth.session());
    }

    @MessageMapping("/rooms/{roomId}/turn/execute")
    public void executeTurn(@DestinationVariable String roomId, Principal principal) {
        RoomManager.AuthorizedSession auth = authorize(roomId, principal);
        enforceStompRateLimit(auth.principal(), "turn", TURN_LIMIT_PER_WINDOW);
        auth.session().executeTurn(auth.principal().seatIndex(), clock.millis());
        broadcaster.broadcastRoomState(auth.session());
    }

    @MessageMapping("/rooms/{roomId}/turn/auto-play")
    public void setAutoPlay(
            @DestinationVariable String roomId,
            @Payload(required = false) AutoPlayRequest request,
            Principal principal
    ) {
        RoomManager.AuthorizedSession auth = authorize(roomId, principal);
        enforceStompRateLimit(auth.principal(), "playback", PLAYBACK_LIMIT_PER_WINDOW);
        if (request == null) {
            throw new IllegalArgumentException("Auto-play payload is required");
        }
        auth.session().setAutoPlay(auth.principal().seatIndex(), request.enabled(), clock.millis());
        broadcaster.broadcastRoomState(auth.session());
    }

    @MessageMapping("/rooms/{roomId}/playback")
    public void setPlayback(
            @DestinationVariable String roomId,
            @Payload(required = false) PlaybackRequest request,
            Principal principal
    ) {
        RoomManager.AuthorizedSession auth = authorize(roomId, principal);
        enforceStompRateLimit(auth.principal(), "playback", PLAYBACK_LIMIT_PER_WINDOW);
        if (request == null) {
            throw new IllegalArgumentException("Playback payload is required");
        }
        auth.session().setPlayback(auth.principal().seatIndex(), request.paused(), request.speed(), clock.millis());
        broadcaster.broadcastRoomState(auth.session());
    }

    @MessageMapping("/rooms/{roomId}/playback/step")
    public void stepPlayback(@DestinationVariable String roomId, Principal principal) {
        RoomManager.AuthorizedSession auth = authorize(roomId, principal);
        enforceStompRateLimit(auth.principal(), "playback", PLAYBACK_LIMIT_PER_WINDOW);
        auth.session().stepSinglePlayback(auth.principal().seatIndex(), clock.millis());
        broadcaster.broadcastRoomTick(auth.session());
    }

    @MessageMapping("/rooms/{roomId}/sync")
    public void syncRoom(@DestinationVariable String roomId, Principal principal) {
        RoomManager.AuthorizedSession auth = authorize(roomId, principal);
        enforceStompRateLimit(auth.principal(), "sync", SYNC_LIMIT_PER_WINDOW);
        broadcaster.sendStateToSeat(auth.session(), auth.principal());
    }

    @MessageMapping("/rooms/{roomId}/emote")
    public void sendEmote(
            @DestinationVariable String roomId,
            @Payload(required = false) EmoteRequest request,
            Principal principal
    ) {
        RoomManager.AuthorizedSession auth = authorize(roomId, principal);
        enforceStompRateLimit(auth.principal(), "emote", EMOTE_LIMIT_PER_WINDOW);
        if (request == null || request.emote() == null) {
            throw new IllegalArgumentException("Emote payload is required");
        }
        EmoteEvent event = auth.session().createEmote(auth.principal().seatIndex(), request.emote(), clock.millis());
        broadcaster.broadcastEmote(auth.session(), event);
    }

    @MessageMapping("/rooms/{roomId}/resign")
    public void resign(@DestinationVariable String roomId, Principal principal) {
        RoomManager.AuthorizedSession auth = authorize(roomId, principal);
        enforceStompRateLimit(auth.principal(), "resign", RESIGN_LIMIT_PER_WINDOW);
        auth.session().resign(auth.principal().seatIndex(), clock.millis());
        broadcaster.broadcastRoomState(auth.session());
    }

    @MessageExceptionHandler(InvalidPlanException.class)
    @SendToUser("/queue/errors")
    public SyntaxCheckResponse handleInvalidPlan(InvalidPlanException ex) {
        return SyntaxCheckResponse.fromDiagnostics(ex.diagnostics());
    }

    @MessageExceptionHandler(RuntimeException.class)
    @SendToUser("/queue/errors")
    public ApiErrorResponse handleRuntimeException(RuntimeException ex) {
        if (ex instanceof RoomAccessDeniedException denied) {
            return ApiErrorResponse.of(403, denied.errorCode(), ex.getMessage());
        }
        if (ex instanceof RoomNotFoundException) {
            return ApiErrorResponse.of(404, "ROOM_NOT_FOUND", ex.getMessage());
        }
        if (ex instanceof IllegalRoomStateException illegalState) {
            int status = "RATE_LIMITED".equals(illegalState.errorCode()) ? 429 : 409;
            return ApiErrorResponse.of(status, illegalState.errorCode(), ex.getMessage());
        }
        if (ex instanceof RoomJoinException) {
            return ApiErrorResponse.of(409, "ROOM_JOIN_CONFLICT", ex.getMessage());
        }
        if (ex instanceof MessageConversionException) {
            log.debug("Malformed STOMP JSON payload", ex);
            return ApiErrorResponse.of(400, "BAD_REQUEST", "Malformed STOMP JSON payload");
        }
        if (ex instanceof IllegalArgumentException) {
            return ApiErrorResponse.of(400, "BAD_REQUEST", ex.getMessage());
        }
        log.error("Unhandled STOMP controller exception", ex);
        return ApiErrorResponse.of(500, "INTERNAL_ERROR", "Internal server error");
    }

    private RoomManager.AuthorizedSession authorize(String roomId, Principal principal) {
        if (!(principal instanceof SeatPrincipal seatPrincipal)) {
            throw new RoomAccessDeniedException("Unauthenticated STOMP session");
        }
        String normalizedRoomId = roomId == null ? "" : roomId.trim().toUpperCase(Locale.ROOT);
        if (!normalizedRoomId.equals(seatPrincipal.roomId())) {
            throw new RoomAccessDeniedException("Seat token is not authorized for room " + normalizedRoomId);
        }
        return roomManager.getAuthorizedSession(normalizedRoomId, seatPrincipal.seatToken());
    }

    private void enforceStompRateLimit(SeatPrincipal principal, String bucket, int maxPerWindow) {
        long nowMs = clock.millis();
        if (rateBuckets.size() >= MAX_RATE_BUCKETS) {
            synchronized (rateBucketEvictionLock) {
                if (rateBuckets.size() >= MAX_RATE_BUCKETS) {
                    rateBuckets.entrySet().removeIf(entry -> nowMs - entry.getValue().windowStartMs >= STOMP_RATE_WINDOW_MS);
                    if (rateBuckets.size() >= MAX_RATE_BUCKETS) {
                        int toEvict = Math.max(1, rateBuckets.size() - MAX_RATE_BUCKETS + Math.max(1, MAX_RATE_BUCKETS / 10));
                        record BucketAge(String key, long windowStartMs) {}
                        rateBuckets.entrySet().stream()
                                .map(e -> new BucketAge(e.getKey(), e.getValue().windowStartMs))
                                .sorted(java.util.Comparator.comparingLong(BucketAge::windowStartMs))
                                .limit(toEvict)
                                .map(BucketAge::key)
                                .toList()
                                .forEach(rateBuckets::remove);
                    }
                }
            }
        }
        String key = principal.seatToken() + ":" + bucket;
        boolean[] limited = new boolean[1];
        rateBuckets.compute(key, (ignored, existing) -> {
            StompWindowCounter counter = existing != null ? existing : new StompWindowCounter(nowMs);
            if (nowMs - counter.windowStartMs >= STOMP_RATE_WINDOW_MS) {
                counter.windowStartMs = nowMs;
                counter.count = 0;
            }
            counter.count++;
            if (counter.count > maxPerWindow) {
                limited[0] = true;
            }
            return counter;
        });
        if (limited[0]) {
            if (metrics != null) {
                metrics.recordStompRateLimitRejection();
            }
            throw new IllegalRoomStateException("RATE_LIMITED", "Too many STOMP " + bucket + " requests; slow down");
        }
    }
}
