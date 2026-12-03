package com.hexscript.api.dto;

import com.hexscript.bot.BotDifficulty;

/**
 * Per-viewer summary of a seat without leaking seat tokens, scripts, or hidden opponent coordinates/budget.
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
        Integer budget,
        Integer ownedRegionCount,
        Integer cityCenterRow,
        Integer cityCenterCol,
        Integer crewRow,
        Integer crewCol,
        boolean connected,
        Long disconnectDeadlineEpochMs
) {
    public PlayerSummaryView(
            int seatIndex,
            String displayName,
            boolean bot,
            BotDifficulty botDifficulty,
            boolean joined,
            boolean submittedInitialPlan,
            boolean autoPlay,
            boolean defeated,
            Integer budget,
            Integer ownedRegionCount,
            Integer cityCenterRow,
            Integer cityCenterCol,
            Integer crewRow,
            Integer crewCol
    ) {
        this(
                seatIndex,
                displayName,
                bot,
                botDifficulty,
                joined,
                submittedInitialPlan,
                autoPlay,
                defeated,
                budget,
                ownedRegionCount,
                cityCenterRow,
                cityCenterCol,
                crewRow,
                crewCol,
                true,
                null
        );
    }
}
