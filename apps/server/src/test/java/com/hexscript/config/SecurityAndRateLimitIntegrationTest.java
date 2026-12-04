package com.hexscript.config;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(properties = {
        "hexscript.rate-limit.enabled=true",
        "hexscript.cors.allowed-origins=http://localhost:3000"
})
class SecurityAndRateLimitIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    void rateLimited429ResponsePreservesCorsAndSecurityHeaders() throws Exception {
        for (int i = 0; i < 5; i++) {
            mockMvc.perform(post("/api/rooms")
                            .header("Origin", "http://localhost:3000")
                            .with(req -> { req.setRemoteAddr("198.51.100.200"); return req; })
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{}"))
                    .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                    .andExpect(header().string("X-Frame-Options", "DENY"))
                    .andExpect(header().string("Cache-Control", "no-store"));
        }

        mockMvc.perform(post("/api/rooms")
                        .header("Origin", "http://localhost:3000")
                        .with(req -> { req.setRemoteAddr("198.51.100.200"); return req; })
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().string("Access-Control-Allow-Origin", "http://localhost:3000"))
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andExpect(header().string("Cache-Control", "no-store"));
    }
}
