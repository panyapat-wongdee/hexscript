package com.hexscript.config;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

class SecurityHeadersFilterTest {

    @Test
    void appliesSecurityHeadersAndNormalizesMatrixParamsForApiNoStore() throws Exception {
        SecurityHeadersFilter filter = new SecurityHeadersFilter();

        MockHttpServletRequest matrixApiReq = new MockHttpServletRequest("GET", "/api;bypass=1/rooms/ABC123");
        MockHttpServletResponse matrixApiRes = new MockHttpServletResponse();
        filter.doFilter(matrixApiReq, matrixApiRes, (req, res) -> {});

        assertEquals("nosniff", matrixApiRes.getHeader("X-Content-Type-Options"));
        assertEquals("DENY", matrixApiRes.getHeader("X-Frame-Options"));
        assertEquals("no-referrer", matrixApiRes.getHeader("Referrer-Policy"));
        assertEquals("default-src 'none'; frame-ancestors 'none'", matrixApiRes.getHeader("Content-Security-Policy"));
        assertEquals("no-store", matrixApiRes.getHeader("Cache-Control"));

        MockHttpServletRequest nonApiReq = new MockHttpServletRequest("GET", "/health");
        MockHttpServletResponse nonApiRes = new MockHttpServletResponse();
        filter.doFilter(nonApiReq, nonApiRes, (req, res) -> {});
        assertNull(nonApiRes.getHeader("Cache-Control"));
    }
}
