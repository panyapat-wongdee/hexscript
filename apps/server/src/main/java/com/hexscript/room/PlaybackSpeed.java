package com.hexscript.room;

/**
 * Server-paced simulation step intervals during {@link TurnPhase#EXECUTING}.
 */
public enum PlaybackSpeed {
    X1(600L),
    X2(300L),
    X4(150L),
    INSTANT(0L);

    private final long intervalMs;

    PlaybackSpeed(long intervalMs) {
        this.intervalMs = intervalMs;
    }

    public long intervalMs() {
        return intervalMs;
    }
}
