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
        Integer territoryWinPercent,
        Integer maxActionsPerTurn,
        Integer secondPlayerBudgetBonusPct
) {
    public static final int MIN_GRID_SIZE = 4;
    public static final int MAX_GRID_SIZE = 30;
    public static final int MIN_STATEMENTS_PER_TURN = 100;
    public static final int MAX_STATEMENTS_PER_TURN = 50_000;
    public static final int DEFAULT_MAX_STATEMENTS_PER_TURN = 10_000;
    public static final int DEFAULT_MAX_TURNS = 45;
    public static final int MIN_TERRITORY_WIN_PERCENT = 40;
    public static final int MAX_TERRITORY_WIN_PERCENT = 90;
    public static final int DEFAULT_MAX_ACTIONS_PER_TURN = 10;
    public static final int MAX_ACTIONS_PER_TURN_LIMIT = 100;
    public static final int DEFAULT_SECOND_PLAYER_BUDGET_BONUS_PCT = 10;
    public static final int MAX_SECOND_PLAYER_BUDGET_BONUS_PCT = 50;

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
                0,
                0,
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
                0,
                0,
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
            Boolean fogOfWar,
            Integer territoryWinPercent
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
                territoryWinPercent,
                0,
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
                0,
                0,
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
        if (initPlanSeconds < 0 || initPlanSeconds > 3_600) {
            throw new IllegalArgumentException("initPlanSeconds must be between 0 and 3600");
        }
        if (planRevSeconds < 0 || planRevSeconds > 3_600) {
            throw new IllegalArgumentException("planRevSeconds must be between 0 and 3600");
        }
        if (!unlimitedTimers && (initPlanSeconds < 1 || planRevSeconds < 1)) {
            throw new IllegalArgumentException("initPlanSeconds and planRevSeconds must be at least 1 when timers are enabled");
        }
        if (initBudget < 0 || initBudget > 1_000_000) {
            throw new IllegalArgumentException("initBudget must be between 0 and 1000000");
        }
        if (initCenterDeposit < 1 || initCenterDeposit > 100_000) {
            throw new IllegalArgumentException("initCenterDeposit must be between 1 and 100000");
        }
        if (revCost < 0 || revCost > 100_000) {
            throw new IllegalArgumentException("revCost must be between 0 and 100000");
        }
        if (maxDeposit < initCenterDeposit || maxDeposit > 10_000_000) {
            throw new IllegalArgumentException("maxDeposit must be between initCenterDeposit and 10000000");
        }
        if (interestPct < 0 || interestPct > 100) {
            throw new IllegalArgumentException("interestPct must be between 0 and 100");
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
        if (maxTurns < 0 || maxTurns > 500) {
            throw new IllegalArgumentException("maxTurns must be between 0 and 500");
        }
        enableTerrain = Boolean.TRUE.equals(enableTerrain);
        fogOfWar = Boolean.TRUE.equals(fogOfWar);
        territoryWinPercent = territoryWinPercent != null ? territoryWinPercent : 0;
        if (territoryWinPercent != 0
                && (territoryWinPercent < MIN_TERRITORY_WIN_PERCENT || territoryWinPercent > MAX_TERRITORY_WIN_PERCENT)) {
            throw new IllegalArgumentException(
                    "territoryWinPercent must be 0 or between "
                            + MIN_TERRITORY_WIN_PERCENT + " and " + MAX_TERRITORY_WIN_PERCENT);
        }
        maxActionsPerTurn = maxActionsPerTurn != null ? maxActionsPerTurn : DEFAULT_MAX_ACTIONS_PER_TURN;
        if (maxActionsPerTurn < 0 || maxActionsPerTurn > MAX_ACTIONS_PER_TURN_LIMIT) {
            throw new IllegalArgumentException(
                    "maxActionsPerTurn must be 0 or between 1 and " + MAX_ACTIONS_PER_TURN_LIMIT);
        }
        secondPlayerBudgetBonusPct = secondPlayerBudgetBonusPct != null
                ? secondPlayerBudgetBonusPct
                : DEFAULT_SECOND_PLAYER_BUDGET_BONUS_PCT;
        if (secondPlayerBudgetBonusPct < 0 || secondPlayerBudgetBonusPct > MAX_SECOND_PLAYER_BUDGET_BONUS_PCT) {
            throw new IllegalArgumentException(
                    "secondPlayerBudgetBonusPct must be between 0 and " + MAX_SECOND_PLAYER_BUDGET_BONUS_PCT);
        }
    }

    public static String sanitizeDisplayName(String raw, String fallback) {
        if (raw == null) {
            return fallback;
        }
        StringBuilder sb = new StringBuilder(raw.length());
        for (int i = 0; i < raw.length(); i++) {
            char c = raw.charAt(i);
            if (!Character.isISOControl(c)) {
                sb.append(c);
            }
        }
        String cleaned = sb.toString().trim();
        if (cleaned.isEmpty()) {
            return fallback;
        }
        return cleaned.length() > 24 ? cleaned.substring(0, 24).trim() : cleaned;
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
                14,
                14,
                180,
                60,
                2_000,
                400,
                80,
                25_000,
                3,
                unlimitedTimers,
                DEFAULT_MAX_STATEMENTS_PER_TURN,
                null,
                DEFAULT_MAX_TURNS,
                true,
                false,
                55,
                DEFAULT_MAX_ACTIONS_PER_TURN,
                DEFAULT_SECOND_PLAYER_BUDGET_BONUS_PCT
        );
    }
}
