package com.hexscript.api.dto;

import com.hexscript.bot.BotDifficulty;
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
        Boolean unlimitedTimers
) {
    public CreateRoomRequest(GameMode mode, String playerName, BotDifficulty botDifficulty, GameConfig config) {
        this(mode, playerName, botDifficulty, config, null);
    }

    public GameMode resolvedMode() {
        return mode != null ? mode : GameMode.ONE_PLAYER_BOT;
    }

    public String resolvedPlayerName() {
        return (playerName == null || playerName.isBlank()) ? "Player 1" : playerName.trim();
    }

    public BotDifficulty resolvedBotDifficulty() {
        return botDifficulty != null ? botDifficulty : BotDifficulty.BALANCED;
    }

    public GameConfig resolvedConfig() {
        if (config != null) {
            if (unlimitedTimers != null && config.unlimitedTimers() != unlimitedTimers) {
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
                        unlimitedTimers,
                        config.maxStatementsPerTurn()
                );
            }
            return config;
        }
        boolean timersUnlimited = unlimitedTimers != null ? unlimitedTimers : true;
        return GameConfig.defaults(timersUnlimited);
    }
}
