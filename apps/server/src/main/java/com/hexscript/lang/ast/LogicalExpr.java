package com.hexscript.lang.ast;

import com.hexscript.engine.GameContext;

import java.util.Map;
import java.util.Objects;

public record LogicalExpr(Expr left, Operator op, Expr right) implements Expr {

    public enum Operator {
        AND,
        OR
    }

    public LogicalExpr {
        Objects.requireNonNull(left, "left must not be null");
        Objects.requireNonNull(op, "op must not be null");
        Objects.requireNonNull(right, "right must not be null");
    }

    @Override
    public int eval(Map<String, Integer> variables, GameContext ctx) {
        if (variables == null) {
            throw new IllegalArgumentException("variables must not be null");
        }
        if (ctx != null) {
            ctx.recordExprEval();
        }
        int lv = left.eval(variables, ctx);
        return switch (op) {
            case AND -> {
                if (lv <= 0) {
                    yield 0;
                }
                yield right.eval(variables, ctx) > 0 ? 1 : 0;
            }
            case OR -> {
                if (lv > 0) {
                    yield 1;
                }
                yield right.eval(variables, ctx) > 0 ? 1 : 0;
            }
        };
    }
}
