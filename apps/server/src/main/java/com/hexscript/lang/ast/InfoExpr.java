package com.hexscript.lang.ast;

import com.hexscript.engine.GameContext;
import com.hexscript.lang.Direction;
import com.hexscript.lang.EvalError;

import java.util.Map;
import java.util.Objects;

public record InfoExpr(Kind kind, Direction direction, Expr directionExpr) implements Expr {

    public enum Kind {
        OPPONENT,
        NEARBY,
        CANMOVE
    }

    public InfoExpr(Kind kind, Direction direction) {
        this(kind, direction, null);
    }

    public InfoExpr {
        Objects.requireNonNull(kind, "kind must not be null");
    }

    public static InfoExpr opponent() {
        return new InfoExpr(Kind.OPPONENT, null, null);
    }

    public static InfoExpr nearby(Direction direction) {
        return new InfoExpr(Kind.NEARBY, Objects.requireNonNull(direction, "direction must not be null"), null);
    }

    public static InfoExpr nearby(Expr directionExpr) {
        return new InfoExpr(Kind.NEARBY, null, Objects.requireNonNull(directionExpr, "directionExpr must not be null"));
    }

    public static InfoExpr canMove(Direction direction) {
        return new InfoExpr(Kind.CANMOVE, Objects.requireNonNull(direction, "direction must not be null"), null);
    }

    public static InfoExpr canMove(Expr directionExpr) {
        return new InfoExpr(Kind.CANMOVE, null, Objects.requireNonNull(directionExpr, "directionExpr must not be null"));
    }

    @Override
    public int eval(Map<String, Integer> variables, GameContext ctx) {
        if (variables == null) {
            throw new IllegalArgumentException("variables must not be null");
        }
        if (ctx == null) {
            throw new EvalError("GameContext is required to evaluate '" + kind.name().toLowerCase() + "'");
        }
        ctx.recordExprEval();
        return switch (kind) {
            case OPPONENT -> ctx.opponent();
            case NEARBY -> {
                Direction resolved = resolveDirection(variables, ctx);
                yield resolved == null ? 0 : ctx.nearby(resolved);
            }
            case CANMOVE -> {
                Direction resolved = resolveDirection(variables, ctx);
                yield resolved == null ? 0 : ctx.canMove(resolved);
            }
        };
    }

    private Direction resolveDirection(Map<String, Integer> variables, GameContext ctx) {
        if (direction != null) {
            return direction;
        }
        if (directionExpr == null) {
            return null;
        }
        return Direction.fromCode(directionExpr.eval(variables, ctx)).orElse(null);
    }
}
