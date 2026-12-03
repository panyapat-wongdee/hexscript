package com.hexscript.lang.ast;

import com.hexscript.engine.GameContext;

import java.util.Map;
import java.util.Objects;

public record UnaryMinusExpr(Expr inner) implements Expr {
    public UnaryMinusExpr {
        Objects.requireNonNull(inner, "inner must not be null");
    }

    @Override
    public int eval(Map<String, Integer> variables, GameContext ctx) {
        int value = inner.eval(variables, ctx);
        return value == Integer.MIN_VALUE ? Integer.MAX_VALUE : -value;
    }
}
