package com.hexscript.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import org.springframework.web.filter.CorsFilter;

import java.util.Arrays;
import java.util.List;

/**
 * Configures CORS origins for REST endpoints under {@code /api/**}.
 */
@Configuration
public class CorsConfig {

    private static final String DEFAULT_ALLOWED_ORIGIN = "http://localhost:3000";

    private final String[] allowedOriginPatterns;

    public CorsConfig(@Value("${hexscript.cors.allowed-origins:" + DEFAULT_ALLOWED_ORIGIN + "}") String[] allowedOrigins) {
        this.allowedOriginPatterns = normalizeOriginPatterns(allowedOrigins);
    }

    public CorsFilter corsFilter() {
        CorsConfiguration config = new CorsConfiguration();
        config.setAllowedOriginPatterns(List.of(allowedOriginPatterns));
        config.setAllowedMethods(List.of("GET", "POST", "DELETE", "OPTIONS"));
        config.setAllowedHeaders(List.of("Content-Type", "X-Seat-Token", "Accept", "X-Request-Id"));
        config.setExposedHeaders(List.of("Retry-After", "X-Request-Id"));
        config.setAllowCredentials(false);
        config.setMaxAge(3600L);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/api/**", config);
        return new CorsFilter(source);
    }

    @Bean
    public FilterRegistrationBean<CorsFilter> corsFilterRegistration() {
        FilterRegistrationBean<CorsFilter> registration = new FilterRegistrationBean<>(corsFilter());
        registration.setOrder(Ordered.HIGHEST_PRECEDENCE);
        return registration;
    }

    static String[] normalizeOriginPatterns(String[] rawOrigins) {
        if (rawOrigins == null) {
            return new String[]{DEFAULT_ALLOWED_ORIGIN};
        }
        String[] normalized = Arrays.stream(rawOrigins)
                .filter(s -> s != null)
                .map(s -> s.trim().replaceAll("/+$", ""))
                .filter(s -> !s.isEmpty())
                .toArray(String[]::new);
        return normalized.length == 0 ? new String[]{DEFAULT_ALLOWED_ORIGIN} : normalized;
    }
}
