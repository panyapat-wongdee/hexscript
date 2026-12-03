package com.hexscript.room;

import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;

import java.util.Objects;

/**
 * Stops the TurnScheduler and notifies connected STOMP viewers with 503 SERVER_RESTARTING before Tomcat/broker shutdown.
 */
@Component
public class ServerShutdownNotifier implements SmartLifecycle {

    private final RoomManager roomManager;
    private final RoomBroadcaster broadcaster;
    private final TurnScheduler turnScheduler;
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
    }

    @Override
    public void start() {
        running = true;
        shuttingDown = false;
    }

    @Override
    public void stop() {
        shuttingDown = true;
        if (!running) {
            return;
        }
        running = false;
        turnScheduler.stop();
        broadcaster.broadcastServerRestarting(roomManager.activeSessions());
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
