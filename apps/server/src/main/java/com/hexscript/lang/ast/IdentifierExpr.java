package com.hexscript.lang.ast;

import com.hexscript.engine.GameContext;
import com.hexscript.lang.EvalError;

import java.util.Map;
import java.util.Objects;
import java.util.function.ToIntFunction;

public record IdentifierExpr(String name) implements Expr {

    private static final Map<String, ToIntFunction<GameContext>> SPECIAL_READERS = Map.ofEntries(
            Map.entry("rows", GameContext::rows),
            Map.entry("cols", GameContext::cols),
            Map.entry("currow", GameContext::curRow),
            Map.entry("curcol", GameContext::curCol),
            Map.entry("budget", GameContext::budget),
            Map.entry("deposit", GameContext::deposit),
            Map.entry("int", GameContext::interest),
            Map.entry("maxdeposit", GameContext::maxDeposit),
            Map.entry("random", GameContext::random),
            Map.entry("turn", GameContext::turn),
            Map.entry("centerrow", GameContext::centerRow),
            Map.entry("centercol", GameContext::centerCol),
            Map.entry("terrain", GameContext::terrainCode),
            Map.entry("owner", GameContext::ownerCode),
            Map.entry("centerdeposit", GameContext::centerDeposit),
            Map.entry("ownedcount", GameContext::ownedCount)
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
        if (ctx != null) {
            ctx.recordExprEval();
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
