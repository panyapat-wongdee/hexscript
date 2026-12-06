package com.hexscript.config;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

class CorsConfigTest {

    @Test
    void normalizesNullBlankTrimmedAndTrailingSlashOriginPatterns() {
        assertArrayEquals(new String[]{"http://localhost:3000"}, CorsConfig.normalizeOriginPatterns(null));
        assertArrayEquals(new String[]{"http://localhost:3000"}, CorsConfig.normalizeOriginPatterns(new String[]{"", "   "}));
        assertArrayEquals(
                new String[]{"https://app.example.com", "https://*.vercel.app"},
                CorsConfig.normalizeOriginPatterns(new String[]{" https://app.example.com/// ", "", "https://*.vercel.app/"})
        );
    }

    @Test
    void rejectsPutAndArbitraryHeadersWhileAllowingExpectedApiMethodsAndHeaders() throws Exception {
        CorsConfig corsConfig = new CorsConfig(new String[]{"https://app.example.com/"});
        var filter = corsConfig.corsFilter();

        MockHttpServletRequest putReq = new MockHttpServletRequest("OPTIONS", "/api/rooms");
        putReq.addHeader("Origin", "https://app.example.com");
        putReq.addHeader("Access-Control-Request-Method", "PUT");
        MockHttpServletResponse putRes = new MockHttpServletResponse();
        filter.doFilter(putReq, putRes, (req, res) -> {});
        assertNull(putRes.getHeader("Access-Control-Allow-Origin"));

        MockHttpServletRequest postReq = new MockHttpServletRequest("OPTIONS", "/api/rooms");
        postReq.addHeader("Origin", "https://app.example.com");
        postReq.addHeader("Access-Control-Request-Method", "POST");
        postReq.addHeader("Access-Control-Request-Headers", "Content-Type, X-Seat-Token");
        MockHttpServletResponse postRes = new MockHttpServletResponse();
        filter.doFilter(postReq, postRes, (req, res) -> {});
        assertEquals("https://app.example.com", postRes.getHeader("Access-Control-Allow-Origin"));
    }
}
