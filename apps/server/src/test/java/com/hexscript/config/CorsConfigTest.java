package com.hexscript.config;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;

class CorsConfigTest {

    @Test
    void normalizesNullBlankTrimmedAndWildcardOriginPatterns() {
        assertArrayEquals(new String[]{"http://localhost:3000"}, CorsConfig.normalizeOriginPatterns(null));
        assertArrayEquals(new String[]{"http://localhost:3000"}, CorsConfig.normalizeOriginPatterns(new String[]{"", "   "}));
        assertArrayEquals(
                new String[]{"https://app.example.com", "https://*.vercel.app"},
                CorsConfig.normalizeOriginPatterns(new String[]{" https://app.example.com ", "", "https://*.vercel.app"})
        );
    }
}
