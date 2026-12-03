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
        int maxStatementsPerTurn,
        Integer minSpawnDistance,
        Integer maxTurns,
        Boolean enableTerrain,
        Boolean fogOfWar,
        Integer territoryWinPercent
) {
    public static final int MIN_GRID_SIZE = 4;
    public static final int MAX_GRID_SIZE = 30;
    public static final int MIN_STATEMENTS_PER_TURN = 100;
    public static final int MAX_STATEMENTS_PER_TURN = 50_000;
    public static final int DEFAULT_MAX_STATEMENTS_PER_TURN = 10_000;
    public static final int DEFAULT_MAX_TURNS = 100;

    public GameConfig(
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
        this(
                rows,
                cols,
                initPlanSeconds,
                planRevSeconds,
                initBudget,
                initCenterDeposit,
                revCost,
                maxDeposit,
                interestPct,
                unlimitedTimers,
                maxStatementsPerTurn,
                null,
                null,
                false,
                false,
                0
        );
    }

    public GameConfig(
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
            int maxStatementsPerTurn,
            Integer minSpawnDistance,
            Integer maxTurns,
            Boolean enableTerrain,
            Boolean fogOfWar
    ) {
        this(
                rows,
                cols,
                initPlanSeconds,
                planRevSeconds,
                initBudget,
                initCenterDeposit,
                revCost,
                maxDeposit,
                interestPct,
                unlimitedTimers,
                maxStatementsPerTurn,
                minSpawnDistance,
                maxTurns,
                enableTerrain,
                fogOfWar,
                0
        );
    }

    public GameConfig(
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
            int maxStatementsPerTurn,
            Integer minSpawnDistance,
            Integer maxTurns
    ) {
        this(
                rows,
                cols,
                initPlanSeconds,
                planRevSeconds,
                initBudget,
                initCenterDeposit,
                revCost,
                maxDeposit,
                interestPct,
                unlimitedTimers,
                maxStatementsPerTurn,
                minSpawnDistance,
                maxTurns,
                false,
                false,
                0
        );
    }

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
        if (maxStatementsPerTurn < MIN_STATEMENTS_PER_TURN || maxStatementsPerTurn > MAX_STATEMENTS_PER_TURN) {
            throw new IllegalArgumentException(
                    "maxStatementsPerTurn must be between " + MIN_STATEMENTS_PER_TURN + " and " + MAX_STATEMENTS_PER_TURN);
        }
        int maxCornerDist = maxCornerDistance(rows, cols);
        minSpawnDistance = minSpawnDistance != null ? minSpawnDistance : defaultMinSpawnDistance(rows, cols);
        if (minSpawnDistance < 1 || minSpawnDistance > maxCornerDist) {
            throw new IllegalArgumentException("minSpawnDistance must be between 1 and " + maxCornerDist);
        }
        maxTurns = maxTurns != null ? maxTurns : DEFAULT_MAX_TURNS;
        if (maxTurns < 0) {
            throw new IllegalArgumentException("maxTurns must be non-negative");
        }
        enableTerrain = Boolean.TRUE.equals(enableTerrain);
        fogOfWar = Boolean.TRUE.equals(fogOfWar);
        territoryWinPercent = territoryWinPercent != null ? territoryWinPercent : 0;
        if (territoryWinPercent != 0 && (territoryWinPercent < 50 || territoryWinPercent > 90)) {
            throw new IllegalArgumentException("territoryWinPercent must be 0 or between 50 and 90");
        }
    }

    public static int maxCornerDistance(int rows, int cols) {
        int[][] corners = {
                {0, 0},
                {0, cols - 1},
                {rows - 1, 0},
                {rows - 1, cols - 1}
        };
        int maxDist = 1;
        for (int i = 0; i < corners.length; i++) {
            for (int j = i + 1; j < corners.length; j++) {
                int dist = HexGrid.shortestDistance(
                        rows,
                        cols,
                        corners[i][0],
                        corners[i][1],
                        corners[j][0],
                        corners[j][1]
                );
                if (dist > maxDist) {
                    maxDist = dist;
                }
            }
        }
        return maxDist;
    }

    public static int defaultMinSpawnDistance(int rows, int cols) {
        int preferred = Math.max(2, (int) Math.ceil(Math.min(rows, cols) * 0.6));
        return Math.min(preferred, maxCornerDistance(rows, cols));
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
                DEFAULT_MAX_STATEMENTS_PER_TURN,
                null,
                null,
                false,
                false,
                0
        );
    }
}
