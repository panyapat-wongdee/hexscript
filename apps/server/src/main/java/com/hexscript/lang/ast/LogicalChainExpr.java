package com.hexscript.lang.ast;

import com.hexscript.engine.GameContext;

import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Iterative short-circuiting logical chain ({@code &&} or {@code ||}) preventing deep JVM call stacks.
 */
public record LogicalChainExpr(LogicalExpr.Operator op, List<Expr> operands) implements Expr {

    public LogicalChainExpr {
        Objects.requireNonNull(op, "op must not be null");
        Objects.requireNonNull(operands, "operands must not be null");
        if (operands.size() < 2) {
            throw new IllegalArgumentException("operands must contain at least 2 expressions");
        }
        operands = List.copyOf(operands);
    }

    @Override
    public int eval(Map<String, Integer> variables, GameContext ctx) {
        if (variables == null) {
            throw new IllegalArgumentException("variables must not be null");
        }
        if (ctx != null) {
            ctx.recordExprEval();
        }
        int acc = operands.get(0).eval(variables, ctx) > 0 ? 1 : 0;
        for (int i = 1; i < operands.size(); i++) {
            if (i > 1 && ctx != null) {
                ctx.recordExprEval();
            }
            if (op == LogicalExpr.Operator.AND) {
                if (acc == 0) {
                    return 0;
                }
                acc = operands.get(i).eval(variables, ctx) > 0 ? 1 : 0;
            } else {
                if (acc == 1) {
                    return 1;
                }
                acc = operands.get(i).eval(variables, ctx) > 0 ? 1 : 0;
            }
        }
        return acc;
    }
}
