package com.hexscript.room;

/**
 * Raised when creating a new room would exceed the configured active room capacity (HTTP 409).
 */
public class RoomCapacityException extends RuntimeException {
    public RoomCapacityException(String message) {
        super(message);
    }
}
