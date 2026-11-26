package com.hexscript.lang.ast;

import java.util.Objects;

/**
 * Stateless loop AST node; per-execution loop iteration state lives in {@link com.hexscript.lang.PlanExecutor}.
 */
public record WhileStmt(Expr condition, Statement body) implements Statement {
    public WhileStmt {
        Objects.requireNonNull(condition, "condition must not be null");
        Objects.requireNonNull(body, "body must not be null");
    }
}
