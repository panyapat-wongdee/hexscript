package com.hexscript.config;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.http.server.ServletServerHttpResponse;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;

import java.util.HashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class WebSocketConnectionLimitInterceptorTest {

    @Test
    void enforcesPerIpCapAndReleasesSlotIdempotentlyOnClose() throws Exception {
        WebSocketConnectionLimitInterceptor interceptor = new WebSocketConnectionLimitInterceptor(2, false);
        WebSocketHandler delegate = mock(WebSocketHandler.class);
        WebSocketHandler decorated = interceptor.decorate(delegate);

        Map<String, Object> attrs1 = new HashMap<>();
        Map<String, Object> attrs2 = new HashMap<>();
        Map<String, Object> attrs3 = new HashMap<>();

        assertTrue(handshake(interceptor, "203.0.113.10", null, attrs1));
        assertTrue(handshake(interceptor, "203.0.113.10", null, attrs2));
        assertEquals(2, interceptor.activeConnectionsForIp("203.0.113.10"));

        MockHttpServletResponse rejectedResp = new MockHttpServletResponse();
        MockHttpServletRequest req3 = new MockHttpServletRequest();
        req3.setRemoteAddr("203.0.113.10");
        assertFalse(interceptor.beforeHandshake(
                new ServletServerHttpRequest(req3),
                new ServletServerHttpResponse(rejectedResp),
                delegate,
                attrs3
        ));
        assertEquals(HttpStatus.TOO_MANY_REQUESTS.value(), rejectedResp.getStatus());
        assertEquals(2, interceptor.activeConnectionsForIp("203.0.113.10"));

        // Different IP is still allowed.
        assertTrue(handshake(interceptor, "198.51.100.7", null, new HashMap<>()));
        assertEquals(1, interceptor.activeConnectionsForIp("198.51.100.7"));

        // Closing session 1 frees a slot; double-close is idempotent.
        WebSocketSession session1 = mock(WebSocketSession.class);
        when(session1.getAttributes()).thenReturn(attrs1);
        decorated.afterConnectionClosed(session1, CloseStatus.NORMAL);
        decorated.afterConnectionClosed(session1, CloseStatus.NORMAL);
        assertEquals(1, interceptor.activeConnectionsForIp("203.0.113.10"));

        // New handshake from the first IP now succeeds.
        assertTrue(handshake(interceptor, "203.0.113.10", null, new HashMap<>()));
        assertEquals(2, interceptor.activeConnectionsForIp("203.0.113.10"));
    }

    @Test
    void releasesSlotOnHandshakeFailureAndClosedTransportError() throws Exception {
        WebSocketConnectionLimitInterceptor interceptor = new WebSocketConnectionLimitInterceptor(1, false);
        WebSocketHandler delegate = mock(WebSocketHandler.class);
        WebSocketHandler decorated = interceptor.decorate(delegate);

        MockHttpServletRequest req = new MockHttpServletRequest();
        req.setRemoteAddr("203.0.113.20");
        MockHttpServletResponse resp = new MockHttpServletResponse();
        ServletServerHttpRequest serverReq = new ServletServerHttpRequest(req);
        ServletServerHttpResponse serverResp = new ServletServerHttpResponse(resp);
        Map<String, Object> attrs = new HashMap<>();

        assertTrue(interceptor.beforeHandshake(serverReq, serverResp, delegate, attrs));
        assertEquals(1, interceptor.activeConnectionsForIp("203.0.113.20"));

        // Handshake fails after beforeHandshake -> afterHandshake releases the slot.
        interceptor.afterHandshake(serverReq, serverResp, delegate, new IllegalStateException("upgrade failed"));
        assertEquals(0, interceptor.activeConnectionsForIp("203.0.113.20"));
        assertEquals(0, interceptor.totalTrackedIps());

        // Acquire again, then fail via closed transport error.
        Map<String, Object> attrs2 = new HashMap<>();
        assertTrue(handshake(interceptor, "203.0.113.20", null, attrs2));
        assertEquals(1, interceptor.activeConnectionsForIp("203.0.113.20"));

        WebSocketSession session = mock(WebSocketSession.class);
        when(session.getAttributes()).thenReturn(attrs2);
        when(session.isOpen()).thenReturn(false);
        decorated.handleTransportError(session, new RuntimeException("broken pipe"));
        assertEquals(0, interceptor.activeConnectionsForIp("203.0.113.20"));
    }

    @Test
    void resolvesClientIpViaTrustedProxyHeadersAndSupportsDisablingCap() {
        WebSocketConnectionLimitInterceptor trusted = new WebSocketConnectionLimitInterceptor(1, true);
        assertTrue(handshake(trusted, "10.0.0.5", "198.51.100.1", new HashMap<>()));
        // Same proxy IP, different X-Forwarded-For client -> allowed.
        assertTrue(handshake(trusted, "10.0.0.5", "198.51.100.2", new HashMap<>()));
        // Same X-Forwarded-For client -> rejected.
        assertFalse(handshake(trusted, "10.0.0.5", "198.51.100.1", new HashMap<>()));

        // Disabled cap (0) allows unlimited handshakes.
        WebSocketConnectionLimitInterceptor disabled = new WebSocketConnectionLimitInterceptor(0, false);
        assertTrue(handshake(disabled, "203.0.113.99", null, new HashMap<>()));
        assertTrue(handshake(disabled, "203.0.113.99", null, new HashMap<>()));
        assertEquals(0, disabled.totalTrackedIps());
    }

    @Test
    void releasesSlotWhenHandshakeRejectedWithoutExceptionAndSkipsNonGetRequests() {
        WebSocketConnectionLimitInterceptor interceptor = new WebSocketConnectionLimitInterceptor(1, false);
        WebSocketHandler delegate = mock(WebSocketHandler.class);

        // 1. Non-GET request does not acquire or leak a slot
        MockHttpServletRequest postReq = new MockHttpServletRequest("POST", "/ws");
        postReq.setRemoteAddr("203.0.113.40");
        MockHttpServletResponse postResp = new MockHttpServletResponse();
        assertTrue(interceptor.beforeHandshake(
                new ServletServerHttpRequest(postReq),
                new ServletServerHttpResponse(postResp),
                delegate,
                new HashMap<>()
        ));
        assertEquals(0, interceptor.activeConnectionsForIp("203.0.113.40"));
        assertEquals(0, interceptor.totalTrackedIps());

        // 2. Rejected handshake without exception (e.g., 403 Origin check) releases slot in afterHandshake
        MockHttpServletRequest req403 = new MockHttpServletRequest("GET", "/ws");
        req403.setRemoteAddr("203.0.113.41");
        MockHttpServletResponse resp403 = new MockHttpServletResponse();
        ServletServerHttpRequest sReq403 = new ServletServerHttpRequest(req403);
        ServletServerHttpResponse sResp403 = new ServletServerHttpResponse(resp403);
        assertTrue(interceptor.beforeHandshake(sReq403, sResp403, delegate, new HashMap<>()));
        assertEquals(1, interceptor.activeConnectionsForIp("203.0.113.41"));

        resp403.setStatus(HttpStatus.FORBIDDEN.value());
        interceptor.afterHandshake(sReq403, sResp403, delegate, null);
        assertEquals(0, interceptor.activeConnectionsForIp("203.0.113.41"));
        assertEquals(0, interceptor.totalTrackedIps());

        // 3. Successful upgrade (101 Switching Protocols) retains slot
        MockHttpServletRequest req101 = new MockHttpServletRequest("GET", "/ws");
        req101.setRemoteAddr("203.0.113.42");
        MockHttpServletResponse resp101 = new MockHttpServletResponse();
        ServletServerHttpRequest sReq101 = new ServletServerHttpRequest(req101);
        ServletServerHttpResponse sResp101 = new ServletServerHttpResponse(resp101);
        assertTrue(interceptor.beforeHandshake(sReq101, sResp101, delegate, new HashMap<>()));
        resp101.setStatus(HttpStatus.SWITCHING_PROTOCOLS.value());
        interceptor.afterHandshake(sReq101, sResp101, delegate, null);
        assertEquals(1, interceptor.activeConnectionsForIp("203.0.113.42"));
    }

    private static boolean handshake(
            WebSocketConnectionLimitInterceptor interceptor,
            String remoteAddr,
            String xff,
            Map<String, Object> attributes
    ) {
        MockHttpServletRequest req = new MockHttpServletRequest();
        req.setRemoteAddr(remoteAddr);
        if (xff != null) {
            req.addHeader("X-Forwarded-For", xff);
        }
        MockHttpServletResponse resp = new MockHttpServletResponse();
        return interceptor.beforeHandshake(
                new ServletServerHttpRequest(req),
                new ServletServerHttpResponse(resp),
                mock(WebSocketHandler.class),
                attributes
        );
    }
}
