package com.hexscript.api.dto;

import com.hexscript.room.PlaybackSpeed;

/**
 * STOMP request payload to pause/resume execution or adjust simulation speed.
 */
public record PlaybackRequest(Boolean paused, PlaybackSpeed speed) {
}
