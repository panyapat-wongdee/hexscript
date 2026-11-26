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

/**
 * Fixed-delay scheduler driving turn deadlines, playback ticks, and idle room eviction.
 */
@Component
public class TurnScheduler {

    public static final long DEFAULT_IDLE_TTL_MS = 7_200_000L;

    private static final Logger log = LoggerFactory.getLogger(TurnScheduler.class);

    private final RoomManager roomManager;
    private final RoomBroadcaster broadcaster;
    private final Clock clock;
    private final long idleTtlMs;

    @Autowired
    public TurnScheduler(
            RoomManager roomManager,
            RoomBroadcaster broadcaster,
            @Value("${hexscript.scheduler.idle-ttl-ms:" + DEFAULT_IDLE_TTL_MS + "}") long idleTtlMs
    ) {
        this(roomManager, broadcaster, Clock.systemUTC(), idleTtlMs);
    }

    public TurnScheduler(RoomManager roomManager, RoomBroadcaster broadcaster) {
        this(roomManager, broadcaster, Clock.systemUTC(), DEFAULT_IDLE_TTL_MS);
    }

    public TurnScheduler(RoomManager roomManager, SimpMessagingTemplate messagingTemplate) {
        this(roomManager, new RoomBroadcaster(messagingTemplate), Clock.systemUTC(), DEFAULT_IDLE_TTL_MS);
    }

    public TurnScheduler(RoomManager roomManager, RoomBroadcaster broadcaster, Clock clock, long idleTtlMs) {
        this.roomManager = Objects.requireNonNull(roomManager, "roomManager must not be null");
        this.broadcaster = Objects.requireNonNull(broadcaster, "broadcaster must not be null");
        this.clock = Objects.requireNonNull(clock, "clock must not be null");
        this.idleTtlMs = idleTtlMs;
    }

    @Scheduled(fixedDelayString = "${hexscript.scheduler.tick-ms:100}")
    public void scheduledTick() {
        tick(clock.millis());
    }

    public void tick(long nowMs) {
        if (idleTtlMs > 0) {
            roomManager.evictIdleRooms(nowMs - idleTtlMs);
        }

        for (GameSession session : roomManager.activeSessions()) {
            try {
                boolean deadlineChanged = session.checkDeadline(nowMs);
                boolean stepped = session.stepExecutionIfDue(nowMs);
                if (deadlineChanged || stepped) {
                    broadcaster.broadcastRoomState(session);
                }
            } catch (RuntimeException ex) {
                log.error("Unexpected error while ticking room {}", session.roomId(), ex);
            }
        }
    }
}
