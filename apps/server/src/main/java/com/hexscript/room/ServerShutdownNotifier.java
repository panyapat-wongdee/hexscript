package com.hexscript.room;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.SmartLifecycle;
import org.springframework.context.event.ContextClosedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

import java.util.Objects;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Stops the TurnScheduler and notifies connected STOMP viewers with 503 SERVER_RESTARTING before Tomcat/broker shutdown.
 */
@Component
public class ServerShutdownNotifier implements SmartLifecycle {

    public static final long DEFAULT_FLUSH_DELAY_MS = 250L;

    private static final Logger log = LoggerFactory.getLogger(ServerShutdownNotifier.class);
    private final RoomManager roomManager;
    private final RoomBroadcaster broadcaster;
    private final TurnScheduler turnScheduler;
    private final long flushDelayMs;
    private final AtomicBoolean shutdownHandled = new AtomicBoolean(false);
    private volatile boolean running;
    private volatile boolean shuttingDown;

    public ServerShutdownNotifier(
            RoomManager roomManager,
            RoomBroadcaster broadcaster,
            TurnScheduler turnScheduler
    ) {
        this(roomManager, broadcaster, turnScheduler, 0L);
    }

    @Autowired
    public ServerShutdownNotifier(
            RoomManager roomManager,
            RoomBroadcaster broadcaster,
            TurnScheduler turnScheduler,
            @Value("${hexscript.shutdown.flush-delay-ms:" + DEFAULT_FLUSH_DELAY_MS + "}") long flushDelayMs
    ) {
        this.roomManager = Objects.requireNonNull(roomManager, "roomManager must not be null");
        this.broadcaster = Objects.requireNonNull(broadcaster, "broadcaster must not be null");
        this.turnScheduler = Objects.requireNonNull(turnScheduler, "turnScheduler must not be null");
        this.flushDelayMs = Math.max(0L, flushDelayMs);
        this.roomManager.setShuttingDownSupplier(this::isShuttingDown);
    }

    @Override
    public void start() {
        running = true;
        shuttingDown = false;
        shutdownHandled.set(false);
    }

    @EventListener(ContextClosedEvent.class)
    public void onContextClosed() {
        triggerShutdown();
    }

    @Override
    public void stop() {
        triggerShutdown();
    }

    private void triggerShutdown() {
        shuttingDown = true;
        if (!shutdownHandled.compareAndSet(false, true)) {
            running = false;
            return;
        }
        running = false;
        turnScheduler.stopForShutdown();
        var active = roomManager.activeSessions();
        log.info("Graceful shutdown initiated; notifying {} active rooms", active.size());
        broadcaster.broadcastServerRestarting(active);
        if (!active.isEmpty() && flushDelayMs > 0L) {
            try {
                Thread.sleep(flushDelayMs);
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
            }
        }
    }

    public boolean isShuttingDown() {
        return shuttingDown;
    }

    @Override
    public boolean isRunning() {
        return running;
    }

    @Override
    public int getPhase() {
        // Strictly ahead of WebServerGracefulShutdownLifecycle (Integer.MAX_VALUE - 1024)
        // and SimpleBrokerMessageHandler (0) so STOMP restart frames are sent before teardown.
        return Integer.MAX_VALUE;
    }

    @Override
    public boolean isPauseable() {
        // Match WebServerGracefulShutdownLifecycle: only trigger permanent shutdown on actual close,
        // not when Spring TestContext pauses an idle cached context.
        return false;
    }
}
