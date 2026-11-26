package com.hexscript.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.util.Arrays;

/**
 * Configures CORS origins for REST endpoints under {@code /api/**}.
 */
@Configuration
public class CorsConfig implements WebMvcConfigurer {

    private static final String DEFAULT_ALLOWED_ORIGIN = "http://localhost:3000";

    private final String[] allowedOriginPatterns;

    public CorsConfig(@Value("${hexscript.cors.allowed-origins:" + DEFAULT_ALLOWED_ORIGIN + "}") String[] allowedOrigins) {
        this.allowedOriginPatterns = normalizeOriginPatterns(allowedOrigins);
    }

    @Override
    public void addCorsMappings(CorsRegistry registry) {
        registry.addMapping("/api/**")
                .allowedOriginPatterns(allowedOriginPatterns)
                .allowedMethods("GET", "POST", "PUT", "DELETE", "OPTIONS")
                .allowedHeaders("*")
                .allowCredentials(true)
                .maxAge(3600);
    }

    static String[] normalizeOriginPatterns(String[] rawOrigins) {
        if (rawOrigins == null) {
            return new String[]{DEFAULT_ALLOWED_ORIGIN};
        }
        String[] normalized = Arrays.stream(rawOrigins)
                .filter(s -> s != null)
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .toArray(String[]::new);
        return normalized.length == 0 ? new String[]{DEFAULT_ALLOWED_ORIGIN} : normalized;
    }
}
