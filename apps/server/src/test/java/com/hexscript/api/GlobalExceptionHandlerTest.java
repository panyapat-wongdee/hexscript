package com.hexscript.api;

import com.hexscript.api.dto.ApiErrorResponse;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpInputMessage;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;

class GlobalExceptionHandlerTest {

    @Test
    void filtersJackson3AndSpringAndJakartaPackageNamesFromValidationMessages() {
        GlobalExceptionHandler handler = new GlobalExceptionHandler();
        HttpInputMessage input = mock(HttpInputMessage.class);

        String[] leaks = {
                "problem: tools.jackson.databind.exc.InvalidFormatException",
                "problem: org.springframework.web.bind.MethodArgumentNotValidException",
                "problem: jakarta.validation.ConstraintViolationException"
        };

        for (String leak : leaks) {
            HttpMessageNotReadableException ex = new HttpMessageNotReadableException(
                    "JSON error",
                    new IllegalArgumentException(leak),
                    input
            );
            ResponseEntity<ApiErrorResponse> response = handler.handleUnreadableJson(ex);
            assertEquals(400, response.getStatusCode().value());
            assertEquals("Malformed JSON request payload", response.getBody().message());
        }

        HttpMessageNotReadableException safeEx = new HttpMessageNotReadableException(
                "JSON error",
                new IllegalArgumentException("rows must be between 4 and 30"),
                input
        );
        ResponseEntity<ApiErrorResponse> safeResponse = handler.handleUnreadableJson(safeEx);
        assertEquals("rows must be between 4 and 30", safeResponse.getBody().message());
    }
}
