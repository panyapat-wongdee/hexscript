package com.hexscript.lang.ast;

import com.hexscript.engine.GameContext;

import java.util.Map;
import java.util.Objects;

public record CompareExpr(Expr left, Operator op, Expr right) implements Expr {

    public enum Operator {
        EQ,
        NEQ,
        LT,
        LTE,
        GT,
        GTE
    }

    public CompareExpr {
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
        int rv = right.eval(variables, ctx);
        return apply(lv, op, rv);
    }

    static int apply(int lv, Operator op, int rv) {
        boolean result = switch (op) {
            case EQ -> lv == rv;
            case NEQ -> lv != rv;
            case LT -> lv < rv;
            case LTE -> lv <= rv;
            case GT -> lv > rv;
            case GTE -> lv >= rv;
        };
        return result ? 1 : 0;
    }
}
