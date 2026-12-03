package com.hexscript.lang.ast;

import com.hexscript.engine.GameContext;
import com.hexscript.lang.EvalError;

import java.util.Map;
import java.util.Objects;

public record AssignStmt(String variable, Expr expression, int line) implements Statement {
    public static final int MAX_USER_VARIABLES = 128;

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
            if (!variables.containsKey(variable) && variables.size() >= MAX_USER_VARIABLES) {
                throw new EvalError("Variable limit exceeded (max " + MAX_USER_VARIABLES + ")");
            }
            variables.put(variable, value);
        }
    }
}
