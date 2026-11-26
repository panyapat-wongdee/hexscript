package com.hexscript.room;

/**
 * Raised when a room operation violates current phase, turn ownership, or budget constraints (HTTP 409).
 */
public class IllegalRoomStateException extends RuntimeException {
    public IllegalRoomStateException(String message) {
        super(message);
    }
}
