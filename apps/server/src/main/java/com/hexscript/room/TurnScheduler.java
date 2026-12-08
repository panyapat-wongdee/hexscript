package com.hexscript.room;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.scheduling.TaskScheduler;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.ScheduledFuture;

/**
 * On-demand fixed-delay scheduler driving turn deadlines, playback ticks, presence checks, and room eviction.
 */
@Component
public class TurnScheduler {

    public static final long DEFAULT_IDLE_TTL_MS = 600_000L;
    public static final long DEFAULT_FINISHED_TTL_MS = 60_000L;
    public static final long DEFAULT_EVICTION_INTERVAL_MS = 5_000L;
    public static final long DEFAULT_PRESENCE_INTERVAL_MS = 1_000L;
    public static final long DEFAULT_TICK_MS = 100L;

    private static final Logger log = LoggerFactory.getLogger(TurnScheduler.class);

    private final RoomManager roomManager;
    private final RoomBroadcaster broadcaster;
    private final Clock clock;
    private final long idleTtlMs;
    private final long finishedTtlMs;
    private final long evictionIntervalMs;
    private final long presenceIntervalMs;
    private final long tickMs;
    private final TaskScheduler taskScheduler;
    private final boolean ownsTaskScheduler;
    private final Object lifecycleLock = new Object();
    private volatile com.hexscript.config.OperationalMetrics metrics;

    @Autowired(required = false)
    public void setOperationalMetrics(com.hexscript.config.OperationalMetrics metrics) {
        this.metrics = metrics;
    }

    private ScheduledFuture<?> scheduledFuture;
    private long lastEvictionEpochMs = Long.MIN_VALUE;
    private long lastPresenceEpochMs = Long.MIN_VALUE;

    @Autowired
    public TurnScheduler(
            RoomManager roomManager,
            RoomBroadcaster broadcaster,
            @Value("${hexscript.scheduler.idle-ttl-ms:" + DEFAULT_IDLE_TTL_MS + "}") long idleTtlMs,
            @Value("${hexscript.scheduler.finished-ttl-ms:" + DEFAULT_FINISHED_TTL_MS + "}") long finishedTtlMs,
            @Value("${hexscript.scheduler.presence-interval-ms:" + DEFAULT_PRESENCE_INTERVAL_MS + "}") long presenceIntervalMs,
            @Value("${hexscript.scheduler.tick-ms:" + DEFAULT_TICK_MS + "}") long tickMs
    ) {
        this(roomManager, broadcaster, Clock.systemUTC(), idleTtlMs, finishedTtlMs,
                DEFAULT_EVICTION_INTERVAL_MS, presenceIntervalMs, tickMs, createDefaultTaskScheduler(), true);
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
        this(roomManager, broadcaster, clock, idleTtlMs, finishedTtlMs, evictionIntervalMs,
                DEFAULT_PRESENCE_INTERVAL_MS, DEFAULT_TICK_MS, null, false);
    }

    public TurnScheduler(
            RoomManager roomManager,
            RoomBroadcaster broadcaster,
            Clock clock,
            long idleTtlMs,
            long finishedTtlMs,
            long evictionIntervalMs,
            long presenceIntervalMs,
            long tickMs,
            TaskScheduler taskScheduler
    ) {
        this(roomManager, broadcaster, clock, idleTtlMs, finishedTtlMs, evictionIntervalMs,
                presenceIntervalMs, tickMs, taskScheduler, false);
    }

    private TurnScheduler(
            RoomManager roomManager,
            RoomBroadcaster broadcaster,
            Clock clock,
            long idleTtlMs,
            long finishedTtlMs,
            long evictionIntervalMs,
            long presenceIntervalMs,
            long tickMs,
            TaskScheduler taskScheduler,
            boolean ownsTaskScheduler
    ) {
        this.roomManager = Objects.requireNonNull(roomManager, "roomManager must not be null");
        this.broadcaster = Objects.requireNonNull(broadcaster, "broadcaster must not be null");
        this.clock = Objects.requireNonNull(clock, "clock must not be null");
        this.idleTtlMs = idleTtlMs;
        this.finishedTtlMs = finishedTtlMs;
        this.evictionIntervalMs = Math.max(0L, evictionIntervalMs);
        this.presenceIntervalMs = Math.max(0L, presenceIntervalMs);
        this.tickMs = Math.max(10L, tickMs);
        this.taskScheduler = taskScheduler;
        this.ownsTaskScheduler = ownsTaskScheduler;
        this.roomManager.setRoomBroadcaster(this.broadcaster);
    }

