package com.hexscript.lang.ast;

import com.hexscript.engine.GameContext;
import com.hexscript.lang.EvalError;

import java.util.Map;
import java.util.Objects;

public record UnaryMinusExpr(Expr inner) implements Expr {
    public UnaryMinusExpr {
        Objects.requireNonNull(inner, "inner must not be null");
    }

    @Override
    public int eval(Map<String, Integer> variables, GameContext ctx) {
        if (ctx != null) {
            ctx.recordExprEval();
        }
        int value = inner.eval(variables, ctx);
        if (value == Integer.MIN_VALUE) {
            throw new EvalError("Integer overflow in unary negation");
        }
        return -value;
    }
}
