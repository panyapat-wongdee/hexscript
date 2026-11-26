package com.hexscript.lang;

import java.util.Objects;

/**
 * Immutable action emitted by executing a construction plan statement.
 */
public record PlanAction(Type type, Direction direction, int value) {
    public enum Type {
        DONE,
        RELOCATE,
        MOVE,
        INVEST,
        COLLECT,
        SHOOT
    }

    public PlanAction {
        Objects.requireNonNull(type, "type must not be null");
    }

    public static PlanAction done() {
        return new PlanAction(Type.DONE, null, 0);
    }

    public static PlanAction relocate() {
        return new PlanAction(Type.RELOCATE, null, 0);
    }

    public static PlanAction move(Direction direction) {
        return new PlanAction(Type.MOVE, Objects.requireNonNull(direction, "direction must not be null"), 0);
    }

    public static PlanAction invest(int value) {
        return new PlanAction(Type.INVEST, null, value);
    }

    public static PlanAction collect(int value) {
        return new PlanAction(Type.COLLECT, null, value);
    }

    public static PlanAction shoot(Direction direction, int value) {
        return new PlanAction(Type.SHOOT, Objects.requireNonNull(direction, "direction must not be null"), value);
    }
}
