package com.hexscript.room;

/**
 * Raised when joining a room that is full or does not accept a second human player (HTTP 409).
 */
public class RoomJoinException extends RuntimeException {
    public RoomJoinException(String message) {
        super(message);
    }
}
