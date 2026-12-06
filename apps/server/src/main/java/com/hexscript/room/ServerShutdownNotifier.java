package com.hexscript.room;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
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

    private static final Logger log = LoggerFactory.getLogger(ServerShutdownNotifier.class);
    private final RoomManager roomManager;
    private final RoomBroadcaster broadcaster;
    private final TurnScheduler turnScheduler;
    private final AtomicBoolean shutdownHandled = new AtomicBoolean(false);
    private volatile boolean running;
    private volatile boolean shuttingDown;

    public ServerShutdownNotifier(
            RoomManager roomManager,
            RoomBroadcaster broadcaster,
            TurnScheduler turnScheduler
    ) {
        this.roomManager = Objects.requireNonNull(roomManager, "roomManager must not be null");
        this.broadcaster = Objects.requireNonNull(broadcaster, "broadcaster must not be null");
        this.turnScheduler = Objects.requireNonNull(turnScheduler, "turnScheduler must not be null");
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
        return Integer.MAX_VALUE - 100;
    }
}
