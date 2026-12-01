package com.hexscript.lang.ast;

import com.hexscript.engine.GameContext;

import java.util.Map;
import java.util.Objects;

public record AssignStmt(String variable, Expr expression, int line) implements Statement {
    public AssignStmt(String variable, Expr expression) {
        this(variable, expression, 0);
    }

    public AssignStmt {
        Objects.requireNonNull(variable, "variable must not be null");
        Objects.requireNonNull(expression, "expression must not be null");
    }

    /**
     * Evaluates the expression and updates {@code variables} unless {@code variable} is a read-only built-in.
     */
    public void execute(Map<String, Integer> variables, GameContext ctx) {
        int value = expression.eval(variables, ctx);
        if (!IdentifierExpr.isSpecialVariable(variable)) {
            variables.put(variable, value);
        }
    }
}
