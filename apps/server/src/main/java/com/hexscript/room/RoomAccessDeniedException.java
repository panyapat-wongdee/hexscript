package com.hexscript.room;

/**
 * Raised when a seat token is missing, invalid, or does not belong to the target room (HTTP 403).
 */
public class RoomAccessDeniedException extends RuntimeException {
    private final String errorCode;

    public RoomAccessDeniedException(String message) {
        this("ACCESS_DENIED", message);
    }

    public RoomAccessDeniedException(String errorCode, String message) {
        super(message);
        this.errorCode = (errorCode == null || errorCode.isBlank()) ? "ACCESS_DENIED" : errorCode;
    }

    public String errorCode() {
        return errorCode;
    }
}
