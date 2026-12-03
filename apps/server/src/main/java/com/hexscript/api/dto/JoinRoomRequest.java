package com.hexscript.api.dto;

import com.hexscript.engine.GameConfig;

/**
 * Request payload to join an existing 2P-Online room as Seat 1.
 */
public record JoinRoomRequest(String playerName) {
    public String resolvedPlayerName() {
        return GameConfig.sanitizeDisplayName(playerName, "Player 2");
    }
}
