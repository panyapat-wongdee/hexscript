package com.hexscript.room;

/**
 * Thrown when room creation is attempted after graceful server shutdown has started.
 */
public class ServerShuttingDownException extends RuntimeException {

    public ServerShuttingDownException(String message) {
        super(message);
    }
}
