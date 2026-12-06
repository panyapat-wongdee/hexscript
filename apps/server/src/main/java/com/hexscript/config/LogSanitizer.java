package com.hexscript.config;

/**
 * Sanitizes client-controlled strings before logging to prevent log forging and amplification.
 */
public final class LogSanitizer {

    public static final int DEFAULT_MAX_LENGTH = 128;

    private LogSanitizer() {
    }

    public static String sanitize(String value) {
        return sanitize(value, DEFAULT_MAX_LENGTH);
    }

    public static String sanitize(String value, int maxLength) {
        if (value == null) {
            return "<null>";
        }
        int limit = Math.max(16, maxLength);
        StringBuilder sb = new StringBuilder(Math.min(value.length(), limit + 3));
        boolean truncated = false;
        for (int i = 0; i < value.length(); i++) {
            if (sb.length() >= limit) {
                truncated = true;
                break;
            }
            char ch = value.charAt(i);
            if (ch == '\r' || ch == '\n' || ch == '\t' || Character.isISOControl(ch)) {
                sb.append(' ');
            } else {
                sb.append(ch);
            }
        }
        if (truncated) {
            sb.append("...");
        }
        return sb.toString();
    }
}
