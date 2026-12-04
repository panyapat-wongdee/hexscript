package com.hexscript.lang.ast;

import com.hexscript.engine.GameContext;
import com.hexscript.lang.EvalError;

import java.util.Map;
import java.util.Objects;

public record BinaryExpr(Expr left, Operator op, Expr right) implements Expr {

    public enum Operator {
        ADD,
        SUB,
        MUL,
        DIV,
        MOD,
        POW
    }

    public BinaryExpr {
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
        return switch (op) {
            case ADD -> {
                try {
                    yield Math.addExact(lv, rv);
                } catch (ArithmeticException ex) {
                    throw new EvalError("Integer overflow in expression");
                }
            }
            case SUB -> {
                try {
                    yield Math.subtractExact(lv, rv);
                } catch (ArithmeticException ex) {
                    throw new EvalError("Integer overflow in expression");
                }
            }
            case MUL -> {
                try {
                    yield Math.multiplyExact(lv, rv);
                } catch (ArithmeticException ex) {
                    throw new EvalError("Integer overflow in expression");
                }
            }
            case DIV -> {
                if (rv == 0) {
                    throw new ArithmeticException("/ by zero");
                }
                if (lv == Integer.MIN_VALUE && rv == -1) {
                    throw new EvalError("Integer overflow in expression");
                }
                yield lv / rv;
            }
            case MOD -> {
                if (rv == 0) {
                    throw new ArithmeticException("Modulo by zero");
                }
                yield lv % rv;
            }
            case POW -> {
                if (rv < 0) {
                    throw new EvalError("Negative exponent is not supported: " + rv);
                }
                double res = Math.pow(lv, rv);
                if (!Double.isFinite(res) || res > Integer.MAX_VALUE || res < Integer.MIN_VALUE) {
                    throw new EvalError("Integer overflow in exponentiation");
                }
                yield (int) res;
            }
        };
    }
}
