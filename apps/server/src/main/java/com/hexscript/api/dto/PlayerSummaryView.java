package com.hexscript.api.dto;

import com.hexscript.bot.BotDifficulty;

/**
 * Per-viewer summary of a seat without leaking seat tokens, scripts, or hidden opponent coordinates.
 */
public record PlayerSummaryView(
        int seatIndex,
        String displayName,
        boolean bot,
        BotDifficulty botDifficulty,
        boolean joined,
        boolean submittedInitialPlan,
        boolean autoPlay,
        boolean defeated,
        int budget,
        int ownedRegionCount,
        Integer cityCenterRow,
        Integer cityCenterCol,
        Integer crewRow,
        Integer crewCol
) {
}
