package com.hexscript.api.dto;

import com.hexscript.engine.GameConfig;
import com.hexscript.room.GameMode;

import java.util.List;
import java.util.Map;

public record MatchReplayResponse(
        String version,
        String roomId,
        GameMode mode,
        GameConfig config,
        long recordedAtEpochMs,
        Integer winnerSeat,
        String winReason,
        List<PlayerSummaryView> players,
        List<TileView> initialTiles,
        List<TurnEventView> events,
        Map<Integer, String> finalPlans,
        boolean truncated
) {
    public MatchReplayResponse(
            String version,
            String roomId,
            GameMode mode,
            GameConfig config,
            long recordedAtEpochMs,
            Integer winnerSeat,
            String winReason,
            List<PlayerSummaryView> players,
            List<TileView> initialTiles,
            List<TurnEventView> events,
            Map<Integer, String> finalPlans
    ) {
        this(version, roomId, mode, config, recordedAtEpochMs, winnerSeat, winReason,
                players, initialTiles, events, finalPlans, false);
    }
}
