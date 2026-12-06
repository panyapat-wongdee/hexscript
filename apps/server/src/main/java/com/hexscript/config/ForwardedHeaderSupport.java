package com.hexscript.config;

import jakarta.servlet.http.HttpServletRequest;

import java.util.Locale;

/**
 * Shared validation helpers for reverse-proxy forwarding headers ({@code X-Forwarded-*}).
 */
public final class ForwardedHeaderSupport {

    private ForwardedHeaderSupport() {
    }

    public static boolean isInternalProxyAddress(String candidate) {
        if (candidate == null || candidate.isBlank()) {
            return false;
        }
        String lower = candidate.trim().toLowerCase(Locale.ROOT);
        if (lower.startsWith("::ffff:")) {
            lower = lower.substring(7);
        }
        if ("unknown".equals(lower)
                || "::1".equals(lower)
                || "0:0:0:0:0:0:0:1".equals(lower)
                || "localhost".equals(lower)) {
            return true;
        }
        if (lower.startsWith("10.")
                || lower.startsWith("127.")
                || lower.startsWith("192.168.")
                || lower.startsWith("169.254.")
                || lower.startsWith("fc")
                || lower.startsWith("fd")
                || lower.startsWith("fe80:")) {
            return true;
        }
        if (lower.startsWith("100.")) {
            int secondDot = lower.indexOf('.', 4);
            if (secondDot > 4) {
                try {
                    int secondOctet = Integer.parseInt(lower.substring(4, secondDot));
                    return secondOctet >= 64 && secondOctet <= 127;
                } catch (NumberFormatException ignored) {
                    return false;
                }
            }
        }
        if (lower.startsWith("172.")) {
            int firstDot = 3;
            int secondDot = lower.indexOf('.', firstDot + 1);
            if (secondDot > firstDot + 1) {
                try {
                    int secondOctet = Integer.parseInt(lower.substring(firstDot + 1, secondDot));
                    return secondOctet >= 16 && secondOctet <= 31;
                } catch (NumberFormatException ignored) {
                    return false;
                }
            }
        }
        return false;
    }

    public static boolean isForwardedHttps(HttpServletRequest request, boolean trustForwardedHeaders) {
        if (request == null || !trustForwardedHeaders) {
            return false;
        }
        if (!isInternalProxyAddress(request.getRemoteAddr())) {
            return false;
        }
        String proto = request.getHeader("X-Forwarded-Proto");
        if (proto == null || proto.isBlank()) {
            return false;
        }
        String[] hops = proto.split(",");
        for (String hop : hops) {
            String trimmed = hop.trim();
            if (!trimmed.isEmpty()) {
                return "https".equalsIgnoreCase(trimmed);
            }
        }
        return false;
    }
}
