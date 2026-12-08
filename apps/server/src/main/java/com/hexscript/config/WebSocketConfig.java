package com.hexscript.config;

import jakarta.servlet.ServletContext;
import jakarta.websocket.server.ServerContainer;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketTransportRegistration;

import java.util.Objects;

/**
 * Configures STOMP over WebSocket at {@code /ws} with per-seat token security.
 */
@Configuration
@EnableWebSocketMessageBroker
public class WebSocketConfig implements WebSocketMessageBrokerConfigurer {

    private static final int MAX_STOMP_MESSAGE_BYTES = 256 * 1024;
    private static final int SEND_BUFFER_SIZE_LIMIT_BYTES = 1024 * 1024;
    private static final int SEND_TIME_LIMIT_MS = 20_000;
    private static final int DEFAULT_TIME_TO_FIRST_MESSAGE_MS = 5_000;
    private static final long DEFAULT_MAX_SESSION_IDLE_TIMEOUT_MS = 60_000L;

    private final SeatTokenChannelInterceptor seatTokenChannelInterceptor;
    private final WebSocketConnectionLimitInterceptor connectionLimitInterceptor;
    private final String[] allowedOriginPatterns;
    private final int timeToFirstMessageMs;
    private final long maxSessionIdleTimeoutMs;

    @org.springframework.beans.factory.annotation.Autowired
    public WebSocketConfig(
            SeatTokenChannelInterceptor seatTokenChannelInterceptor,
            WebSocketConnectionLimitInterceptor connectionLimitInterceptor,
            @Value("${hexscript.cors.allowed-origins:http://localhost:3000}") String[] allowedOrigins,
            @Value("${hexscript.ws.time-to-first-message-ms:" + DEFAULT_TIME_TO_FIRST_MESSAGE_MS + "}") int timeToFirstMessageMs,
            @Value("${hexscript.ws.max-session-idle-timeout-ms:" + DEFAULT_MAX_SESSION_IDLE_TIMEOUT_MS + "}") long maxSessionIdleTimeoutMs
    ) {
        this.seatTokenChannelInterceptor = Objects.requireNonNull(
                seatTokenChannelInterceptor, "seatTokenChannelInterceptor must not be null");
        this.connectionLimitInterceptor = Objects.requireNonNull(
                connectionLimitInterceptor, "connectionLimitInterceptor must not be null");
        this.allowedOriginPatterns = CorsConfig.normalizeOriginPatterns(allowedOrigins);
        this.timeToFirstMessageMs = Math.max(1_000, timeToFirstMessageMs);
        this.maxSessionIdleTimeoutMs = Math.max(1_000L, maxSessionIdleTimeoutMs);
    }

    @Override
    public void configureMessageBroker(MessageBrokerRegistry registry) {
        registry.enableSimpleBroker("/queue", "/topic")
                .setHeartbeatValue(new long[]{15_000L, 15_000L})
                .setTaskScheduler(stompHeartbeatScheduler());
        registry.setApplicationDestinationPrefixes("/app");
        registry.setUserDestinationPrefix("/user");
        registry.setPreservePublishOrder(true);
    }

    @Bean
    public ThreadPoolTaskScheduler stompHeartbeatScheduler() {
        ThreadPoolTaskScheduler scheduler = new ThreadPoolTaskScheduler();
        scheduler.setPoolSize(1);
        scheduler.setThreadNamePrefix("hexscript-ws-hb-");
        scheduler.setDaemon(true);
        scheduler.initialize();
        return scheduler;
    }

    @Override
    public void registerStompEndpoints(StompEndpointRegistry registry) {
        registry.addEndpoint("/ws")
                .setAllowedOriginPatterns(allowedOriginPatterns)
                .addInterceptors(connectionLimitInterceptor);
    }

    @Override
    public void configureClientInboundChannel(ChannelRegistration registration) {
        registration.interceptors(seatTokenChannelInterceptor);
    }

    @Override
    public void configureWebSocketTransport(WebSocketTransportRegistration registry) {
        registry.setMessageSizeLimit(MAX_STOMP_MESSAGE_BYTES);
        registry.setSendBufferSizeLimit(SEND_BUFFER_SIZE_LIMIT_BYTES);
        registry.setSendTimeLimit(SEND_TIME_LIMIT_MS);
        registry.setTimeToFirstMessage(timeToFirstMessageMs);
        registry.addDecoratorFactory(connectionLimitInterceptor::decorate);
    }

    @Bean
    public SmartInitializingSingleton webSocketContainerBufferCustomizer(ObjectProvider<ServletContext> servletContextProvider) {
        return () -> servletContextProvider.ifAvailable(servletContext -> {
            if (servletContext.getAttribute(ServerContainer.class.getName()) instanceof ServerContainer container) {
                container.setDefaultMaxTextMessageBufferSize(MAX_STOMP_MESSAGE_BYTES);
                container.setDefaultMaxBinaryMessageBufferSize(MAX_STOMP_MESSAGE_BYTES);
                container.setDefaultMaxSessionIdleTimeout(maxSessionIdleTimeoutMs);
            }
        });
    }
}
