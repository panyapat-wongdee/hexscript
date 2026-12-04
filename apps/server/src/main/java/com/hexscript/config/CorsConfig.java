package com.hexscript.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import org.springframework.web.filter.CorsFilter;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.util.Arrays;
import java.util.List;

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

    public CorsFilter corsFilter() {
        CorsConfiguration config = new CorsConfiguration();
        config.setAllowedOriginPatterns(List.of(allowedOriginPatterns));
        config.setAllowedMethods(List.of("GET", "POST", "PUT", "DELETE", "OPTIONS"));
        config.setAllowedHeaders(List.of("*"));
        config.setAllowCredentials(true);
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
