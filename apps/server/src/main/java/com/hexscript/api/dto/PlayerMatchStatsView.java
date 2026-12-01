package com.hexscript.api.dto;

/**
 * Per-seat combat, economy, and territory peak statistics exposed on GAME_OVER.
 */
public record PlayerMatchStatsView(
        int seatIndex,
        int shotsFired,
        long totalDamageDealt,
        long totalInvested,
        long totalCollected,
        int peakOwnedRegions,
        int peakBudget
) {
}
