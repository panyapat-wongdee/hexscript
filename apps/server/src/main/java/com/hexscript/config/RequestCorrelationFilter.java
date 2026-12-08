package com.hexscript.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.MDC;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.Locale;
import java.util.UUID;

/**
 * Populates SLF4J MDC with {@code requestId} (and {@code roomId} when present in {@code /api/rooms/{roomId}})
 * and echoes {@code X-Request-Id} on HTTP responses for end-to-end log correlation.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 2)
public class RequestCorrelationFilter extends OncePerRequestFilter {

    public static final String REQUEST_ID_HEADER = "X-Request-Id";
    public static final String MDC_REQUEST_ID = "requestId";
    public static final String MDC_ROOM_ID = "roomId";
    private static final int MAX_REQUEST_ID_LENGTH = 64;
    private static final String API_ROOMS_PREFIX = "/api/rooms/";

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        String requestId = resolveRequestId(request.getHeader(REQUEST_ID_HEADER));
        String roomId = extractRoomId(RequestPathNormalizer.normalizePath(request));

        MDC.put(MDC_REQUEST_ID, requestId);
        if (roomId != null) {
            MDC.put(MDC_ROOM_ID, roomId);
        }
        response.setHeader(REQUEST_ID_HEADER, requestId);

        try {
            filterChain.doFilter(request, response);
        } finally {
            MDC.remove(MDC_REQUEST_ID);
            MDC.remove(MDC_ROOM_ID);
        }
    }

    static String resolveRequestId(String incoming) {
        if (incoming != null && !incoming.isBlank()) {
            StringBuilder clean = new StringBuilder(Math.min(incoming.length(), MAX_REQUEST_ID_LENGTH));
            for (int i = 0; i < incoming.length() && clean.length() < MAX_REQUEST_ID_LENGTH; i++) {
                char c = incoming.charAt(i);
                boolean allowed = (c >= 'a' && c <= 'z')
                        || (c >= 'A' && c <= 'Z')
                        || (c >= '0' && c <= '9')
                        || c == '-' || c == '_' || c == '.';
                if (allowed) {
                    clean.append(c);
                }
            }
            if (!clean.isEmpty()) {
                return clean.toString();
            }
        }
        return UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    static String extractRoomId(String normalizedUri) {
        if (normalizedUri == null || !normalizedUri.startsWith(API_ROOMS_PREFIX)) {
            return null;
        }
        String rest = normalizedUri.substring(API_ROOMS_PREFIX.length());
        int slash = rest.indexOf('/');
        String segment = (slash >= 0 ? rest.substring(0, slash) : rest).trim();
        if (segment.isEmpty() || segment.length() > 16 || "quick-play".equalsIgnoreCase(segment)) {
            return null;
        }
        for (int i = 0; i < segment.length(); i++) {
            char c = segment.charAt(i);
            boolean alnum = (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9');
            if (!alnum) {
                return null;
            }
        }
        return segment.toUpperCase(Locale.ROOT);
    }
}
