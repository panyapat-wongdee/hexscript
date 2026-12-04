package com.hexscript.api;

import com.hexscript.api.dto.ApiErrorResponse;
import com.hexscript.room.IllegalRoomStateException;
import com.hexscript.room.InvalidPlanException;
import com.hexscript.room.RoomAccessDeniedException;
import com.hexscript.room.RoomCapacityException;
import com.hexscript.room.RoomJoinException;
import com.hexscript.room.RoomNotFoundException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MissingRequestHeaderException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

/**
 * Translates domain, authorization, and payload exceptions into structured {@link ApiErrorResponse} HTTP replies.
 */
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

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

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiErrorResponse> handleUnreadableJson(HttpMessageNotReadableException ex) {
        log.debug("Unreadable JSON request payload", ex);
        return build(HttpStatus.BAD_REQUEST, "BAD_REQUEST", "Malformed JSON request payload");
    }

    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    public ResponseEntity<ApiErrorResponse> handleTypeMismatch(MethodArgumentTypeMismatchException ex) {
        String paramName = ex.getName() != null ? ex.getName() : "parameter";
        return build(HttpStatus.BAD_REQUEST, "BAD_REQUEST", "Invalid request parameter: " + paramName);
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiErrorResponse> handleUnexpected(Exception ex) {
        log.error("Unhandled REST controller exception", ex);
        return build(HttpStatus.INTERNAL_SERVER_ERROR, "INTERNAL_ERROR", "Internal server error");
    }

    private static ResponseEntity<ApiErrorResponse> build(HttpStatus status, String error, String message) {
        return ResponseEntity.status(status).body(ApiErrorResponse.of(status.value(), error, message));
    }
}
