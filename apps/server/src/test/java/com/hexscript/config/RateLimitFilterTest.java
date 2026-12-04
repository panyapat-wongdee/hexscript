package com.hexscript.config;

import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RateLimitFilterTest {

    @Test
    void allowsUpToLimitThenReturns429JsonForPostRooms() throws Exception {
        Clock clock = Clock.fixed(Instant.ofEpochMilli(100_000L), ZoneOffset.UTC);
        RateLimitFilter filter = new RateLimitFilter(true, clock);

        AtomicInteger passed = new AtomicInteger();
        FilterChain chain = (req, res) -> passed.incrementAndGet();

        for (int i = 0; i < 5; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/rooms");
            req.addHeader("X-Forwarded-For", "203.0.113.10, 10.0.0.1");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, chain);
            assertEquals(200, res.getStatus());
        }
        assertEquals(5, passed.get());

        MockHttpServletRequest sixth = new MockHttpServletRequest("POST", "/api/rooms");
        sixth.addHeader("X-Forwarded-For", "203.0.113.10, 10.0.0.1");
        MockHttpServletResponse sixthRes = new MockHttpServletResponse();
        filter.doFilter(sixth, sixthRes, chain);

        assertEquals(429, sixthRes.getStatus());
        assertEquals(5, passed.get());
        assertTrue(sixthRes.getContentAsString().contains("\"status\":429"));
        assertTrue(sixthRes.getContentAsString().contains("\"error\":\"TOO_MANY_REQUESTS\""));
    }

    @Test
    void isolatesClientsByForwardedIpAndExemptsHealth() throws Exception {
        Clock clock = Clock.fixed(Instant.ofEpochMilli(100_000L), ZoneOffset.UTC);
        RateLimitFilter filter = new RateLimitFilter(true, clock);

        AtomicInteger passed = new AtomicInteger();
        FilterChain chain = (req, res) -> passed.incrementAndGet();

        for (int i = 0; i < 5; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/rooms");
            req.addHeader("X-Forwarded-For", "203.0.113.10");
            filter.doFilter(req, new MockHttpServletResponse(), chain);
        }

        // Different IP passes
        MockHttpServletRequest otherIp = new MockHttpServletRequest("POST", "/api/rooms");
        otherIp.addHeader("X-Forwarded-For", "198.51.100.2");
        MockHttpServletResponse otherRes = new MockHttpServletResponse();
        filter.doFilter(otherIp, otherRes, chain);
        assertEquals(200, otherRes.getStatus());
        assertEquals(6, passed.get());

        // /api/health is never rate limited
        for (int i = 0; i < 100; i++) {
            MockHttpServletRequest health = new MockHttpServletRequest("GET", "/api/health");
            health.addHeader("X-Forwarded-For", "203.0.113.10");
            MockHttpServletResponse healthRes = new MockHttpServletResponse();
            filter.doFilter(health, healthRes, chain);
            assertEquals(200, healthRes.getStatus());
        }
        assertEquals(106, passed.get());
    }

    @Test
    void validatesPerIpLimitsForJoinSpectateAndValidate() throws Exception {
        Clock clock = Clock.fixed(Instant.ofEpochMilli(100_000L), ZoneOffset.UTC);
        RateLimitFilter filter = new RateLimitFilter(true, clock);

        AtomicInteger passed = new AtomicInteger();
        FilterChain chain = (req, res) -> passed.incrementAndGet();

        // /join and /spectate share or have 12/min cap each
        for (int i = 0; i < 12; i++) {
            MockHttpServletRequest join = new MockHttpServletRequest("POST", "/api/rooms/ABC123/join");
            join.setRemoteAddr("192.0.2.5");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(join, res, chain);
            assertEquals(200, res.getStatus());
        }
        MockHttpServletRequest joinOver = new MockHttpServletRequest("POST", "/api/rooms/ABC123/join");
        joinOver.setRemoteAddr("192.0.2.5");
        MockHttpServletResponse joinOverRes = new MockHttpServletResponse();
        filter.doFilter(joinOver, joinOverRes, chain);
        assertEquals(429, joinOverRes.getStatus());

        for (int i = 0; i < 12; i++) {
            MockHttpServletRequest spec = new MockHttpServletRequest("POST", "/api/rooms/ABC123/spectate");
            spec.setRemoteAddr("192.0.2.5");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(spec, res, chain);
            assertEquals(200, res.getStatus());
        }
        MockHttpServletRequest specOver = new MockHttpServletRequest("POST", "/api/rooms/ABC123/spectate");
        specOver.setRemoteAddr("192.0.2.5");
        MockHttpServletResponse specOverRes = new MockHttpServletResponse();
        filter.doFilter(specOver, specOverRes, chain);
        assertEquals(429, specOverRes.getStatus());

        for (int i = 0; i < 60; i++) {
            MockHttpServletRequest val = new MockHttpServletRequest("POST", "/api/plans/validate");
            val.setRemoteAddr("192.0.2.5");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(val, res, chain);
            assertEquals(200, res.getStatus());
        }
        MockHttpServletRequest valOver = new MockHttpServletRequest("POST", "/api/plans/validate");
        valOver.setRemoteAddr("192.0.2.5");
        MockHttpServletResponse valOverRes = new MockHttpServletResponse();
        filter.doFilter(valOver, valOverRes, chain);
        assertEquals(429, valOverRes.getStatus());
    }

    @Test
    void disabledFilterPassesAllRequests() throws Exception {
        Clock clock = Clock.fixed(Instant.ofEpochMilli(100_000L), ZoneOffset.UTC);
        RateLimitFilter filter = new RateLimitFilter(false, clock);

        AtomicInteger passed = new AtomicInteger();
        FilterChain chain = (req, res) -> passed.incrementAndGet();

        for (int i = 0; i < 10; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/rooms");
            req.setRemoteAddr("192.0.2.9");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, chain);
            assertEquals(200, res.getStatus());
        }
        assertEquals(10, passed.get());
    }

    @Test
    void corsFilterBeanRunsBeforeRateLimitFilterAndAttachesCorsHeadersOn429() throws Exception {
        Clock clock = Clock.fixed(Instant.ofEpochMilli(100_000L), ZoneOffset.UTC);
        CorsConfig corsConfig = new CorsConfig(new String[]{"http://localhost:3000"});
        var corsFilter = corsConfig.corsFilter();
        RateLimitFilter rateLimitFilter = new RateLimitFilter(true, clock);

        FilterChain chain = (req, res) -> rateLimitFilter.doFilter(req, res, (r, s) -> {});

        for (int i = 0; i < 6; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/rooms");
            req.setRemoteAddr("203.0.113.55");
            req.addHeader("Origin", "http://localhost:3000");
            MockHttpServletResponse res = new MockHttpServletResponse();
            corsFilter.doFilter(req, res, chain);
            if (i == 5) {
                assertEquals(429, res.getStatus());
                assertEquals("http://localhost:3000", res.getHeader("Access-Control-Allow-Origin"));
            }
        }
    }

    @Test
    void preventsLeftmostXForwardedForSpoofingRespectsProxyOptOutAndCapsBucketMap() throws Exception {
        Clock clock = Clock.fixed(Instant.ofEpochMilli(100_000L), ZoneOffset.UTC);
        RateLimitFilter filter = new RateLimitFilter(true, clock);
        FilterChain chain = (req, res) -> {};

        for (int i = 0; i < 5; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/rooms");
            req.addHeader("X-Forwarded-For", "198.51.100." + (i + 1) + ", 203.0.113.77");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, chain);
            assertEquals(200, res.getStatus());
        }

        // Sixth call rotates leftmost spoofed header while true proxy-appended IP stays 203.0.113.77 -> 429
        MockHttpServletRequest spoofedSixth = new MockHttpServletRequest("POST", "/api/rooms");
        spoofedSixth.addHeader("X-Forwarded-For", "198.51.100.99, 203.0.113.77");
        MockHttpServletResponse spoofedRes = new MockHttpServletResponse();
        filter.doFilter(spoofedSixth, spoofedRes, chain);
        assertEquals(429, spoofedRes.getStatus());

        // When trustForwardedHeaders == false, X-Forwarded-For is ignored in favor of remoteAddr
        RateLimitFilter directFilter = new RateLimitFilter(true, false, clock);
        for (int i = 0; i < 5; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/rooms");
            req.setRemoteAddr("192.0.2.88");
            req.addHeader("X-Forwarded-For", "198.51.100." + (i + 10));
            MockHttpServletResponse res = new MockHttpServletResponse();
            directFilter.doFilter(req, res, chain);
            assertEquals(200, res.getStatus());
        }
        MockHttpServletRequest directOver = new MockHttpServletRequest("POST", "/api/rooms");
        directOver.setRemoteAddr("192.0.2.88");
        directOver.addHeader("X-Forwarded-For", "198.51.100.250");
        MockHttpServletResponse directOverRes = new MockHttpServletResponse();
        directFilter.doFilter(directOver, directOverRes, chain);
        assertEquals(429, directOverRes.getStatus());

        // Hard bucket cap bounds memory even under stationary clock with 2,500 distinct IPs
        for (int i = 0; i < 2_500; i++) {
            MockHttpServletRequest flood = new MockHttpServletRequest("POST", "/api/rooms");
            flood.setRemoteAddr("198.51." + ((i >> 8) & 255) + "." + (i & 255));
            directFilter.doFilter(flood, new MockHttpServletResponse(), chain);
        }
        assertTrue(directFilter.bucketCount() <= RateLimitFilter.MAX_BUCKETS);
    }

    @Test
    void enforcesLimitsOnRematchBotFillContinueBotAndRoomGetEndpoints() throws Exception {
        Clock clock = Clock.fixed(Instant.ofEpochMilli(100_000L), ZoneOffset.UTC);
        RateLimitFilter filter = new RateLimitFilter(true, clock);
        FilterChain chain = (req, res) -> {};

        for (String suffix : new String[]{"rematch", "bot-fill", "continue-bot"}) {
            for (int i = 0; i < 10; i++) {
                MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/rooms/ABC123/" + suffix);
                req.setRemoteAddr("192.0.2.91");
                MockHttpServletResponse res = new MockHttpServletResponse();
                filter.doFilter(req, res, chain);
                assertEquals(200, res.getStatus());
            }
            MockHttpServletRequest over = new MockHttpServletRequest("POST", "/api/rooms/ABC123/" + suffix);
            over.setRemoteAddr("192.0.2.91");
            MockHttpServletResponse overRes = new MockHttpServletResponse();
            filter.doFilter(over, overRes, chain);
            assertEquals(429, overRes.getStatus(), "Expected 429 on " + suffix);
        }

        for (int i = 0; i < 120; i++) {
            MockHttpServletRequest getReq = new MockHttpServletRequest("GET", "/api/rooms/ABC123");
            getReq.setRemoteAddr("192.0.2.91");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(getReq, res, chain);
            assertEquals(200, res.getStatus());
        }
        MockHttpServletRequest getOverResReq = new MockHttpServletRequest("GET", "/api/rooms/ABC123");
        getOverResReq.setRemoteAddr("192.0.2.91");
        MockHttpServletResponse getOverRes = new MockHttpServletResponse();
        filter.doFilter(getOverResReq, getOverRes, chain);
        assertEquals(429, getOverRes.getStatus());
    }

    @Test
    void enforcesLimitsOnQuickPlayResignDeleteAndReplayEndpoints() throws Exception {
        Clock clock = Clock.fixed(Instant.ofEpochMilli(100_000L), ZoneOffset.UTC);
        RateLimitFilter filter = new RateLimitFilter(true, clock);
        FilterChain chain = (req, res) -> {};

        // quick-play: 8/min
        for (int i = 0; i < 8; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/rooms/quick-play");
            req.setRemoteAddr("192.0.2.92");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, chain);
            assertEquals(200, res.getStatus());
        }
        MockHttpServletRequest qpOver = new MockHttpServletRequest("POST", "/api/rooms/quick-play");
        qpOver.setRemoteAddr("192.0.2.92");
        MockHttpServletResponse qpOverRes = new MockHttpServletResponse();
        filter.doFilter(qpOver, qpOverRes, chain);
        assertEquals(429, qpOverRes.getStatus());

        // resign: 10/min
        for (int i = 0; i < 10; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/rooms/ABC123/resign");
            req.setRemoteAddr("192.0.2.92");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, chain);
            assertEquals(200, res.getStatus());
        }
        MockHttpServletRequest resignOver = new MockHttpServletRequest("POST", "/api/rooms/ABC123/resign");
        resignOver.setRemoteAddr("192.0.2.92");
        MockHttpServletResponse resignOverRes = new MockHttpServletResponse();
        filter.doFilter(resignOver, resignOverRes, chain);
        assertEquals(429, resignOverRes.getStatus());

        // DELETE /api/rooms/{id}: 10/min
        for (int i = 0; i < 10; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("DELETE", "/api/rooms/ABC123");
            req.setRemoteAddr("192.0.2.92");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, chain);
            assertEquals(200, res.getStatus());
        }
        MockHttpServletRequest delOver = new MockHttpServletRequest("DELETE", "/api/rooms/ABC123");
        delOver.setRemoteAddr("192.0.2.92");
        MockHttpServletResponse delOverRes = new MockHttpServletResponse();
        filter.doFilter(delOver, delOverRes, chain);
        assertEquals(429, delOverRes.getStatus());

        // GET /api/rooms/{id}/replay: 20/min
        for (int i = 0; i < 20; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/rooms/ABC123/replay");
            req.setRemoteAddr("192.0.2.92");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, chain);
            assertEquals(200, res.getStatus());
        }
        MockHttpServletRequest replayOver = new MockHttpServletRequest("GET", "/api/rooms/ABC123/replay");
        replayOver.setRemoteAddr("192.0.2.92");
        MockHttpServletResponse replayOverRes = new MockHttpServletResponse();
        filter.doFilter(replayOver, replayOverRes, chain);
        assertEquals(429, replayOverRes.getStatus());
    }

    @Test
    void recognizesIpv4MappedIpv6InternalProxyAddressesWhenTrustingForwardedHeaders() throws Exception {
        Clock clock = Clock.fixed(Instant.ofEpochMilli(100_000L), ZoneOffset.UTC);
        RateLimitFilter filter = new RateLimitFilter(true, clock);
        FilterChain chain = (req, res) -> {};

        for (int i = 0; i < 5; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/rooms");
            req.addHeader("X-Forwarded-For", "198.51.100.42, ::ffff:10.0.0.1");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, chain);
            assertEquals(200, res.getStatus());
        }

        // Different client behind the same ::ffff:10.0.0.1 proxy gets its own bucket
        MockHttpServletRequest otherClient = new MockHttpServletRequest("POST", "/api/rooms");
        otherClient.addHeader("X-Forwarded-For", "198.51.100.99, ::ffff:10.0.0.1");
        MockHttpServletResponse otherRes = new MockHttpServletResponse();
        filter.doFilter(otherClient, otherRes, chain);
        assertEquals(200, otherRes.getStatus());

        // Same client 198.51.100.42 is throttled
        MockHttpServletRequest over = new MockHttpServletRequest("POST", "/api/rooms");
        over.addHeader("X-Forwarded-For", "198.51.100.42, ::ffff:10.0.0.1");
        MockHttpServletResponse overRes = new MockHttpServletResponse();
        filter.doFilter(over, overRes, chain);
        assertEquals(429, overRes.getStatus());
    }

    @Test
    void rejectsForwardedHeaderSpoofingFromPublicRemoteAddrAndRecognizesCgnatProxy() throws Exception {
        Clock clock = Clock.fixed(Instant.ofEpochMilli(200_000L), ZoneOffset.UTC);
        RateLimitFilter filter = new RateLimitFilter(true, true, clock);
        FilterChain chain = (req, res) -> {};

        // Direct public client trying to spoof X-Forwarded-For gets keyed by its real remoteAddr 203.0.113.5
        for (int i = 0; i < 5; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/rooms");
            req.setRemoteAddr("203.0.113.5");
            req.addHeader("X-Forwarded-For", "198.51.100." + i);
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, chain);
            assertEquals(200, res.getStatus());
        }
        MockHttpServletRequest spoofBlocked = new MockHttpServletRequest("POST", "/api/rooms");
        spoofBlocked.setRemoteAddr("203.0.113.5");
        spoofBlocked.addHeader("X-Forwarded-For", "198.51.100.99");
        MockHttpServletResponse spoofBlockedRes = new MockHttpServletResponse();
        filter.doFilter(spoofBlocked, spoofBlockedRes, chain);
        assertEquals(429, spoofBlockedRes.getStatus());

        // CGNAT proxy 100.64.10.2 is trusted to unwrap real client IP
        for (int i = 0; i < 5; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/rooms");
            req.setRemoteAddr("100.64.10.2");
            req.addHeader("X-Forwarded-For", "198.51.100.77, 100.64.10.2");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, chain);
            assertEquals(200, res.getStatus());
        }
        MockHttpServletRequest otherViaCgnat = new MockHttpServletRequest("POST", "/api/rooms");
        otherViaCgnat.setRemoteAddr("100.64.10.2");
        otherViaCgnat.addHeader("X-Forwarded-For", "198.51.100.88, 100.64.10.2");
        MockHttpServletResponse otherRes = new MockHttpServletResponse();
        filter.doFilter(otherViaCgnat, otherRes, chain);
        assertEquals(200, otherRes.getStatus());
    }

    @Test
    void concurrentEvictionAtBucketCapacityNeverThrowsTimSortException() throws Exception {
        RateLimitFilter filter = new RateLimitFilter(true, false, Clock.systemUTC());
        FilterChain chain = (req, res) -> {};
        int threads = 8;
        int requestsPerThread = 400;
        java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newFixedThreadPool(threads);
        java.util.List<java.util.concurrent.Future<?>> futures = new java.util.ArrayList<>();
        for (int t = 0; t < threads; t++) {
            final int tid = t;
            futures.add(pool.submit(() -> {
                for (int i = 0; i < requestsPerThread; i++) {
                    MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/rooms");
                    req.setRemoteAddr("198.51." + tid + "." + (i % 250));
                    MockHttpServletResponse res = new MockHttpServletResponse();
                    filter.doFilter(req, res, chain);
                }
                return null;
            }));
        }
        for (var f : futures) {
            f.get();
        }
        pool.shutdown();
        assertTrue(filter.bucketCount() <= RateLimitFilter.MAX_BUCKETS + 32);
    }

    @Test
    void matrixParametersDoNotBypassHttpRateLimits() throws Exception {
        Clock clock = Clock.fixed(Instant.ofEpochMilli(300_000L), ZoneOffset.UTC);
        RateLimitFilter filter = new RateLimitFilter(true, false, clock);
        FilterChain chain = (req, res) -> {};

        for (int i = 0; i < 5; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/rooms;bypass=" + i);
            req.setRemoteAddr("198.51.100.70");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, chain);
            assertEquals(200, res.getStatus());
        }
        MockHttpServletRequest blocked = new MockHttpServletRequest("POST", "/api;x=1/rooms;y=2");
        blocked.setRemoteAddr("198.51.100.70");
        MockHttpServletResponse blockedRes = new MockHttpServletResponse();
        filter.doFilter(blocked, blockedRes, chain);
        assertEquals(429, blockedRes.getStatus());
    }

    @Test
    void headRequestsCountAgainstGetRateLimits() throws Exception {
        Clock clock = Clock.fixed(Instant.ofEpochMilli(400_000L), ZoneOffset.UTC);
        RateLimitFilter filter = new RateLimitFilter(true, false, clock);
        FilterChain chain = (req, res) -> {};

        for (int i = 0; i < 20; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("HEAD", "/api/rooms/ABC123/replay");
            req.setRemoteAddr("198.51.100.80");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, chain);
            assertEquals(200, res.getStatus());
        }
        MockHttpServletRequest over = new MockHttpServletRequest("HEAD", "/api/rooms/ABC123/replay");
        over.setRemoteAddr("198.51.100.80");
        MockHttpServletResponse overRes = new MockHttpServletResponse();
        filter.doFilter(over, overRes, chain);
        assertEquals(429, overRes.getStatus());
    }

    @Test
    void multiHeaderXForwardedForUsesLastHeaderRightmostNonInternalIp() throws Exception {
        Clock clock = Clock.fixed(Instant.ofEpochMilli(500_000L), ZoneOffset.UTC);
        RateLimitFilter filter = new RateLimitFilter(true, true, clock);
        FilterChain chain = (req, res) -> {};

        for (int i = 0; i < 5; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/rooms");
            req.setRemoteAddr("10.0.0.1");
            req.addHeader("X-Forwarded-For", "198.51.100." + (i + 1));
            req.addHeader("X-Forwarded-For", "203.0.113.55, 10.0.0.2");
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, chain);
            assertEquals(200, res.getStatus());
        }

        MockHttpServletRequest sixth = new MockHttpServletRequest("POST", "/api/rooms");
        sixth.setRemoteAddr("10.0.0.1");
        sixth.addHeader("X-Forwarded-For", "198.51.100.250");
        sixth.addHeader("X-Forwarded-For", "203.0.113.55, 10.0.0.2");
        MockHttpServletResponse sixthRes = new MockHttpServletResponse();
        filter.doFilter(sixth, sixthRes, chain);
        assertEquals(429, sixthRes.getStatus());
    }
}
