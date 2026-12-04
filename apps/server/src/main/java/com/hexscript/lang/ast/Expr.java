package com.hexscript.lang.ast;

import com.hexscript.engine.GameContext;

import java.util.Map;

public sealed interface Expr extends AstNode permits BinaryExpr, BinaryChainExpr, CompareExpr, CompareChainExpr, LogicalExpr, LogicalChainExpr, UnaryNotExpr, UnaryMinusExpr, MathFuncExpr, NumberExpr, IdentifierExpr, InfoExpr {
    int eval(Map<String, Integer> variables, GameContext ctx);
}
