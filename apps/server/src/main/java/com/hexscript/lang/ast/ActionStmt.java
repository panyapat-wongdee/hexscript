package com.hexscript.lang.ast;

import com.hexscript.engine.GameContext;
import com.hexscript.lang.Direction;
import com.hexscript.lang.PlanAction;

import java.util.Map;
import java.util.Objects;
import java.util.Optional;

public record ActionStmt(PlanAction.Type type, Direction direction, Expr directionExpr, Expr valueExpr, int line) implements Statement {
    public ActionStmt(PlanAction.Type type, Direction direction, Expr valueExpr) {
        this(type, direction, null, valueExpr, 0);
    }

    public ActionStmt(PlanAction.Type type, Direction direction, Expr valueExpr, int line) {
        this(type, direction, null, valueExpr, line);
    }

    public ActionStmt {
        Objects.requireNonNull(type, "type must not be null");
        if ((type == PlanAction.Type.MOVE || type == PlanAction.Type.SHOOT) && direction == null && directionExpr == null) {
            throw new IllegalArgumentException(type + " requires a direction");
        }
        if ((type == PlanAction.Type.INVEST || type == PlanAction.Type.COLLECT || type == PlanAction.Type.SHOOT)
                && valueExpr == null) {
            throw new IllegalArgumentException(type + " requires a value expression");
        }
    }

    public PlanAction evaluate(Map<String, Integer> variables, GameContext ctx) {
        return evaluateOptional(variables, ctx)
                .orElseThrow(() -> new IllegalStateException("Invalid dynamic direction for " + type));
    }

    public Optional<PlanAction> evaluateOptional(Map<String, Integer> variables, GameContext ctx) {
        return switch (type) {
            case DONE -> Optional.of(PlanAction.done());
            case RELOCATE -> Optional.of(PlanAction.relocate());
            case MOVE -> resolveDirection(variables, ctx).map(PlanAction::move);
            case INVEST -> Optional.of(PlanAction.invest(valueExpr.eval(variables, ctx)));
            case COLLECT -> Optional.of(PlanAction.collect(valueExpr.eval(variables, ctx)));
            case SHOOT -> {
                Optional<Direction> dirOpt = resolveDirection(variables, ctx);
                if (dirOpt.isEmpty()) {
                    yield Optional.empty();
                }
                int amount = valueExpr.eval(variables, ctx);
                yield Optional.of(PlanAction.shoot(dirOpt.get(), amount));
            }
        };
    }

    private Optional<Direction> resolveDirection(Map<String, Integer> variables, GameContext ctx) {
        if (direction != null) {
            return Optional.of(direction);
        }
        if (directionExpr == null) {
            return Optional.empty();
        }
        return Direction.fromCode(directionExpr.eval(variables, ctx));
    }
}
