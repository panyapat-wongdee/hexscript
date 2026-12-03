package com.hexscript.room;

/**
 * Raised when a room operation violates current phase, turn ownership, or budget constraints (HTTP 409).
 */
public class IllegalRoomStateException extends RuntimeException {
    private final String errorCode;

    public IllegalRoomStateException(String message) {
        this("ILLEGAL_ROOM_STATE", message);
    }

    public IllegalRoomStateException(String errorCode, String message) {
        super(message);
        this.errorCode = (errorCode == null || errorCode.isBlank()) ? "ILLEGAL_ROOM_STATE" : errorCode;
    }

    public String errorCode() {
        return errorCode;
    }
}
