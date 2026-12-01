package com.hexscript.api.dto;

import com.hexscript.room.GameMode;
import com.hexscript.room.TurnPhase;

import java.util.Objects;

/**
 * Auth response granting a read-only spectator token for an eligible room.
 */
public record SpectateRoomResponse(
        String roomId,
        String spectatorToken,
        int seatIndex,
        GameMode mode,
        TurnPhase phase
) {
    public SpectateRoomResponse {
        Objects.requireNonNull(roomId, "roomId must not be null");
        Objects.requireNonNull(spectatorToken, "spectatorToken must not be null");
        Objects.requireNonNull(mode, "mode must not be null");
        Objects.requireNonNull(phase, "phase must not be null");
    }
}
