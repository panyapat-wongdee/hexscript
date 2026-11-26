package com.hexscript.api.dto;

/**
 * STOMP request payload to toggle automatic turn execution for the caller's seat.
 */
public record AutoPlayRequest(boolean enabled) {
}
