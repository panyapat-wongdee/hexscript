package com.hexscript.room;

/**
 * Raised when a seat token is missing, invalid, or does not belong to the target room (HTTP 403).
 */
public class RoomAccessDeniedException extends RuntimeException {
    public RoomAccessDeniedException(String message) {
        super(message);
    }
}
