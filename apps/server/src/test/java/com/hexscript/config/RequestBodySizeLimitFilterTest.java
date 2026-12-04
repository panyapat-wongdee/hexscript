package com.hexscript.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RequestBodySizeLimitFilterTest {

    @Test
    void rejectsApiRequestWithOversizedContentLength() throws Exception {
        RequestBodySizeLimitFilter filter = new RequestBodySizeLimitFilter(1024);
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/plans/validate");
        byte[] payload = "x".repeat(2048).getBytes(StandardCharsets.UTF_8);
        req.setContent(payload);
        MockHttpServletResponse res = new MockHttpServletResponse();
        AtomicBoolean invoked = new AtomicBoolean(false);
        FilterChain chain = (r, s) -> invoked.set(true);

        filter.doFilter(req, res, chain);

        assertFalse(invoked.get());
        assertEquals(413, res.getStatus());
        assertTrue(res.getContentAsString().contains("PAYLOAD_TOO_LARGE"));
    }

    @Test
    void rejectsChunkedApiRequestExceedingLimitDuringStreamRead() throws Exception {
        RequestBodySizeLimitFilter filter = new RequestBodySizeLimitFilter(1024);
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/plans/validate") {
            @Override
            public long getContentLengthLong() {
                return -1L;
            }
        };
        req.setContent("x".repeat(2048).getBytes(StandardCharsets.UTF_8));
        MockHttpServletResponse res = new MockHttpServletResponse();
        FilterChain chain = (r, s) -> {
            try {
                r.getInputStream().readAllBytes();
            } catch (RuntimeException ex) {
                throw new ServletException("Wrapped", ex);
            }
        };

        filter.doFilter(req, res, chain);

        assertEquals(413, res.getStatus());
        assertTrue(res.getContentAsString().contains("PAYLOAD_TOO_LARGE"));
    }

    @Test
    void allowsNormalSizedApiRequestAndReadsFullBody() throws Exception {
        RequestBodySizeLimitFilter filter = new RequestBodySizeLimitFilter(262_144);
        byte[] payload = ("{\"script\":\"" + "a".repeat(32_768) + "\"}").getBytes(StandardCharsets.UTF_8);
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/plans/validate");
        req.setContent(payload);
        MockHttpServletResponse res = new MockHttpServletResponse();
        AtomicBoolean invoked = new AtomicBoolean(false);
        FilterChain chain = (r, s) -> {
            invoked.set(true);
            byte[] read = r.getInputStream().readAllBytes();
            assertEquals(payload.length, read.length);
        };

        filter.doFilter(req, res, chain);

        assertTrue(invoked.get());
        assertEquals(200, res.getStatus());
    }

    @Test
    void normalizesMatrixSegmentsBeforeApiPrefixCheck() throws Exception {
        RequestBodySizeLimitFilter filter = new RequestBodySizeLimitFilter(512);
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api;foo=1/plans/validate");
        req.setContent("x".repeat(1024).getBytes(StandardCharsets.UTF_8));
        MockHttpServletResponse res = new MockHttpServletResponse();
        AtomicBoolean invoked = new AtomicBoolean(false);

        filter.doFilter(req, res, (r, s) -> invoked.set(true));

        assertFalse(invoked.get());
        assertEquals(413, res.getStatus());
    }
}
