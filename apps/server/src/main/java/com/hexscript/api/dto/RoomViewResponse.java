package com.hexscript.api.dto;

import com.hexscript.engine.GameConfig;
import com.hexscript.room.GameMode;
import com.hexscript.room.PlaybackSpeed;
import com.hexscript.room.TurnPhase;

import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.TreeMap;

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
        List<TurnEventView> recentEvents,
        Map<String, Integer> myVariables,
        Integer currentExecutingLine,
        String kind,
        long stateSeq,
        MatchStatsSummary postMatchStats,
        Map<Integer, String> revealedPlans,
        boolean allowSpectators,
        int spectatorCount,
        boolean forfeitedByDisconnect,
        boolean canContinueVsBot,
        Long evictionDeadlineEpochMs,
        String evictionReason,
        long serverNowEpochMs
) {
    public RoomViewResponse(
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
            List<TurnEventView> recentEvents,
            Map<String, Integer> myVariables,
            Integer currentExecutingLine,
            String kind,
            long stateSeq,
            MatchStatsSummary postMatchStats,
            Map<Integer, String> revealedPlans,
            boolean allowSpectators,
            int spectatorCount,
            boolean forfeitedByDisconnect,
            boolean canContinueVsBot,
            Long evictionDeadlineEpochMs,
            String evictionReason
    ) {
        this(
                roomId,
                mode,
                phase,
                viewerSeat,
                realTurn,
                totalTurn,
                activeSeatIndex,
                winnerSeat,
                paused,
                speed,
                unlimitedTimers,
                phaseDeadlineEpochMs,
                rows,
                cols,
                config,
                myPlan,
                players,
                tiles,
                recentEvents,
                myVariables,
                currentExecutingLine,
                kind,
                stateSeq,
                postMatchStats,
                revealedPlans,
                allowSpectators,
                spectatorCount,
                forfeitedByDisconnect,
                canContinueVsBot,
                evictionDeadlineEpochMs,
                evictionReason,
                0L
        );
    }
    public RoomViewResponse(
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
            List<TurnEventView> recentEvents,
            Map<String, Integer> myVariables,
            Integer currentExecutingLine,
            String kind,
            long stateSeq,
            MatchStatsSummary postMatchStats,
            Map<Integer, String> revealedPlans,
            boolean allowSpectators,
            int spectatorCount
    ) {
        this(
                roomId,
                mode,
                phase,
                viewerSeat,
                realTurn,
                totalTurn,
                activeSeatIndex,
                winnerSeat,
                paused,
                speed,
                unlimitedTimers,
                phaseDeadlineEpochMs,
                rows,
                cols,
                config,
                myPlan,
                players,
                tiles,
                recentEvents,
                myVariables,
                currentExecutingLine,
                kind,
                stateSeq,
                postMatchStats,
                revealedPlans,
                allowSpectators,
                spectatorCount,
                false,
                false,
                null,
                null
        );
    }

    public RoomViewResponse(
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
        this(
                roomId,
                mode,
                phase,
                viewerSeat,
                realTurn,
                totalTurn,
                activeSeatIndex,
                winnerSeat,
                paused,
                speed,
                unlimitedTimers,
                phaseDeadlineEpochMs,
                rows,
                cols,
                config,
                myPlan,
                players,
                tiles,
                recentEvents,
                Map.of(),
                null,
                "SNAPSHOT",
                0L,
                null,
                null,
                false,
                0
        );
    }

    public RoomViewResponse(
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
            List<TurnEventView> recentEvents,
            Map<String, Integer> myVariables,
            Integer currentExecutingLine
    ) {
        this(
                roomId,
                mode,
                phase,
                viewerSeat,
                realTurn,
                totalTurn,
                activeSeatIndex,
                winnerSeat,
                paused,
                speed,
                unlimitedTimers,
                phaseDeadlineEpochMs,
                rows,
                cols,
                config,
                myPlan,
                players,
                tiles,
                recentEvents,
                myVariables,
                currentExecutingLine,
                "SNAPSHOT",
                0L,
                null,
                null,
                false,
                0
        );
    }

    public RoomViewResponse(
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
            List<TurnEventView> recentEvents,
            Map<String, Integer> myVariables,
            Integer currentExecutingLine,
            String kind,
            long stateSeq,
            MatchStatsSummary postMatchStats,
            Map<Integer, String> revealedPlans
    ) {
        this(
                roomId,
                mode,
                phase,
                viewerSeat,
                realTurn,
                totalTurn,
                activeSeatIndex,
                winnerSeat,
                paused,
                speed,
                unlimitedTimers,
                phaseDeadlineEpochMs,
                rows,
                cols,
                config,
                myPlan,
                players,
                tiles,
                recentEvents,
                myVariables,
                currentExecutingLine,
                kind,
                stateSeq,
                postMatchStats,
                revealedPlans,
                false,
                0
        );
    }

    public RoomViewResponse {
        Objects.requireNonNull(roomId, "roomId must not be null");
        Objects.requireNonNull(mode, "mode must not be null");
        Objects.requireNonNull(phase, "phase must not be null");
        Objects.requireNonNull(speed, "speed must not be null");
        Objects.requireNonNull(config, "config must not be null");
        players = players == null ? List.of() : List.copyOf(players);
        tiles = tiles == null ? List.of() : List.copyOf(tiles);
        recentEvents = recentEvents == null ? List.of() : List.copyOf(recentEvents);
        myVariables = myVariables == null ? Map.of() : Collections.unmodifiableMap(new TreeMap<>(myVariables));
        kind = (kind == null || kind.isBlank()) ? "SNAPSHOT" : kind;
        revealedPlans = revealedPlans == null ? null : Collections.unmodifiableMap(new TreeMap<>(revealedPlans));
    }
}
