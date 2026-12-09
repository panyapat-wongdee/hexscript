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
        assertEquals("camera=(), microphone=(), geolocation=(), payment=()", matrixApiRes.getHeader("Permissions-Policy"));
        assertEquals("no-store", matrixApiRes.getHeader("Cache-Control"));
        assertNull(matrixApiRes.getHeader("Strict-Transport-Security"));

        MockHttpServletRequest nonApiReq = new MockHttpServletRequest("GET", "/health");
        MockHttpServletResponse nonApiRes = new MockHttpServletResponse();
        filter.doFilter(nonApiReq, nonApiRes, (req, res) -> {});
        assertNull(nonApiRes.getHeader("Cache-Control"));

        SecurityHeadersFilter trustedProxyFilter = new SecurityHeadersFilter(true);
        MockHttpServletRequest httpsReq = new MockHttpServletRequest("GET", "/api/health");
        httpsReq.setRemoteAddr("10.0.0.2");
        httpsReq.addHeader("X-Forwarded-Proto", "http, https");
        MockHttpServletResponse httpsRes = new MockHttpServletResponse();
        trustedProxyFilter.doFilter(httpsReq, httpsRes, (req, res) -> {});
        assertEquals("max-age=31536000; includeSubDomains", httpsRes.getHeader("Strict-Transport-Security"));

        // Spoofed leftmost https with rightmost http from trusted proxy must NOT trigger HSTS
        MockHttpServletRequest spoofedProtoReq = new MockHttpServletRequest("GET", "/api/health");
        spoofedProtoReq.setRemoteAddr("10.0.0.2");
        spoofedProtoReq.addHeader("X-Forwarded-Proto", "https, http");
        MockHttpServletResponse spoofedProtoRes = new MockHttpServletResponse();
        trustedProxyFilter.doFilter(spoofedProtoReq, spoofedProtoRes, (req, res) -> {});
        assertNull(spoofedProtoRes.getHeader("Strict-Transport-Security"));

        // Untrusted public IP must NOT trigger HSTS even when trustForwardedHeaders=true
        MockHttpServletRequest spoofedReq = new MockHttpServletRequest("GET", "/api/health");
        spoofedReq.setRemoteAddr("203.0.113.5");
        spoofedReq.addHeader("X-Forwarded-Proto", "https");
        MockHttpServletResponse spoofedRes = new MockHttpServletResponse();
        trustedProxyFilter.doFilter(spoofedReq, spoofedRes, (req, res) -> {});
        assertNull(spoofedRes.getHeader("Strict-Transport-Security"));
    }
}
