package com.hexscript.api.dto;

import com.hexscript.room.PlaybackSpeed;
import com.hexscript.room.TurnPhase;

import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.TreeMap;

/**
 * Incremental viewer-scoped WebSocket patch pushed during EXECUTING ticks.
 */
public record RoomDeltaMessage(
        String kind,
        String roomId,
        long stateSeq,
        long baseSeq,
        TurnPhase phase,
        int realTurn,
        int totalTurn,
        int activeSeatIndex,
        Integer winnerSeat,
        boolean paused,
        PlaybackSpeed speed,
        Long phaseDeadlineEpochMs,
        List<PlayerSummaryView> players,
        List<TileView> changedTiles,
        List<TurnEventView> appendedEvents,
        Map<String, Integer> myVariables,
        Integer currentExecutingLine,
        MatchStatsSummary postMatchStats,
        Map<Integer, String> revealedPlans,
        boolean forfeitedByDisconnect,
        boolean canContinueVsBot,
        Long evictionDeadlineEpochMs,
        String evictionReason,
        int spectatorCount,
        boolean allowSpectators,
        long serverNowEpochMs,
        List<Boolean> rematchReady,
        String winReason,
        List<Integer> territoryControlStreak
) {
    public RoomDeltaMessage(
            String kind,
            String roomId,
            long stateSeq,
            long baseSeq,
            TurnPhase phase,
            int realTurn,
            int totalTurn,
            int activeSeatIndex,
            Integer winnerSeat,
            boolean paused,
            PlaybackSpeed speed,
            Long phaseDeadlineEpochMs,
            List<PlayerSummaryView> players,
            List<TileView> changedTiles,
            List<TurnEventView> appendedEvents,
            Map<String, Integer> myVariables,
            Integer currentExecutingLine,
            MatchStatsSummary postMatchStats,
            Map<Integer, String> revealedPlans,
            boolean forfeitedByDisconnect,
            boolean canContinueVsBot,
            Long evictionDeadlineEpochMs,
            String evictionReason,
            int spectatorCount,
            boolean allowSpectators,
            long serverNowEpochMs,
            List<Boolean> rematchReady
    ) {
        this(
                kind,
                roomId,
                stateSeq,
                baseSeq,
                phase,
                realTurn,
                totalTurn,
                activeSeatIndex,
                winnerSeat,
                paused,
                speed,
                phaseDeadlineEpochMs,
                players,
                changedTiles,
                appendedEvents,
                myVariables,
                currentExecutingLine,
                postMatchStats,
                revealedPlans,
                forfeitedByDisconnect,
                canContinueVsBot,
                evictionDeadlineEpochMs,
                evictionReason,
                spectatorCount,
                allowSpectators,
                serverNowEpochMs,
                rematchReady,
                null,
                List.of()
        );
    }
    public RoomDeltaMessage(
            String kind,
            String roomId,
            long stateSeq,
            long baseSeq,
            TurnPhase phase,
            int realTurn,
            int totalTurn,
            int activeSeatIndex,
            Integer winnerSeat,
            boolean paused,
            PlaybackSpeed speed,
            Long phaseDeadlineEpochMs,
            List<PlayerSummaryView> players,
            List<TileView> changedTiles,
            List<TurnEventView> appendedEvents,
            Map<String, Integer> myVariables,
            Integer currentExecutingLine,
            MatchStatsSummary postMatchStats,
            Map<Integer, String> revealedPlans,
            boolean forfeitedByDisconnect,
            boolean canContinueVsBot,
            Long evictionDeadlineEpochMs,
            String evictionReason,
            int spectatorCount,
            boolean allowSpectators,
            long serverNowEpochMs
    ) {
        this(
                kind,
                roomId,
                stateSeq,
                baseSeq,
                phase,
                realTurn,
                totalTurn,
                activeSeatIndex,
                winnerSeat,
                paused,
                speed,
                phaseDeadlineEpochMs,
                players,
                changedTiles,
                appendedEvents,
                myVariables,
                currentExecutingLine,
                postMatchStats,
                revealedPlans,
                forfeitedByDisconnect,
                canContinueVsBot,
                evictionDeadlineEpochMs,
                evictionReason,
                spectatorCount,
                allowSpectators,
                serverNowEpochMs,
                List.of(false, false)
        );
    }
    public RoomDeltaMessage(
            String kind,
            String roomId,
            long stateSeq,
            long baseSeq,
            TurnPhase phase,
            int realTurn,
            int totalTurn,
            int activeSeatIndex,
            Integer winnerSeat,
            boolean paused,
            PlaybackSpeed speed,
            Long phaseDeadlineEpochMs,
            List<PlayerSummaryView> players,
            List<TileView> changedTiles,
            List<TurnEventView> appendedEvents,
            Map<String, Integer> myVariables,
            Integer currentExecutingLine,
            MatchStatsSummary postMatchStats,
            Map<Integer, String> revealedPlans,
            boolean forfeitedByDisconnect,
            boolean canContinueVsBot,
            Long evictionDeadlineEpochMs,
            String evictionReason,
            int spectatorCount,
            boolean allowSpectators
    ) {
        this(
                kind,
                roomId,
                stateSeq,
                baseSeq,
                phase,
                realTurn,
                totalTurn,
                activeSeatIndex,
                winnerSeat,
                paused,
                speed,
                phaseDeadlineEpochMs,
                players,
                changedTiles,
                appendedEvents,
                myVariables,
                currentExecutingLine,
                postMatchStats,
                revealedPlans,
                forfeitedByDisconnect,
                canContinueVsBot,
                evictionDeadlineEpochMs,
                evictionReason,
                spectatorCount,
                allowSpectators,
                0L
        );
    }
    public RoomDeltaMessage(
            String kind,
            String roomId,
            long stateSeq,
            long baseSeq,
            TurnPhase phase,
            int realTurn,
            int totalTurn,
            int activeSeatIndex,
            Integer winnerSeat,
            boolean paused,
            PlaybackSpeed speed,
            Long phaseDeadlineEpochMs,
            List<PlayerSummaryView> players,
            List<TileView> changedTiles,
            List<TurnEventView> appendedEvents,
            Map<String, Integer> myVariables,
            Integer currentExecutingLine,
            MatchStatsSummary postMatchStats,
            Map<Integer, String> revealedPlans,
            boolean forfeitedByDisconnect,
            boolean canContinueVsBot,
            Long evictionDeadlineEpochMs,
            String evictionReason
    ) {
        this(
                kind,
                roomId,
                stateSeq,
                baseSeq,
                phase,
                realTurn,
                totalTurn,
                activeSeatIndex,
                winnerSeat,
                paused,
                speed,
                phaseDeadlineEpochMs,
                players,
                changedTiles,
                appendedEvents,
                myVariables,
                currentExecutingLine,
                postMatchStats,
                revealedPlans,
                forfeitedByDisconnect,
                canContinueVsBot,
                evictionDeadlineEpochMs,
                evictionReason,
                0,
                false
        );
    }

    public RoomDeltaMessage(
            String kind,
            String roomId,
            long stateSeq,
            long baseSeq,
            TurnPhase phase,
            int realTurn,
            int totalTurn,
            int activeSeatIndex,
            Integer winnerSeat,
            boolean paused,
            PlaybackSpeed speed,
            Long phaseDeadlineEpochMs,
            List<PlayerSummaryView> players,
            List<TileView> changedTiles,
            List<TurnEventView> appendedEvents,
            Map<String, Integer> myVariables,
            Integer currentExecutingLine,
            MatchStatsSummary postMatchStats,
            Map<Integer, String> revealedPlans
    ) {
        this(
                kind,
                roomId,
                stateSeq,
                baseSeq,
                phase,
                realTurn,
                totalTurn,
                activeSeatIndex,
                winnerSeat,
                paused,
                speed,
                phaseDeadlineEpochMs,
                players,
                changedTiles,
                appendedEvents,
                myVariables,
                currentExecutingLine,
                postMatchStats,
                revealedPlans,
                false,
                false,
                null,
                null,
                0,
                false
        );
    }

    public RoomDeltaMessage {
        kind = (kind == null || kind.isBlank()) ? "DELTA" : kind;
        Objects.requireNonNull(roomId, "roomId must not be null");
        Objects.requireNonNull(phase, "phase must not be null");
        Objects.requireNonNull(speed, "speed must not be null");
        players = players == null ? List.of() : List.copyOf(players);
        changedTiles = changedTiles == null ? List.of() : List.copyOf(changedTiles);
        appendedEvents = appendedEvents == null ? List.of() : List.copyOf(appendedEvents);
        myVariables = myVariables == null ? Map.of() : Collections.unmodifiableMap(new TreeMap<>(myVariables));
        revealedPlans = revealedPlans == null ? null : Collections.unmodifiableMap(new TreeMap<>(revealedPlans));
        territoryControlStreak = territoryControlStreak == null ? List.of() : List.copyOf(territoryControlStreak);
    }
}
