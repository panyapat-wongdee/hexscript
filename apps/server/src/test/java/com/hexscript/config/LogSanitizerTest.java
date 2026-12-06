package com.hexscript.config;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class LogSanitizerTest {

    @Test
    void sanitizesControlCharactersNullAndLongValues() {
        assertEquals("<null>", LogSanitizer.sanitize(null));
        String forged = "/api/rooms\r\nFakeLogLine\tEnd\u0000";
        String cleaned = LogSanitizer.sanitize(forged);
        assertFalse(cleaned.contains("\r"));
        assertFalse(cleaned.contains("\n"));
        assertFalse(cleaned.contains("\t"));
        assertFalse(cleaned.contains("\u0000"));
        assertEquals("/api/rooms  FakeLogLine End ", cleaned);

        String oversized = "a".repeat(250);
        String truncated = LogSanitizer.sanitize(oversized);
        assertEquals(131, truncated.length());
        assertTrue(truncated.endsWith("..."));
    }
}
