package com.hexscript.config;

import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.http.server.ServletServerHttpResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.WebSocketHandlerDecorator;
import org.springframework.web.socket.server.HandshakeInterceptor;

import java.net.InetSocketAddress;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Enforces a per-IP concurrent WebSocket connection cap at HTTP handshake time and releases
 * slots idempotently on handshake failure, transport error, or session close.
 */
@Component
public class WebSocketConnectionLimitInterceptor implements HandshakeInterceptor {

    public static final int DEFAULT_MAX_CONNECTIONS_PER_IP = 8;
    public static final int MAX_TRACKED_IPS = 2_000;

    private static final Logger log = LoggerFactory.getLogger(WebSocketConnectionLimitInterceptor.class);
    private static final String ATTR_CLIENT_IP = WebSocketConnectionLimitInterceptor.class.getName() + ".clientIp";
    private static final String ATTR_SLOT_RELEASED = WebSocketConnectionLimitInterceptor.class.getName() + ".released";

    private final int maxConnectionsPerIp;
    private final boolean trustForwardedHeaders;
    private final String clientIpHeader;
    private final OperationalMetrics metrics;
    private final ConcurrentHashMap<String, Integer> activeConnectionsByIp = new ConcurrentHashMap<>();

    public WebSocketConnectionLimitInterceptor(int maxConnectionsPerIp, boolean trustForwardedHeaders) {
        this(maxConnectionsPerIp, trustForwardedHeaders, "", null);
    }

    public WebSocketConnectionLimitInterceptor(
            int maxConnectionsPerIp,
            boolean trustForwardedHeaders,
            OperationalMetrics metrics
    ) {
        this(maxConnectionsPerIp, trustForwardedHeaders, "", metrics);
    }

    @Autowired
    public WebSocketConnectionLimitInterceptor(
            @Value("${hexscript.ws.max-connections-per-ip:" + DEFAULT_MAX_CONNECTIONS_PER_IP + "}") int maxConnectionsPerIp,
            @Value("${hexscript.rate-limit.trust-forwarded-headers:false}") boolean trustForwardedHeaders,
            @Value("${hexscript.rate-limit.client-ip-header:}") String clientIpHeader,
            @Autowired(required = false) OperationalMetrics metrics
    ) {
        this.maxConnectionsPerIp = Math.max(0, maxConnectionsPerIp);
        this.trustForwardedHeaders = trustForwardedHeaders;
        this.clientIpHeader = clientIpHeader != null ? clientIpHeader.trim() : "";
        this.metrics = metrics;
    }

    @Override
    public boolean beforeHandshake(
            ServerHttpRequest request,
            ServerHttpResponse response,
            WebSocketHandler wsHandler,
            Map<String, Object> attributes
    ) {
        if (maxConnectionsPerIp <= 0) {
            return true;
        }
        if (request instanceof ServletServerHttpRequest servletRequest) {
            String method = servletRequest.getServletRequest().getMethod();
            if (method != null && !method.isBlank() && !"GET".equalsIgnoreCase(method)) {
                return true;
            }
        }
        String clientIp = resolveClientIp(request);
        boolean[] allowed = new boolean[1];
        activeConnectionsByIp.compute(clientIp, (ip, existing) -> {
            if (existing == null && activeConnectionsByIp.size() >= MAX_TRACKED_IPS) {
                allowed[0] = false;
                return null;
            }
            int current = existing != null ? existing : 0;
            if (current >= maxConnectionsPerIp) {
                allowed[0] = false;
                return existing;
            }
            allowed[0] = true;
            return current + 1;
        });
        if (!allowed[0]) {
            if (metrics != null) {
                metrics.recordWsConnectionLimitRejection();
            }
            log.warn("Rejected WebSocket handshake: per-IP connection limit ({}) exceeded for ip={}",
                    maxConnectionsPerIp, LogSanitizer.sanitize(clientIp));
            response.setStatusCode(HttpStatus.TOO_MANY_REQUESTS);
            return false;
        }
        AtomicBoolean released = new AtomicBoolean(false);
        attributes.put(ATTR_CLIENT_IP, clientIp);
        attributes.put(ATTR_SLOT_RELEASED, released);
        if (request instanceof ServletServerHttpRequest servletRequest) {
            servletRequest.getServletRequest().setAttribute(ATTR_CLIENT_IP, clientIp);
            servletRequest.getServletRequest().setAttribute(ATTR_SLOT_RELEASED, released);
        }
        return true;
    }