    private static TaskScheduler createDefaultTaskScheduler() {
        ThreadPoolTaskScheduler scheduler = new ThreadPoolTaskScheduler();
        scheduler.setPoolSize(Math.max(2, Math.min(4, Runtime.getRuntime().availableProcessors())));
        scheduler.setThreadNamePrefix("hexscript-turn-");
        scheduler.setDaemon(true);
        scheduler.initialize();
        return scheduler;
    }

    @PostConstruct
    public void registerLifecycleHooks() {
        roomManager.setOnRoomCreatedListener(this::ensureRunning);
        if (!roomManager.isEmpty()) {
            ensureRunning();
        }
    }

    @PreDestroy
    public void destroy() {
        stop();
        if (ownsTaskScheduler && taskScheduler instanceof ThreadPoolTaskScheduler pool) {
            pool.shutdown();
        }
    }

    private volatile boolean shuttingDown;

    public void ensureRunning() {
        if (taskScheduler == null) {
            return;
        }
        synchronized (lifecycleLock) {
            if (shuttingDown) {
                return;
            }
            if (scheduledFuture == null || scheduledFuture.isDone() || scheduledFuture.isCancelled()) {
                scheduledFuture = taskScheduler.scheduleWithFixedDelay(this::scheduledTick, Duration.ofMillis(tickMs));
            }
        }
    }

    public void stopForShutdown() {
        synchronized (lifecycleLock) {
            shuttingDown = true;
            if (scheduledFuture != null) {
                scheduledFuture.cancel(false);
                scheduledFuture = null;
            }
        }
    }

    public boolean isShuttingDown() {
        return shuttingDown;
    }

    public void stop() {
        synchronized (lifecycleLock) {
            if (scheduledFuture != null) {
                scheduledFuture.cancel(false);
                scheduledFuture = null;
            }
        }
    }

    public boolean isRunning() {
        synchronized (lifecycleLock) {
            return scheduledFuture != null && !scheduledFuture.isCancelled() && !scheduledFuture.isDone();
        }
    }

    public boolean stopIfEmpty() {
        synchronized (lifecycleLock) {
            if (!roomManager.isEmpty()) {
                return false;
            }
            broadcaster.retainActiveRooms(ignored -> false);
            stop();
            return true;
        }
    }

    public void scheduledTick() {
        tick(clock.millis());
    }

    public void tick(long nowMs) {
        com.hexscript.config.OperationalMetrics m = this.metrics;
        if (m != null) {
            m.recordSchedulerTick();
        }
        if (roomManager.isEmpty()) {
            if (lastEvictionEpochMs == Long.MIN_VALUE || nowMs - lastEvictionEpochMs >= evictionIntervalMs) {
                lastEvictionEpochMs = nowMs;
            }
            stopIfEmpty();
            return;
        }

        if (lastPresenceEpochMs == Long.MIN_VALUE || nowMs - lastPresenceEpochMs >= presenceIntervalMs) {
            lastPresenceEpochMs = nowMs;
            for (GameSession session : roomManager.activeSessions()) {
                if (roomManager.findSession(session.roomId()).isEmpty()) {
                    continue;
                }
                try {
                    if (roomManager.processRoomPresence(session, nowMs)) {
                        broadcaster.broadcastRoomState(session);
                    }
                } catch (RuntimeException | StackOverflowError ex) {
                    log.error("Unexpected error while processing presence for room {}", session.roomId(), ex);
                }
            }
        }

        if (lastEvictionEpochMs == Long.MIN_VALUE || nowMs - lastEvictionEpochMs >= evictionIntervalMs) {
            lastEvictionEpochMs = nowMs;
            roomManager.evictExpiredRooms(nowMs, idleTtlMs, finishedTtlMs);
            broadcaster.retainActiveRooms(roomId -> roomManager.findSession(roomId).isPresent());
            if (stopIfEmpty()) {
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
            } catch (RuntimeException | StackOverflowError ex) {
                log.error("Unexpected error while ticking room {}", session.roomId(), ex);
            }
        }
    }
}
