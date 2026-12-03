package com.hexscript.api.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * Per-viewer projected turn event with Fog-of-War coordinate and message redaction.
 * Optional post-action delta fields are populated only for post-match replay events.
 */
public record TurnEventView(
        int turn,
        int seatIndex,
        String type,
        String message,
        Integer row,
        Integer col,
        boolean redacted,
        long seq,
        @JsonInclude(JsonInclude.Include.NON_NULL) Integer tileDepositAfter,
        @JsonInclude(JsonInclude.Include.NON_NULL) Integer tileOwnerAfter,
        @JsonInclude(JsonInclude.Include.NON_NULL) String tileTypeAfter,
        @JsonInclude(JsonInclude.Include.NON_NULL) Integer crewRowAfter,
        @JsonInclude(JsonInclude.Include.NON_NULL) Integer crewColAfter,
        @JsonInclude(JsonInclude.Include.NON_NULL) Integer centerRowAfter,
        @JsonInclude(JsonInclude.Include.NON_NULL) Integer centerColAfter,
        @JsonInclude(JsonInclude.Include.NON_NULL) Boolean ruinClaimed
) {
    public TurnEventView(
            int turn,
            int seatIndex,
            String type,
            String message,
            Integer row,
            Integer col,
            boolean redacted,
            long seq
    ) {
        this(turn, seatIndex, type, message, row, col, redacted, seq,
                null, null, null, null, null, null, null, null);
    }

    public TurnEventView(
            int turn,
            int seatIndex,
            String type,
            String message,
            Integer row,
            Integer col,
            boolean redacted
    ) {
        this(turn, seatIndex, type, message, row, col, redacted, 0L);
    }
}
