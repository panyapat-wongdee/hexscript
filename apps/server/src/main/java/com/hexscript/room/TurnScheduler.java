package com.hexscript.room;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.util.Objects;
import java.util.Set;

/**
 * Fixed-delay scheduler driving turn deadlines, playback ticks, and idle/completed room eviction.
 */
@Component
public class TurnScheduler {

    public static final long DEFAULT_IDLE_TTL_MS = 600_000L;
    public static final long DEFAULT_FINISHED_TTL_MS = 60_000L;
    public static final long DEFAULT_EVICTION_INTERVAL_MS = 5_000L;

    private static final Logger log = LoggerFactory.getLogger(TurnScheduler.class);

    private final RoomManager roomManager;
    private final RoomBroadcaster broadcaster;
    private final Clock clock;
    private final long idleTtlMs;
    private final long finishedTtlMs;
    private final long evictionIntervalMs;
    private long lastEvictionEpochMs = Long.MIN_VALUE;

    @Autowired
    public TurnScheduler(
            RoomManager roomManager,
            RoomBroadcaster broadcaster,
            @Value("${hexscript.scheduler.idle-ttl-ms:" + DEFAULT_IDLE_TTL_MS + "}") long idleTtlMs,
            @Value("${hexscript.scheduler.finished-ttl-ms:" + DEFAULT_FINISHED_TTL_MS + "}") long finishedTtlMs
    ) {
        this(roomManager, broadcaster, Clock.systemUTC(), idleTtlMs, finishedTtlMs, DEFAULT_EVICTION_INTERVAL_MS);
    }

    public TurnScheduler(RoomManager roomManager, RoomBroadcaster broadcaster) {
        this(roomManager, broadcaster, Clock.systemUTC(), DEFAULT_IDLE_TTL_MS, DEFAULT_FINISHED_TTL_MS, DEFAULT_EVICTION_INTERVAL_MS);
    }

    public TurnScheduler(RoomManager roomManager, RoomBroadcaster broadcaster, Clock clock) {
        this(roomManager, broadcaster, clock, DEFAULT_IDLE_TTL_MS, DEFAULT_FINISHED_TTL_MS, DEFAULT_EVICTION_INTERVAL_MS);
    }

    public TurnScheduler(RoomManager roomManager, SimpMessagingTemplate messagingTemplate) {
        this(roomManager, new RoomBroadcaster(messagingTemplate), Clock.systemUTC(),
                DEFAULT_IDLE_TTL_MS, DEFAULT_FINISHED_TTL_MS, DEFAULT_EVICTION_INTERVAL_MS);
    }

    public TurnScheduler(RoomManager roomManager, RoomBroadcaster broadcaster, Clock clock, long idleTtlMs) {
        this(roomManager, broadcaster, clock, idleTtlMs, DEFAULT_FINISHED_TTL_MS, DEFAULT_EVICTION_INTERVAL_MS);
    }

    public TurnScheduler(
            RoomManager roomManager,
            RoomBroadcaster broadcaster,
            Clock clock,
            long idleTtlMs,
            long finishedTtlMs,
            long evictionIntervalMs
    ) {
        this.roomManager = Objects.requireNonNull(roomManager, "roomManager must not be null");
        this.broadcaster = Objects.requireNonNull(broadcaster, "broadcaster must not be null");
        this.clock = Objects.requireNonNull(clock, "clock must not be null");
        this.idleTtlMs = idleTtlMs;
        this.finishedTtlMs = finishedTtlMs;
        this.evictionIntervalMs = Math.max(0L, evictionIntervalMs);
    }

    @Scheduled(fixedDelayString = "${hexscript.scheduler.tick-ms:100}")
    public void scheduledTick() {
        tick(clock.millis());
    }

    public void tick(long nowMs) {
        if (roomManager.isEmpty()) {
            if (lastEvictionEpochMs == Long.MIN_VALUE || nowMs - lastEvictionEpochMs >= evictionIntervalMs) {
                lastEvictionEpochMs = nowMs;
                broadcaster.retainActiveRooms(Set.of());
            }
            return;
        }

        if (lastEvictionEpochMs == Long.MIN_VALUE || nowMs - lastEvictionEpochMs >= evictionIntervalMs) {
            lastEvictionEpochMs = nowMs;
            roomManager.evictExpiredRooms(nowMs, idleTtlMs, finishedTtlMs);
            broadcaster.retainActiveRooms(roomManager.activeSessions().stream()
                    .map(GameSession::roomId)
                    .collect(java.util.stream.Collectors.toSet()));
            if (roomManager.isEmpty()) {
                return;
            }
        }

        for (GameSession session : roomManager.activeSessions()) {
            if (roomManager.findSession(session.roomId()).isEmpty()) {
                continue;
            }
            try {
                boolean deadlineChanged = session.checkDeadline(nowMs);
                boolean stepped = session.stepExecutionIfDue(nowMs);
                if (deadlineChanged) {
                    broadcaster.broadcastRoomState(session);
                } else if (stepped) {
                    broadcaster.broadcastRoomTick(session);
                }
            } catch (RuntimeException ex) {
                log.error("Unexpected error while ticking room {}", session.roomId(), ex);
            }
        }
    }
}
