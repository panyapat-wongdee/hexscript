package com.hexscript.api.dto;

import com.hexscript.room.EmoteType;

/**
 * STOMP payload submitted by a joined player on /app/rooms/{roomId}/emote.
 */
public record EmoteRequest(EmoteType emote) {
}
