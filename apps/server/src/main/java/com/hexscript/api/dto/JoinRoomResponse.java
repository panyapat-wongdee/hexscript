package com.hexscript.api.dto;

import com.hexscript.room.GameMode;
import com.hexscript.room.TurnPhase;

/**
 * Response returned when joining a 2P-Online room as Seat 1.
 */
public record JoinRoomResponse(
        String roomId,
        String seatToken,
        int seatIndex,
        GameMode mode,
        TurnPhase phase
) {
}
