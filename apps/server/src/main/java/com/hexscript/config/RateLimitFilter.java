package com.hexscript.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

/**
 * Per-IP token-bucket rate limiter protecting single-instance room and validation endpoints.
 * Ordered after Spring's CorsFilter so 429 responses retain CORS headers.
 */
@Component
@Order(Ordered.LOWEST_PRECEDENCE - 10)
public class RateLimitFilter extends OncePerRequestFilter {

    private static final long WINDOW_MS = 60_000L;
    private static final long STALE_EVICTION_MS = 300_000L;
    private static final int MAX_BUCKETS = 2_000;

    private static final Pattern JOIN_PATH = Pattern.compile("^/api/rooms/[^/]+/join$");
    private static final Pattern SPECTATE_PATH = Pattern.compile("^/api/rooms/[^/]+/spectate$");

    private record Rule(String key, int capacity) {
    }

    private static final class Bucket {
        double tokens;
        long lastRefillMs;

        Bucket(int capacity, long nowMs) {
            this.tokens = capacity;
            this.lastRefillMs = nowMs;
        }

        synchronized boolean tryConsume(int capacity, long nowMs) {
            long elapsed = Math.max(0L, nowMs - lastRefillMs);
            if (elapsed > 0L) {
                double refill = (elapsed / (double) WINDOW_MS) * capacity;
                tokens = Math.min(capacity, tokens + refill);
                lastRefillMs = nowMs;
            }
            if (tokens >= 1.0) {
                tokens -= 1.0;
                return true;
            }
            return false;
        }

        synchronized boolean isStale(long nowMs) {
            return nowMs - lastRefillMs >= STALE_EVICTION_MS;
        }
    }

    private final boolean enabled;
    private final Clock clock;
    private final ConcurrentHashMap<String, Bucket> buckets = new ConcurrentHashMap<>();

    @Autowired
    public RateLimitFilter(@Value("${hexscript.rate-limit.enabled:true}") boolean enabled) {
        this(enabled, Clock.systemUTC());
    }

    public RateLimitFilter(boolean enabled, Clock clock) {
        this.enabled = enabled;
        this.clock = Objects.requireNonNull(clock, "clock must not be null");
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        if (!enabled) {
            filterChain.doFilter(request, response);
            return;
        }

        Rule rule = matchRule(request.getMethod(), request.getRequestURI());
        if (rule == null) {
            filterChain.doFilter(request, response);
            return;
        }

        long nowMs = clock.millis();
        if (buckets.size() > MAX_BUCKETS) {
            buckets.entrySet().removeIf(entry -> entry.getValue().isStale(nowMs));
        }

        String clientIp = resolveClientIp(request);
        String bucketKey = clientIp + ":" + rule.key();
        Bucket bucket = buckets.computeIfAbsent(bucketKey, ignored -> new Bucket(rule.capacity(), nowMs));
        if (!bucket.tryConsume(rule.capacity(), nowMs)) {
            response.setStatus(429);
            response.setCharacterEncoding(StandardCharsets.UTF_8.name());
            response.setContentType("application/json");
            response.setHeader("Retry-After", "60");
            response.getWriter().write(
                    "{\"status\":429,\"error\":\"TOO_MANY_REQUESTS\","
                            + "\"message\":\"Rate limit exceeded. Please wait before trying again.\","
                            + "\"diagnostics\":[]}"
            );
            return;
        }

        filterChain.doFilter(request, response);
    }

    private static Rule matchRule(String method, String uri) {
        if (!"POST".equalsIgnoreCase(method) || uri == null) {
            return null;
        }
        if ("/api/rooms".equals(uri)) {
            return new Rule("create_room", 5);
        }
        if (JOIN_PATH.matcher(uri).matches()) {
            return new Rule("join_room", 12);
        }
        if (SPECTATE_PATH.matcher(uri).matches()) {
            return new Rule("spectate_room", 12);
        }
        if ("/api/plans/validate".equals(uri)) {
            return new Rule("validate_plan", 60);
        }
        return null;
    }

    private static String resolveClientIp(HttpServletRequest request) {
        String xff = request.getHeader("X-Forwarded-For");
        if (xff != null && !xff.isBlank()) {
            int comma = xff.indexOf(',');
            String first = (comma >= 0 ? xff.substring(0, comma) : xff).trim();
            if (!first.isEmpty()) {
                return first;
            }
        }
        String remote = request.getRemoteAddr();
        return (remote == null || remote.isBlank()) ? "unknown" : remote.trim();
    }
}
