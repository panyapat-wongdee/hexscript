package com.hexscript.lang.ast;

import com.hexscript.engine.GameContext;

import java.util.Map;
import java.util.Objects;

public record UnaryNotExpr(Expr operand) implements Expr {

    public UnaryNotExpr {
        Objects.requireNonNull(operand, "operand must not be null");
    }

    @Override
    public int eval(Map<String, Integer> variables, GameContext ctx) {
        if (variables == null) {
            throw new IllegalArgumentException("variables must not be null");
        }
        if (ctx != null) {
            ctx.recordExprEval();
        }
        return operand.eval(variables, ctx) <= 0 ? 1 : 0;
    }
}
