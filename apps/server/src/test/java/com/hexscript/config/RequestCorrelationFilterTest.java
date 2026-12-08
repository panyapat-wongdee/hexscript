package com.hexscript.config;

import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RequestCorrelationFilterTest {

    @Test
    void generatesRequestIdPopulatesMdcAndClearsOnExit() throws Exception {
        RequestCorrelationFilter filter = new RequestCorrelationFilter();
        MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/rooms/abc123/replay");
        MockHttpServletResponse resp = new MockHttpServletResponse();

        AtomicReference<String> seenReqId = new AtomicReference<>();
        AtomicReference<String> seenRoomId = new AtomicReference<>();
        FilterChain chain = (r, s) -> {
            seenReqId.set(MDC.get(RequestCorrelationFilter.MDC_REQUEST_ID));
            seenRoomId.set(MDC.get(RequestCorrelationFilter.MDC_ROOM_ID));
        };

        filter.doFilter(req, resp, chain);

        assertNotNull(seenReqId.get());
        assertEquals(12, seenReqId.get().length());
        assertEquals("ABC123", seenRoomId.get());
        assertEquals(seenReqId.get(), resp.getHeader(RequestCorrelationFilter.REQUEST_ID_HEADER));
        assertNull(MDC.get(RequestCorrelationFilter.MDC_REQUEST_ID));
        assertNull(MDC.get(RequestCorrelationFilter.MDC_ROOM_ID));
    }

    @Test
    void sanitizesIncomingRequestIdAndClearsMdcWhenChainThrows() {
        RequestCorrelationFilter filter = new RequestCorrelationFilter();
        MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/rooms/quick-play");
        req.addHeader(RequestCorrelationFilter.REQUEST_ID_HEADER, "req-42\r\nINJECTED");
        MockHttpServletResponse resp = new MockHttpServletResponse();

        AtomicReference<String> seenReqId = new AtomicReference<>();
        AtomicReference<String> seenRoomId = new AtomicReference<>();
        FilterChain failingChain = (r, s) -> {
            seenReqId.set(MDC.get(RequestCorrelationFilter.MDC_REQUEST_ID));
            seenRoomId.set(MDC.get(RequestCorrelationFilter.MDC_ROOM_ID));
            throw new IllegalStateException("boom");
        };

        assertThrows(IllegalStateException.class, () -> filter.doFilter(req, resp, failingChain));

        assertEquals("req-42INJECTED", seenReqId.get());
        assertNull(seenRoomId.get());
        assertTrue(resp.getHeader(RequestCorrelationFilter.REQUEST_ID_HEADER).equals("req-42INJECTED"));
        assertNull(MDC.get(RequestCorrelationFilter.MDC_REQUEST_ID));
        assertNull(MDC.get(RequestCorrelationFilter.MDC_ROOM_ID));
    }
}
