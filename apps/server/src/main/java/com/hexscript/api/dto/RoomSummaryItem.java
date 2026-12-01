package com.hexscript.api.dto;

import com.hexscript.bot.BotDifficulty;
import com.hexscript.room.GameMode;
import com.hexscript.room.TurnPhase;

import java.util.Objects;

/**
 * Sanitized public lobby metadata for a room shown in the Room Browser without leaking tokens, scripts, or Fog-of-War data.
 */
public record RoomSummaryItem(
        String roomId,
        GameMode mode,
        TurnPhase phase,
        String hostName,
        String guestName,
        BotDifficulty botDifficulty,
        int joinedPlayers,
        int maxPlayers,
        int rows,
        int cols,
        int realTurn,
        long lastActivityEpochMs,
        Long finishedEpochMs,
        boolean allowSpectators,
        int spectatorCount,
        Long evictionDeadlineEpochMs,
        String evictionReason
) {
    public RoomSummaryItem(
            String roomId,
            GameMode mode,
            TurnPhase phase,
            String hostName,
            String guestName,
            BotDifficulty botDifficulty,
            int joinedPlayers,
            int maxPlayers,
            int rows,
            int cols,
            int realTurn,
            long lastActivityEpochMs,
            Long finishedEpochMs,
            boolean allowSpectators,
            int spectatorCount
    ) {
        this(
                roomId,
                mode,
                phase,
                hostName,
                guestName,
                botDifficulty,
                joinedPlayers,
                maxPlayers,
                rows,
                cols,
                realTurn,
                lastActivityEpochMs,
                finishedEpochMs,
                allowSpectators,
                spectatorCount,
                null,
                null
        );
    }

    public RoomSummaryItem(
            String roomId,
            GameMode mode,
            TurnPhase phase,
            String hostName,
            String guestName,
            BotDifficulty botDifficulty,
            int joinedPlayers,
            int maxPlayers,
            int rows,
            int cols,
            int realTurn,
            long lastActivityEpochMs,
            Long finishedEpochMs
    ) {
        this(
                roomId,
                mode,
                phase,
                hostName,
                guestName,
                botDifficulty,
                joinedPlayers,
                maxPlayers,
                rows,
                cols,
                realTurn,
                lastActivityEpochMs,
                finishedEpochMs,
                false,
                0
        );
    }

    public RoomSummaryItem {
        Objects.requireNonNull(roomId, "roomId must not be null");
        Objects.requireNonNull(mode, "mode must not be null");
        Objects.requireNonNull(phase, "phase must not be null");
    }
}
