package com.hexscript.api.dto;

import com.hexscript.bot.BotDifficulty;

/**
 * Request payload to convert an open 2P-Online lobby into a 1P-vs-Bot match.
 */
public record BotFillRequest(BotDifficulty botDifficulty) {
    public BotDifficulty resolvedBotDifficulty() {
        return botDifficulty != null ? botDifficulty : BotDifficulty.NORMAL;
    }
}
