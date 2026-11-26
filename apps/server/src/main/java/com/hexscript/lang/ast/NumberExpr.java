package com.hexscript.lang.ast;

import com.hexscript.engine.GameContext;

import java.util.Map;

public record NumberExpr(int value) implements Expr {
    @Override
    public int eval(Map<String, Integer> variables, GameContext ctx) {
        if (variables == null) {
            throw new IllegalArgumentException("variables must not be null");
        }
        return value;
    }
}
