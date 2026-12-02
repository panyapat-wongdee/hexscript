package com.hexscript.lang.ast;

import com.hexscript.engine.GameContext;
import com.hexscript.lang.Direction;
import com.hexscript.lang.EvalError;

import java.util.Map;
import java.util.Objects;

public record InfoExpr(Kind kind, Direction direction) implements Expr {

    public enum Kind {
        OPPONENT,
        NEARBY,
        CANMOVE
    }

    public InfoExpr {
        Objects.requireNonNull(kind, "kind must not be null");
    }

    public static InfoExpr opponent() {
        return new InfoExpr(Kind.OPPONENT, null);
    }

    public static InfoExpr nearby(Direction direction) {
        return new InfoExpr(Kind.NEARBY, Objects.requireNonNull(direction, "direction must not be null"));
    }

    public static InfoExpr canMove(Direction direction) {
        return new InfoExpr(Kind.CANMOVE, Objects.requireNonNull(direction, "direction must not be null"));
    }

    @Override
    public int eval(Map<String, Integer> variables, GameContext ctx) {
        if (variables == null) {
            throw new IllegalArgumentException("variables must not be null");
        }
        if (ctx == null) {
            throw new EvalError("GameContext is required to evaluate '" + kind.name().toLowerCase() + "'");
        }
        return switch (kind) {
            case OPPONENT -> ctx.opponent();
            case NEARBY -> ctx.nearby(direction);
            case CANMOVE -> ctx.canMove(direction);
        };
    }
}
