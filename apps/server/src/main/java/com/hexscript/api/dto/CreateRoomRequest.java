package com.hexscript.api.dto;

import com.hexscript.bot.BotDifficulty;
import com.hexscript.bot.BotPersonality;
import com.hexscript.engine.GameConfig;
import com.hexscript.room.GameMode;

/**
 * Request payload to create a new 1P-vs-Bot or 2P-Online match room.
 */
public record CreateRoomRequest(
        GameMode mode,
        String playerName,
        BotDifficulty botDifficulty,
        GameConfig config,
        Boolean unlimitedTimers,
        Boolean allowSpectators,
        BotPersonality botPersonality
) {
    public CreateRoomRequest(GameMode mode, String playerName, BotDifficulty botDifficulty, GameConfig config) {
        this(mode, playerName, botDifficulty, config, null, null, null);
    }

    public CreateRoomRequest(
            GameMode mode,
            String playerName,
            BotDifficulty botDifficulty,
            GameConfig config,
            Boolean unlimitedTimers
    ) {
        this(mode, playerName, botDifficulty, config, unlimitedTimers, null, null);
    }

    public CreateRoomRequest(
            GameMode mode,
            String playerName,
            BotDifficulty botDifficulty,
            GameConfig config,
            Boolean unlimitedTimers,
            Boolean allowSpectators
    ) {
        this(mode, playerName, botDifficulty, config, unlimitedTimers, allowSpectators, null);
    }

    public GameMode resolvedMode() {
        return mode != null ? mode : GameMode.ONE_PLAYER_BOT;
    }

    public boolean resolvedAllowSpectators() {
        if (allowSpectators != null) {
            return allowSpectators;
        }
        return resolvedMode() == GameMode.ONE_PLAYER_BOT
                && !Boolean.TRUE.equals(resolvedConfig().fogOfWar());
    }

    public String resolvedPlayerName() {
        return GameConfig.sanitizeDisplayName(playerName, "Player 1");
    }

    public BotDifficulty resolvedBotDifficulty() {
        return botDifficulty != null ? botDifficulty : BotDifficulty.NORMAL;
    }

    public BotPersonality resolvedBotPersonality() {
        return botPersonality != null ? botPersonality : BotPersonality.BALANCED;
    }

    public GameConfig resolvedConfig() {
        boolean forceFog = resolvedMode() == GameMode.TWO_PLAYER_ONLINE;
        if (config != null) {
            boolean targetUnlimitedTimers = unlimitedTimers != null ? unlimitedTimers : config.unlimitedTimers();
            boolean targetFogOfWar = forceFog || Boolean.TRUE.equals(config.fogOfWar());
            if (config.unlimitedTimers() != targetUnlimitedTimers
                    || !Boolean.valueOf(targetFogOfWar).equals(config.fogOfWar())) {
                return new GameConfig(
                        config.rows(),
                        config.cols(),
                        config.initPlanSeconds(),
                        config.planRevSeconds(),
                        config.initBudget(),
                        config.initCenterDeposit(),
                        config.revCost(),
                        config.maxDeposit(),
                        config.interestPct(),
                        targetUnlimitedTimers,
                        config.maxStatementsPerTurn(),
                        config.minSpawnDistance(),
                        config.maxTurns(),
                        config.enableTerrain(),
                        targetFogOfWar,
                        config.territoryWinPercent(),
                        config.maxActionsPerTurn(),
                        config.secondPlayerBudgetBonusPct()
                );
            }
            return config;
        }
        boolean timersUnlimited = unlimitedTimers != null ? unlimitedTimers : true;
        GameConfig base = GameConfig.defaults(timersUnlimited);
        if (forceFog && !Boolean.TRUE.equals(base.fogOfWar())) {
            return new GameConfig(
                    base.rows(),
                    base.cols(),
                    base.initPlanSeconds(),
                    base.planRevSeconds(),
                    base.initBudget(),
                    base.initCenterDeposit(),
                    base.revCost(),
                    base.maxDeposit(),
                    base.interestPct(),
                    base.unlimitedTimers(),
                    base.maxStatementsPerTurn(),
                    base.minSpawnDistance(),
                    base.maxTurns(),
                    base.enableTerrain(),
                    true,
                    base.territoryWinPercent(),
                    base.maxActionsPerTurn(),
                    base.secondPlayerBudgetBonusPct()
            );
        }
        return base;
    }
}
