package com.hexscript.api.dto;

/**
 * Request payload to join an existing 2P-Online room as Seat 1.
 */
public record JoinRoomRequest(String playerName) {
    public String resolvedPlayerName() {
        return (playerName == null || playerName.isBlank()) ? "Player 2" : playerName.trim();
    }
}
