package com.hexscript.lang;

import com.hexscript.engine.GameContext;
import com.hexscript.lang.ast.Statement;

import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Immutable compiled construction plan AST ready for concurrent, isolated turn execution.
 */
public record PlanProgram(List<Statement> statements) {

    public static final int DEFAULT_MAX_STEPS_PER_TURN = 10_000;

    public PlanProgram {
        Objects.requireNonNull(statements, "statements must not be null");
        statements = List.copyOf(statements);
    }

    public PlanExecutor newExecutor(Map<String, Integer> variables, GameContext ctx) {
        return newExecutor(variables, ctx, DEFAULT_MAX_STEPS_PER_TURN);
    }

    public PlanExecutor newExecutor(Map<String, Integer> variables, GameContext ctx, int maxStepsPerTurn) {
        return new PlanExecutor(this, variables, ctx, maxStepsPerTurn);
    }
}
