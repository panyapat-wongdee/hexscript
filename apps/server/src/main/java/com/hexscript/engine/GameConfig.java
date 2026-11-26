package com.hexscript.engine;

/**
 * Validated immutable configuration parameters for a HexScript match.
 */
public record GameConfig(
        int rows,
        int cols,
        int initPlanSeconds,
        int planRevSeconds,
        int initBudget,
        int initCenterDeposit,
        int revCost,
        int maxDeposit,
        int interestPct,
        boolean unlimitedTimers,
        int maxStatementsPerTurn
) {
    public static final int MIN_GRID_SIZE = 4;
    public static final int MAX_GRID_SIZE = 30;
    public static final int MIN_STATEMENTS_PER_TURN = 100;
    public static final int DEFAULT_MAX_STATEMENTS_PER_TURN = 10_000;

    public GameConfig {
        if (rows < MIN_GRID_SIZE || rows > MAX_GRID_SIZE) {
            throw new IllegalArgumentException("rows must be between " + MIN_GRID_SIZE + " and " + MAX_GRID_SIZE);
        }
        if (cols < MIN_GRID_SIZE || cols > MAX_GRID_SIZE) {
            throw new IllegalArgumentException("cols must be between " + MIN_GRID_SIZE + " and " + MAX_GRID_SIZE);
        }
        if (initPlanSeconds < 0) {
            throw new IllegalArgumentException("initPlanSeconds must be non-negative");
        }
        if (planRevSeconds < 0) {
            throw new IllegalArgumentException("planRevSeconds must be non-negative");
        }
        if (initBudget < 0) {
            throw new IllegalArgumentException("initBudget must be non-negative");
        }
        if (initCenterDeposit < 1) {
            throw new IllegalArgumentException("initCenterDeposit must be at least 1");
        }
        if (revCost < 0) {
            throw new IllegalArgumentException("revCost must be non-negative");
        }
        if (maxDeposit < initCenterDeposit) {
            throw new IllegalArgumentException("maxDeposit must be at least initCenterDeposit");
        }
        if (interestPct < 0) {
            throw new IllegalArgumentException("interestPct must be non-negative");
        }
        if (maxStatementsPerTurn < MIN_STATEMENTS_PER_TURN) {
            throw new IllegalArgumentException("maxStatementsPerTurn must be at least " + MIN_STATEMENTS_PER_TURN);
        }
    }

    public static GameConfig defaults() {
        return defaults(true);
    }

    public static GameConfig defaults(boolean unlimitedTimers) {
        return new GameConfig(
                20,
                15,
                300,
                1800,
                10_000,
                100,
                100,
                1_000_000,
                5,
                unlimitedTimers,
                DEFAULT_MAX_STATEMENTS_PER_TURN
        );
    }
}
