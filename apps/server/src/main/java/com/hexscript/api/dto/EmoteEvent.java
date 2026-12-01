package com.hexscript.api.dto;

import com.hexscript.room.EmoteType;

import java.util.Objects;

/**
 * Ephemeral emote notification pushed to /user/queue/emotes.
 */
public record EmoteEvent(
        int seatIndex,
        String senderName,
        EmoteType emote,
        long sentEpochMs
) {
    public EmoteEvent {
        Objects.requireNonNull(senderName, "senderName must not be null");
        Objects.requireNonNull(emote, "emote must not be null");
    }
}
