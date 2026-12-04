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
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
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
    void chunkedOversizedValidateRequestReturns413() throws Exception {
        String oversizedJson = "{\"script\":\"" + "x".repeat(270_000) + "\"}";
        byte[] payloadBytes = oversizedJson.getBytes(java.nio.charset.StandardCharsets.UTF_8);

        mockMvc.perform(servletContext -> {
                    var req = new org.springframework.mock.web.MockHttpServletRequest(
                            servletContext, "POST", "/api/plans/validate") {
                        @Override
                        public long getContentLengthLong() {
                            return -1L;
                        }

                        @Override
                        public int getContentLength() {
                            return -1;
                        }
                    };
                    req.setRemoteAddr("198.51.100.201");
                    req.setContent(payloadBytes);
                    req.setContentType(MediaType.APPLICATION_JSON_VALUE);
                    req.addHeader("Transfer-Encoding", "chunked");
                    return req;
                })
                .andExpect(status().isPayloadTooLarge())
                .andExpect(jsonPath("$.error").value("PAYLOAD_TOO_LARGE"));
    }

    @Test
    void contentLengthOversizedValidateRequestReturns413() throws Exception {
        String oversizedJson = "{\"script\":\"" + "x".repeat(270_000) + "\"}";

        mockMvc.perform(post("/api/plans/validate")
                        .with(req -> {
                            req.setRemoteAddr("198.51.100.202");
                            return req;
                        })
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(oversizedJson))
                .andExpect(status().isPayloadTooLarge())
                .andExpect(jsonPath("$.error").value("PAYLOAD_TOO_LARGE"));
    }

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
