package com.hexscript.engine;

import java.util.Objects;

/**
 * Domain event emitted by the hex engine during turns and action execution.
 */
public record TurnEvent(
        int turn,
        int seatIndex,
        EventType type,
        String message,
        Integer row,
        Integer col,
        boolean positionSensitive,
        boolean ownerOnly
) {
    public enum EventType {
        TURN_START,
        MOVE,
        INVEST,
        COLLECT,
        SHOOT,
        RELOCATE,
        DONE,
        DEFEAT,
        VICTORY,
        PLAN_REVISED,
        LOG,
        SCRIPT_ERROR
    }

    public TurnEvent(
            int turn,
            int seatIndex,
            EventType type,
            String message,
            Integer row,
            Integer col,
            boolean positionSensitive
    ) {
        this(turn, seatIndex, type, message, row, col, positionSensitive, false);
    }

    public TurnEvent {
        Objects.requireNonNull(type, "type must not be null");
        Objects.requireNonNull(message, "message must not be null");
    }

    public static TurnEvent publicEvent(int turn, int seatIndex, EventType type, String message) {
        return new TurnEvent(turn, seatIndex, type, message, null, null, false, false);
    }

    public static TurnEvent privateEvent(int turn, int seatIndex, EventType type, String message) {
        return new TurnEvent(turn, seatIndex, type, message, null, null, false, true);
    }

    public static TurnEvent locatedEvent(
            int turn,
            int seatIndex,
            EventType type,
            String message,
            int row,
            int col,
            boolean positionSensitive
    ) {
        return new TurnEvent(turn, seatIndex, type, message, row, col, positionSensitive, false);
    }

    public static TurnEvent locatedPrivateEvent(
            int turn,
            int seatIndex,
            EventType type,
            String message,
            int row,
            int col,
            boolean positionSensitive
    ) {
        return new TurnEvent(turn, seatIndex, type, message, row, col, positionSensitive, true);
    }
}
