package com.hexscript.lang.ast;

import com.hexscript.engine.GameContext;

import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Iterative left-associative comparison chain preventing deep JVM call stacks under {@code -Xss256k}.
 */
public record CompareChainExpr(Expr first, List<Step> steps) implements Expr {

    public record Step(CompareExpr.Operator op, Expr right) {
        public Step {
            Objects.requireNonNull(op, "op must not be null");
            Objects.requireNonNull(right, "right must not be null");
        }
    }

    public CompareChainExpr {
        Objects.requireNonNull(first, "first must not be null");
        Objects.requireNonNull(steps, "steps must not be null");
        if (steps.isEmpty()) {
            throw new IllegalArgumentException("steps must not be empty");
        }
        steps = List.copyOf(steps);
    }

    @Override
    public int eval(Map<String, Integer> variables, GameContext ctx) {
        if (variables == null) {
            throw new IllegalArgumentException("variables must not be null");
        }
        int acc = first.eval(variables, ctx);
        for (Step step : steps) {
            if (ctx != null) {
                ctx.recordExprEval();
            }
            int rv = step.right().eval(variables, ctx);
            acc = CompareExpr.apply(acc, step.op(), rv);
        }
        return acc;
    }
}
