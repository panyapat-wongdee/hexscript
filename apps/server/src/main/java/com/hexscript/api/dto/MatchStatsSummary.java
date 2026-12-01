package com.hexscript.api.dto;

import java.util.List;

/**
 * Post-match statistics wrapper emitted strictly when phase reaches GAME_OVER.
 */
public record MatchStatsSummary(List<PlayerMatchStatsView> players) {
    public MatchStatsSummary {
        players = players == null ? List.of() : List.copyOf(players);
    }
}
