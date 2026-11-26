package com.hexscript.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;

import java.util.Objects;

/**
 * Configures STOMP over WebSocket at {@code /ws} with per-seat token security.
 */
@Configuration
@EnableWebSocketMessageBroker
public class WebSocketConfig implements WebSocketMessageBrokerConfigurer {

    private final SeatTokenChannelInterceptor seatTokenChannelInterceptor;
    private final String[] allowedOriginPatterns;

    public WebSocketConfig(
            SeatTokenChannelInterceptor seatTokenChannelInterceptor,
            @Value("${hexscript.cors.allowed-origins:http://localhost:3000}") String[] allowedOrigins
    ) {
        this.seatTokenChannelInterceptor = Objects.requireNonNull(
                seatTokenChannelInterceptor, "seatTokenChannelInterceptor must not be null");
        this.allowedOriginPatterns = CorsConfig.normalizeOriginPatterns(allowedOrigins);
    }

    @Override
    public void configureMessageBroker(MessageBrokerRegistry registry) {
        registry.enableSimpleBroker("/queue", "/topic");
        registry.setApplicationDestinationPrefixes("/app");
        registry.setUserDestinationPrefix("/user");
    }

    @Override
    public void registerStompEndpoints(StompEndpointRegistry registry) {
        registry.addEndpoint("/ws")
                .setAllowedOriginPatterns(allowedOriginPatterns);
    }

    @Override
    public void configureClientInboundChannel(ChannelRegistration registration) {
        registration.interceptors(seatTokenChannelInterceptor);
    }
}
