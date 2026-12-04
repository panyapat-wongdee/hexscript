package com.hexscript.config;

/**
 * Thrown by {@link RequestBodySizeLimitFilter} when a streamed or chunked API request body exceeds the configured byte limit.
 */
public final class RequestPayloadTooLargeException extends RuntimeException {

    public RequestPayloadTooLargeException() {
        super("Request payload exceeds maximum allowed size");
    }
}
