package com.hexscript.lang.ast;

import com.hexscript.engine.GameContext;
import com.hexscript.lang.EvalError;

import java.util.Map;
import java.util.Objects;
import java.util.function.ToIntFunction;

public record IdentifierExpr(String name) implements Expr {

    private static final Map<String, ToIntFunction<GameContext>> SPECIAL_READERS = Map.of(
            "rows", GameContext::rows,
            "cols", GameContext::cols,
            "currow", GameContext::curRow,
            "curcol", GameContext::curCol,
            "budget", GameContext::budget,
            "deposit", GameContext::deposit,
            "int", GameContext::interest,
            "maxdeposit", GameContext::maxDeposit,
            "random", GameContext::random
    );

    public IdentifierExpr {
        Objects.requireNonNull(name, "name must not be null");
    }

    public static boolean isSpecialVariable(String name) {
        return SPECIAL_READERS.containsKey(name);
    }

    @Override
    public int eval(Map<String, Integer> variables, GameContext ctx) {
        if (variables == null) {
            throw new IllegalArgumentException("variables must not be null");
        }
        ToIntFunction<GameContext> specialReader = SPECIAL_READERS.get(name);
        if (specialReader != null) {
            if (ctx == null) {
                throw new EvalError("GameContext is required to evaluate '" + name + "'");
            }
            return specialReader.applyAsInt(ctx);
        }
        return variables.getOrDefault(name, 0);
    }
}
