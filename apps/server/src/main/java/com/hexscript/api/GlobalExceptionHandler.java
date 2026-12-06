package com.hexscript.api;

import com.hexscript.api.dto.ApiErrorResponse;
import com.hexscript.config.RequestBodySizeLimitFilter;
import com.hexscript.config.RequestPayloadTooLargeException;
import com.hexscript.room.IllegalRoomStateException;
import com.hexscript.room.InvalidPlanException;
import com.hexscript.room.RoomAccessDeniedException;
import com.hexscript.room.RoomCapacityException;
import com.hexscript.room.RoomJoinException;
import com.hexscript.room.RoomNotFoundException;
import com.hexscript.room.ServerShuttingDownException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MissingRequestHeaderException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

/**
 * Translates domain, authorization, and payload exceptions into structured {@link ApiErrorResponse} HTTP replies.
 */
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler(ServerShuttingDownException.class)
    public ResponseEntity<ApiErrorResponse> handleServerShuttingDown(ServerShuttingDownException ex) {
        return build(HttpStatus.SERVICE_UNAVAILABLE, "SERVER_RESTARTING", ex.getMessage());
    }

    @ExceptionHandler(RoomNotFoundException.class)
    public ResponseEntity<ApiErrorResponse> handleRoomNotFound(RoomNotFoundException ex) {
        return build(HttpStatus.NOT_FOUND, "ROOM_NOT_FOUND", ex.getMessage());
    }

    @ExceptionHandler(RoomAccessDeniedException.class)
    public ResponseEntity<ApiErrorResponse> handleAccessDenied(RoomAccessDeniedException ex) {
        return build(HttpStatus.FORBIDDEN, "ACCESS_DENIED", ex.getMessage());
    }

    @ExceptionHandler(MissingRequestHeaderException.class)
    public ResponseEntity<ApiErrorResponse> handleMissingHeader(MissingRequestHeaderException ex) {
        if ("X-Seat-Token".equalsIgnoreCase(ex.getHeaderName())) {
            return build(HttpStatus.FORBIDDEN, "ACCESS_DENIED", "Missing required header: " + ex.getHeaderName());
        }
        return build(HttpStatus.BAD_REQUEST, "BAD_REQUEST", ex.getMessage());
    }

    @ExceptionHandler(RoomJoinException.class)
    public ResponseEntity<ApiErrorResponse> handleRoomJoin(RoomJoinException ex) {
        return build(HttpStatus.CONFLICT, "ROOM_JOIN_CONFLICT", ex.getMessage());
    }

    @ExceptionHandler(RoomCapacityException.class)
    public ResponseEntity<ApiErrorResponse> handleRoomCapacity(RoomCapacityException ex) {
        return build(HttpStatus.CONFLICT, "ROOM_CAPACITY_REACHED", ex.getMessage());
    }

    @ExceptionHandler(IllegalRoomStateException.class)
    public ResponseEntity<ApiErrorResponse> handleIllegalRoomState(IllegalRoomStateException ex) {
        return build(HttpStatus.CONFLICT, ex.errorCode(), ex.getMessage());
    }

    @ExceptionHandler(InvalidPlanException.class)
    public ResponseEntity<ApiErrorResponse> handleInvalidPlan(InvalidPlanException ex) {
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(new ApiErrorResponse(HttpStatus.BAD_REQUEST.value(), "INVALID_PLAN",
                        ex.getMessage(), ex.diagnostics()));
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<ApiErrorResponse> handleIllegalArgument(IllegalArgumentException ex) {
        return build(HttpStatus.BAD_REQUEST, "BAD_REQUEST", ex.getMessage());
    }

    @ExceptionHandler(RequestPayloadTooLargeException.class)
    public ResponseEntity<ApiErrorResponse> handlePayloadTooLarge(RequestPayloadTooLargeException ex) {
        return build(HttpStatus.valueOf(413), "PAYLOAD_TOO_LARGE",
                "Request payload exceeds maximum allowed size.");
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiErrorResponse> handleUnreadableJson(HttpMessageNotReadableException ex) {
        if (RequestBodySizeLimitFilter.hasPayloadTooLargeCause(ex)) {
            return build(HttpStatus.valueOf(413), "PAYLOAD_TOO_LARGE",
                    "Request payload exceeds maximum allowed size.");
        }
        String safeConfigError = extractSafeIllegalArgumentMessage(ex);
        if (safeConfigError != null) {
            return build(HttpStatus.BAD_REQUEST, "BAD_REQUEST", safeConfigError);
        }
        log.debug("Unreadable JSON request payload", ex);
        return build(HttpStatus.BAD_REQUEST, "BAD_REQUEST", "Malformed JSON request payload");
    }

    private static String extractSafeIllegalArgumentMessage(Throwable ex) {
        Throwable current = ex;
        int depth = 0;
        while (current != null && depth < 12) {
            if (current instanceof IllegalArgumentException iae) {
                String safe = sanitizeValidationMessage(iae.getMessage());
                if (safe != null) {
                    return safe;
                }
            }
            if ("ValueInstantiationException".equals(current.getClass().getSimpleName())) {
                String msg = current.getMessage();
                if (msg != null) {
                    int problemIdx = msg.indexOf("problem: ");
                    if (problemIdx >= 0) {
                        String rest = msg.substring(problemIdx + "problem: ".length());
                        int newlineIdx = rest.indexOf('\n');
                        String candidate = newlineIdx >= 0 ? rest.substring(0, newlineIdx) : rest;
                        String safe = sanitizeValidationMessage(candidate);
                        if (safe != null) {
                            return safe;
                        }
                    }
                }
            }
            current = current.getCause();
            depth++;
        }
        return null;
    }

    private static String sanitizeValidationMessage(String msg) {
        if (msg == null) {
            return null;
        }
        String trimmed = msg.trim();
        if (trimmed.isEmpty() || trimmed.length() > 160
                || trimmed.contains("com.") || trimmed.contains("java.")
                || trimmed.contains("tools.jackson") || trimmed.contains("org.") || trimmed.contains("jakarta.")) {
            return null;
        }
        return trimmed;
    }

    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    public ResponseEntity<ApiErrorResponse> handleTypeMismatch(MethodArgumentTypeMismatchException ex) {
        String paramName = ex.getName() != null ? ex.getName() : "parameter";
        return build(HttpStatus.BAD_REQUEST, "BAD_REQUEST", "Invalid request parameter: " + paramName);
    }

    @ExceptionHandler(NoResourceFoundException.class)
    public ResponseEntity<ApiErrorResponse> handleNoResourceFound(NoResourceFoundException ex) {
        return build(HttpStatus.NOT_FOUND, "NOT_FOUND", "Resource not found");
    }

    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    public ResponseEntity<ApiErrorResponse> handleMethodNotSupported(HttpRequestMethodNotSupportedException ex) {
        return build(HttpStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED", "HTTP method not supported");
    }

    @ExceptionHandler(HttpMediaTypeNotSupportedException.class)
    public ResponseEntity<ApiErrorResponse> handleMediaTypeNotSupported(HttpMediaTypeNotSupportedException ex) {
        return build(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "UNSUPPORTED_MEDIA_TYPE", "Unsupported content type");
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiErrorResponse> handleUnexpected(Exception ex) {
        if (RequestBodySizeLimitFilter.hasPayloadTooLargeCause(ex)) {
            return build(HttpStatus.valueOf(413), "PAYLOAD_TOO_LARGE",
                    "Request payload exceeds maximum allowed size.");
        }
        log.error("Unhandled REST controller exception", ex);
        return build(HttpStatus.INTERNAL_SERVER_ERROR, "INTERNAL_ERROR", "Internal server error");
    }

    private static ResponseEntity<ApiErrorResponse> build(HttpStatus status, String error, String message) {
        return ResponseEntity.status(status).body(ApiErrorResponse.of(status.value(), error, message));
    }
}
