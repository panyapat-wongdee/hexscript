package com.hexscript.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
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

    private static final Logger log = LoggerFactory.getLogger(RateLimitFilter.class);
    private static final long WINDOW_MS = 60_000L;
    private static final long STALE_EVICTION_MS = 300_000L;
    public static final int MAX_BUCKETS = 2_000;

    private static final Pattern JOIN_PATH = Pattern.compile("^/api/rooms/[^/]+/join$");
    private static final Pattern SPECTATE_PATH = Pattern.compile("^/api/rooms/[^/]+/spectate$");
    private static final Pattern REMATCH_PATH = Pattern.compile("^/api/rooms/[^/]+/rematch$");
    private static final Pattern BOT_FILL_PATH = Pattern.compile("^/api/rooms/[^/]+/bot-fill$");
    private static final Pattern CONTINUE_BOT_PATH = Pattern.compile("^/api/rooms/[^/]+/continue-bot$");
    private static final Pattern RESIGN_PATH = Pattern.compile("^/api/rooms/[^/]+/resign$");
    private static final Pattern REPLAY_PATH = Pattern.compile("^/api/rooms/[^/]+/replay$");
    private static final Pattern ROOM_DETAIL_PATH = Pattern.compile("^/api/rooms/[^/]+$");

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

        synchronized long lastRefillMs() {
            return lastRefillMs;
        }

        synchronized boolean isStale(long nowMs) {
            return nowMs - lastRefillMs >= STALE_EVICTION_MS;
        }
    }

    private final boolean enabled;
    private final boolean trustForwardedHeaders;
    private final Clock clock;
    private final Object bucketCapLock = new Object();
    private final ConcurrentHashMap<String, Bucket> buckets = new ConcurrentHashMap<>();

    @Autowired
    public RateLimitFilter(
            @Value("${hexscript.rate-limit.enabled:true}") boolean enabled,
            @Value("${hexscript.rate-limit.trust-forwarded-headers:false}") boolean trustForwardedHeaders
    ) {
        this(enabled, trustForwardedHeaders, Clock.systemUTC());
    }

    public RateLimitFilter(boolean enabled) {
        this(enabled, true, Clock.systemUTC());
    }

    public RateLimitFilter(boolean enabled, Clock clock) {
        this(enabled, true, clock);
    }

    public RateLimitFilter(boolean enabled, boolean trustForwardedHeaders, Clock clock) {
        this.enabled = enabled;
        this.trustForwardedHeaders = trustForwardedHeaders;
        this.clock = Objects.requireNonNull(clock, "clock must not be null");
    }

    int bucketCount() {
        return buckets.size();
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

        String normalizedUri = RequestPathNormalizer.normalizePath(request);
        Rule rule = matchRule(request.getMethod(), normalizedUri);
        if (rule == null) {
            filterChain.doFilter(request, response);
            return;
        }

        long nowMs = clock.millis();
        String clientIp = resolveClientIp(request, trustForwardedHeaders);
        String bucketKey = clientIp + ":" + rule.key();
        Bucket bucket = buckets.get(bucketKey);
        if (bucket == null) {
            evictIfAtCapacity(nowMs);
            bucket = buckets.computeIfAbsent(bucketKey, ignored -> new Bucket(rule.capacity(), nowMs));
        }
        if (!bucket.tryConsume(rule.capacity(), nowMs)) {
            log.warn("HTTP rate limit exceeded rule={} method={} path={}", rule.key(), request.getMethod(), normalizedUri);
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

    private void evictIfAtCapacity(long nowMs) {
        if (buckets.size() < MAX_BUCKETS) {
            return;
        }
        synchronized (bucketCapLock) {
            if (buckets.size() < MAX_BUCKETS) {
                return;
            }
            buckets.entrySet().removeIf(entry -> entry.getValue().isStale(nowMs));
            if (buckets.size() < MAX_BUCKETS) {
                return;
            }
            int toEvict = Math.max(1, buckets.size() - MAX_BUCKETS + Math.max(1, MAX_BUCKETS / 10));
            record BucketAge(String key, long lastRefillMs) {}
            buckets.entrySet().stream()
                    .map(entry -> new BucketAge(entry.getKey(), entry.getValue().lastRefillMs()))
                    .sorted(java.util.Comparator.comparingLong(BucketAge::lastRefillMs))
                    .limit(toEvict)
                    .map(BucketAge::key)
                    .toList()
                    .forEach(buckets::remove);
        }
    }

    private static Rule matchRule(String method, String uri) {
        if (method == null || uri == null) {
            return null;
        }
        boolean isRead = "GET".equalsIgnoreCase(method) || "HEAD".equalsIgnoreCase(method);
        if (isRead && ("/ws".equals(uri) || uri.startsWith("/ws/"))) {
            return new Rule("ws_handshake", 30);
        }
        if (isRead && "/api/rooms".equals(uri)) {
            return new Rule("list_rooms", 60);
        }
        if (isRead && REPLAY_PATH.matcher(uri).matches()) {
            return new Rule("replay_room", 20);
        }
        if (isRead && ROOM_DETAIL_PATH.matcher(uri).matches()) {
            return new Rule("room_get", 120);
        }
        if ("DELETE".equalsIgnoreCase(method) && SPECTATE_PATH.matcher(uri).matches()) {
            return new Rule("leave_spectate", 20);
        }
        if ("DELETE".equalsIgnoreCase(method) && ROOM_DETAIL_PATH.matcher(uri).matches()) {
            return new Rule("delete_room", 10);
        }
        if (!"POST".equalsIgnoreCase(method)) {
            return null;
        }
        if ("/api/rooms".equals(uri)) {
            return new Rule("create_room", 5);
        }
        if ("/api/rooms/quick-play".equals(uri)) {
            return new Rule("quick_play", 8);
        }
        if (RESIGN_PATH.matcher(uri).matches()) {
            return new Rule("resign_room", 10);
        }
        if (JOIN_PATH.matcher(uri).matches()) {
            return new Rule("join_room", 12);
        }
        if (SPECTATE_PATH.matcher(uri).matches()) {
            return new Rule("spectate_room", 12);
        }
        if (REMATCH_PATH.matcher(uri).matches()) {
            return new Rule("rematch_room", 10);
        }
        if (BOT_FILL_PATH.matcher(uri).matches()) {
            return new Rule("bot_fill", 10);
        }
        if (CONTINUE_BOT_PATH.matcher(uri).matches()) {
            return new Rule("continue_bot", 10);
        }
        if ("/api/plans/validate".equals(uri)) {
            return new Rule("validate_plan", 60);
        }
        return null;
    }

    private static String resolveClientIp(HttpServletRequest request, boolean trustForwardedHeaders) {
        String remote = request.getRemoteAddr();
        String normalizedRemote = (remote == null || remote.isBlank()) ? "unknown" : remote.trim();
        if (trustForwardedHeaders && isInternalProxyAddress(normalizedRemote)) {
            var xffHeaders = request.getHeaders("X-Forwarded-For");
            if (xffHeaders != null) {
                java.util.List<String> headerValues = new java.util.ArrayList<>();
                while (xffHeaders.hasMoreElements()) {
                    String val = xffHeaders.nextElement();
                    if (val != null && !val.isBlank()) {
                        headerValues.add(val);
                    }
                }
                String rightmostNonBlank = null;
                for (int h = headerValues.size() - 1; h >= 0; h--) {
                    String[] parts = headerValues.get(h).split(",");
                    for (int i = parts.length - 1; i >= 0; i--) {
                        String candidate = parts[i].trim();
                        if (candidate.isEmpty()) {
                            continue;
                        }
                        if (rightmostNonBlank == null) {
                            rightmostNonBlank = candidate;
                        }
                        if (!isInternalProxyAddress(candidate)) {
                            return candidate;
                        }
                    }
                }
                if (rightmostNonBlank != null) {
                    return rightmostNonBlank;
                }
            }
        }
        return normalizedRemote;
    }

    private static boolean isInternalProxyAddress(String candidate) {
        String lower = candidate.toLowerCase(java.util.Locale.ROOT);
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
}
