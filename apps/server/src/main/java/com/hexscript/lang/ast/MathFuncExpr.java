package com.hexscript.lang.ast;

import com.hexscript.engine.GameContext;
import com.hexscript.lang.EvalError;

import java.util.Map;
import java.util.Objects;

public record MathFuncExpr(Func func, Expr first, Expr second) implements Expr {

    public enum Func {
        MIN,
        MAX,
        ABS
    }

    public MathFuncExpr {
        Objects.requireNonNull(func, "func must not be null");
        Objects.requireNonNull(first, "first must not be null");
        if (func != Func.ABS) {
            Objects.requireNonNull(second, "second must not be null");
        }
    }

    @Override
    public int eval(Map<String, Integer> variables, GameContext ctx) {
        if (variables == null) {
            throw new IllegalArgumentException("variables must not be null");
        }
        if (ctx != null) {
            ctx.recordExprEval();
        }
        int a = first.eval(variables, ctx);
        return switch (func) {
            case MIN -> Math.min(a, second.eval(variables, ctx));
            case MAX -> Math.max(a, second.eval(variables, ctx));
            case ABS -> {
                if (a == Integer.MIN_VALUE) {
                    throw new EvalError("Integer overflow in abs()");
                }
                yield Math.abs(a);
            }
        };
    }
}
