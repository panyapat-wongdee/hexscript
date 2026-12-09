package com.hexscript.config;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ForwardedHeaderSupportTest {

    @Test
    void isForwardedHttpsIgnoresHeaderWhenTrustDisabled() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRemoteAddr("10.0.0.5");
        request.addHeader("X-Forwarded-Proto", "https");

        assertFalse(ForwardedHeaderSupport.isForwardedHttps(request, false));
    }

    @Test
    void isForwardedHttpsIgnoresHeaderFromPublicRemoteAddress() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRemoteAddr("198.51.100.12");
        request.addHeader("X-Forwarded-Proto", "https");

        assertFalse(ForwardedHeaderSupport.isForwardedHttps(request, true));
    }

    @Test
    void isForwardedHttpsAcceptsTrustedSingleHttpsHeader() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRemoteAddr("10.20.30.40");
        request.addHeader("X-Forwarded-Proto", "https");

        assertTrue(ForwardedHeaderSupport.isForwardedHttps(request, true));
    }

    @Test
    void isForwardedHttpsUsesRightmostHopWhenLeftmostHttpIsSpoofed() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRemoteAddr("100.64.0.10");
        request.addHeader("X-Forwarded-Proto", "http, https");

        assertTrue(ForwardedHeaderSupport.isForwardedHttps(request, true));
    }

    @Test
    void isForwardedHttpsRejectsSpoofedLeftmostHttpsWhenRightmostHopIsHttp() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRemoteAddr("172.16.0.4");
        request.addHeader("X-Forwarded-Proto", "https, http");

        assertFalse(ForwardedHeaderSupport.isForwardedHttps(request, true));
    }

    @Test
    void isForwardedHttpsUsesLastHeaderWhenMultipleProtoHeadersExist() {
        MockHttpServletRequest httpsLast = new MockHttpServletRequest();
        httpsLast.setRemoteAddr("127.0.0.1");
        httpsLast.addHeader("X-Forwarded-Proto", "http");
        httpsLast.addHeader("X-Forwarded-Proto", "https");
        assertTrue(ForwardedHeaderSupport.isForwardedHttps(httpsLast, true));

        MockHttpServletRequest httpLast = new MockHttpServletRequest();
        httpLast.setRemoteAddr("127.0.0.1");
        httpLast.addHeader("X-Forwarded-Proto", "https");
        httpLast.addHeader("X-Forwarded-Proto", "http");
        assertFalse(ForwardedHeaderSupport.isForwardedHttps(httpLast, true));
    }

    @Test
    void isForwardedHttpsIgnoresTrailingBlankHopsAndNullRequest() {
        assertFalse(ForwardedHeaderSupport.isForwardedHttps(null, true));

        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setRemoteAddr("10.0.0.1");
        request.addHeader("X-Forwarded-Proto", "http, https,  ");
        assertTrue(ForwardedHeaderSupport.isForwardedHttps(request, true));
    }
}
