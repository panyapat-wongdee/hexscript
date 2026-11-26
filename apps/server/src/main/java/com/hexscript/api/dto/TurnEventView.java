package com.hexscript.api.dto;

/**
 * Per-viewer projected turn event with Fog-of-War coordinate and message redaction.
 */
public record TurnEventView(
        int turn,
        int seatIndex,
        String type,
        String message,
        Integer row,
        Integer col,
        boolean redacted
) {
}
