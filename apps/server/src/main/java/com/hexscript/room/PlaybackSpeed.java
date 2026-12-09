package com.hexscript.room;

/**
 * Server-paced simulation step intervals during {@link TurnPhase#EXECUTING}.
 */
public enum PlaybackSpeed {
    X1(400L),
    X2(200L),
    X4(100L),
    INSTANT(0L);

    private final long intervalMs;

    PlaybackSpeed(long intervalMs) {
        this.intervalMs = intervalMs;
    }

    public long intervalMs() {
        return intervalMs;
    }
}