    @Override
    public void afterHandshake(
            ServerHttpRequest request,
            ServerHttpResponse response,
            WebSocketHandler wsHandler,
            Exception exception
    ) {
        boolean rejectedWithoutException = false;
        if (response instanceof ServletServerHttpResponse servletResponse) {
            int status = servletResponse.getServletResponse().getStatus();
            if (status != HttpServletResponse.SC_SWITCHING_PROTOCOLS) {
                rejectedWithoutException = true;
            }
        }
        if (exception != null || rejectedWithoutException) {
            if (exception != null) {
                log.debug("WebSocket handshake failed: {}", exception.getMessage());
            } else {
                log.debug("WebSocket handshake rejected without exception; releasing slot.");
            }
            if (request instanceof ServletServerHttpRequest servletRequest) {
                Object ip = servletRequest.getServletRequest().getAttribute(ATTR_CLIENT_IP);
                Object flag = servletRequest.getServletRequest().getAttribute(ATTR_SLOT_RELEASED);
                if (ip instanceof String clientIp && flag instanceof AtomicBoolean released) {
                    releaseSlot(clientIp, released);
                }
            }
        }
    }

    public WebSocketHandler decorate(WebSocketHandler delegate) {
        return new WebSocketHandlerDecorator(delegate) {
            @Override
            public void handleTransportError(WebSocketSession session, Throwable exception) throws Exception {
                try {
                    super.handleTransportError(session, exception);
                } finally {
                    if (!session.isOpen()) {
                        releaseSlot(session.getAttributes());
                    }
                }
            }

            @Override
            public void afterConnectionClosed(WebSocketSession session, CloseStatus closeStatus) throws Exception {
                try {
                    super.afterConnectionClosed(session, closeStatus);
                } finally {
                    releaseSlot(session.getAttributes());
                }
            }
        };
    }

    public void releaseSlot(Map<String, Object> attributes) {
        if (attributes == null) {
            return;
        }
        Object releasedFlag = attributes.get(ATTR_SLOT_RELEASED);
        Object clientIpObj = attributes.get(ATTR_CLIENT_IP);
        if (releasedFlag instanceof AtomicBoolean released && clientIpObj instanceof String clientIp) {
            releaseSlot(clientIp, released);
        }
    }

    private void releaseSlot(String clientIp, AtomicBoolean released) {
        if (released.compareAndSet(false, true)) {
            activeConnectionsByIp.computeIfPresent(clientIp, (ip, count) -> count <= 1 ? null : count - 1);
        }
    }

    public int totalActiveConnections() {
        int total = 0;
        for (Integer count : activeConnectionsByIp.values()) {
            if (count != null) {
                total += count;
            }
        }
        return total;
    }

    int activeConnectionsForIp(String ip) {
        return activeConnectionsByIp.getOrDefault(ip, 0);
    }

    int totalTrackedIps() {
        return activeConnectionsByIp.size();
    }

    private String resolveClientIp(ServerHttpRequest request) {
        if (request instanceof ServletServerHttpRequest servletRequest) {
            return ForwardedHeaderSupport.resolveClientIp(
                    servletRequest.getServletRequest(),
                    trustForwardedHeaders,
                    clientIpHeader
            );
        }
        InetSocketAddress remote = request != null ? request.getRemoteAddress() : null;
        if (remote == null) {
            return "unknown";
        }
        if (remote.getAddress() != null) {
            return remote.getAddress().getHostAddress();
        }
        return remote.getHostString();
    }
}
