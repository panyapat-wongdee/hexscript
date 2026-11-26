package com.hexscript.api.dto;

import com.hexscript.engine.GameConfig;
import com.hexscript.room.GameMode;
import com.hexscript.room.PlaybackSpeed;
import com.hexscript.room.TurnPhase;

import java.util.List;
import java.util.Objects;

/**
 * Leak-proof, viewer-scoped room snapshot pushed to a single seat over REST or STOMP /user/queue/state.
 */
public record RoomViewResponse(
        String roomId,
        GameMode mode,
        TurnPhase phase,
        int viewerSeat,
        int realTurn,
        int totalTurn,
        int activeSeatIndex,
        Integer winnerSeat,
        boolean paused,
        PlaybackSpeed speed,
        boolean unlimitedTimers,
        Long phaseDeadlineEpochMs,
        int rows,
        int cols,
        GameConfig config,
        String myPlan,
        List<PlayerSummaryView> players,
        List<TileView> tiles,
        List<TurnEventView> recentEvents
) {
    public RoomViewResponse {
        Objects.requireNonNull(roomId, "roomId must not be null");
        Objects.requireNonNull(mode, "mode must not be null");
        Objects.requireNonNull(phase, "phase must not be null");
        Objects.requireNonNull(speed, "speed must not be null");
        Objects.requireNonNull(config, "config must not be null");
        players = players == null ? List.of() : List.copyOf(players);
        tiles = tiles == null ? List.of() : List.copyOf(tiles);
        recentEvents = recentEvents == null ? List.of() : List.copyOf(recentEvents);
    }
}
