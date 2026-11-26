package com.hexscript.lang.ast;

import java.util.List;
import java.util.Objects;

public record BlockStmt(List<Statement> statements) implements Statement {
    public BlockStmt {
        Objects.requireNonNull(statements, "statements must not be null");
        statements = List.copyOf(statements);
    }
}
