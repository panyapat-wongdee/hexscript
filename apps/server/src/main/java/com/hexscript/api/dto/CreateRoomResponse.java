package com.hexscript.api.dto;

import com.hexscript.room.GameMode;
import com.hexscript.room.TurnPhase;

/**
 * Response returned when creating a room as Seat 0.
 */
public record CreateRoomResponse(
        String roomId,
        String seatToken,
        int seatIndex,
        GameMode mode,
        TurnPhase phase
) {
}
