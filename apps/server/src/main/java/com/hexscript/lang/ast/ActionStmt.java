package com.hexscript.lang.ast;

import com.hexscript.engine.GameContext;
import com.hexscript.lang.Direction;
import com.hexscript.lang.PlanAction;

import java.util.Map;
import java.util.Objects;

public record ActionStmt(PlanAction.Type type, Direction direction, Expr valueExpr, int line) implements Statement {
    public ActionStmt(PlanAction.Type type, Direction direction, Expr valueExpr) {
        this(type, direction, valueExpr, 0);
    }

    public ActionStmt {
        Objects.requireNonNull(type, "type must not be null");
        if ((type == PlanAction.Type.MOVE || type == PlanAction.Type.SHOOT) && direction == null) {
            throw new IllegalArgumentException(type + " requires a direction");
        }
        if ((type == PlanAction.Type.INVEST || type == PlanAction.Type.COLLECT || type == PlanAction.Type.SHOOT)
                && valueExpr == null) {
            throw new IllegalArgumentException(type + " requires a value expression");
        }
    }

    public PlanAction evaluate(Map<String, Integer> variables, GameContext ctx) {
        return switch (type) {
            case DONE -> PlanAction.done();
            case RELOCATE -> PlanAction.relocate();
            case MOVE -> PlanAction.move(direction);
            case INVEST -> PlanAction.invest(valueExpr.eval(variables, ctx));
            case COLLECT -> PlanAction.collect(valueExpr.eval(variables, ctx));
            case SHOOT -> PlanAction.shoot(direction, valueExpr.eval(variables, ctx));
        };
    }
}
