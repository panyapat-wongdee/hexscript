package com.hexscript.bot;

/**
 * AI opponent skill tiers for single-player matches.
 */
public enum BotDifficulty {
    EASY("Easy"),
    NORMAL("Normal"),
    HARD("Hard"),
    EXPERT("Expert");

    private final String displayLabel;

    BotDifficulty(String displayLabel) {
        this.displayLabel = displayLabel;
    }

    public String displayLabel() {
        return displayLabel;
    }
}
