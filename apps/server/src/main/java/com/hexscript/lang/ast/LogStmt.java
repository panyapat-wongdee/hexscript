package com.hexscript.lang.ast;

import java.util.Objects;

public record LogStmt(Expr valueExpr, int line) implements Statement {
    public LogStmt {
        Objects.requireNonNull(valueExpr, "valueExpr must not be null");
    }
}
