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
}
