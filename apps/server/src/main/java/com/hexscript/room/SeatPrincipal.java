package com.hexscript.room;

import java.security.Principal;
import java.util.Objects;

/**
 * Authenticated seat identity attached to STOMP WebSocket sessions and REST lookups.
 */
public record SeatPrincipal(String roomId, int seatIndex, String seatToken) implements Principal {

    public static final int SPECTATOR_SEAT = -1;

    public SeatPrincipal {
        Objects.requireNonNull(roomId, "roomId must not be null");
        Objects.requireNonNull(seatToken, "seatToken must not be null");
    }

    public boolean isSpectator() {
        return seatIndex == SPECTATOR_SEAT;
    }

    @Override
    public String getName() {
        return seatToken;
    }
}
