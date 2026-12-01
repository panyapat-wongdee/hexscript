package com.hexscript.lang.ast;

import java.util.Objects;

public record IfStmt(Expr condition, Statement thenBranch, Statement elseBranch, int line) implements Statement {
    public IfStmt(Expr condition, Statement thenBranch, Statement elseBranch) {
        this(condition, thenBranch, elseBranch, 0);
    }

    public IfStmt {
        Objects.requireNonNull(condition, "condition must not be null");
        Objects.requireNonNull(thenBranch, "thenBranch must not be null");
        Objects.requireNonNull(elseBranch, "elseBranch must not be null");
    }
}
