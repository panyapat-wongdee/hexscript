package com.hexscript.lang.ast;

public sealed interface Statement extends AstNode permits BlockStmt, AssignStmt, ActionStmt, IfStmt, WhileStmt {
    default int line() {
        return 0;
    }
}
