package com.hexscript.lang.ast;

public sealed interface Statement extends AstNode permits BlockStmt, AssignStmt, ActionStmt, IfStmt, WhileStmt, LogStmt {
    default int line() {
        return 0;
    }
}
