package com.hexscript.lang.ast;

import com.hexscript.engine.GameContext;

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
        int lv = left.eval(variables, ctx);
        int rv = right.eval(variables, ctx);
        return switch (op) {
            case ADD -> lv + rv;
            case SUB -> lv - rv;
            case MUL -> lv * rv;
            case DIV -> lv / rv;
            case MOD -> lv % rv;
            case POW -> (int) Math.pow(lv, rv);
        };
    }
}
