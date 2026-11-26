package com.hexscript.room;

/**
 * Raised when a requested room ID does not exist or has been evicted (HTTP 404).
 */
public class RoomNotFoundException extends RuntimeException {
    public RoomNotFoundException(String message) {
        super(message);
    }
}
