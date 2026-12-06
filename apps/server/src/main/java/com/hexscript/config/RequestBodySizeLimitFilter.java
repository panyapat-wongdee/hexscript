package com.hexscript.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;

/**
 * Caps REST JSON request body sizes under {@code /api/**} before Jackson deserialization
 * to protect constrained single-instance memory from multi-megabyte payload bursts.
 */
@Component
@Order(Ordered.LOWEST_PRECEDENCE - 5)
public class RequestBodySizeLimitFilter extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger(RequestBodySizeLimitFilter.class);
    private static final String PAYLOAD_TOO_LARGE_JSON =
            "{\"status\":413,\"error\":\"PAYLOAD_TOO_LARGE\","
                    + "\"message\":\"Request payload exceeds maximum allowed size.\","
                    + "\"diagnostics\":[]}";

    private final long maxRequestBodyBytes;

    public RequestBodySizeLimitFilter(
            @Value("${hexscript.http.max-request-body-bytes:262144}") long maxRequestBodyBytes
    ) {
        this.maxRequestBodyBytes = Math.max(1L, maxRequestBodyBytes);
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        String normalizedUri = RequestPathNormalizer.normalizePath(request);
        if (normalizedUri == null || (!normalizedUri.startsWith("/api/") && !"/api".equals(normalizedUri))) {
            filterChain.doFilter(request, response);
            return;
        }

        if (request.getContentLengthLong() > maxRequestBodyBytes) {
            log.warn("Rejected oversized request body method={} path={} contentLength={} limit={}",
                    request.getMethod(), LogSanitizer.sanitize(normalizedUri), request.getContentLengthLong(), maxRequestBodyBytes);
            writePayloadTooLarge(response);
            return;
        }

        BoundedRequestWrapper wrapped = new BoundedRequestWrapper(request, maxRequestBodyBytes);
        try {
            filterChain.doFilter(wrapped, response);
        } catch (Throwable ex) {
            if (hasPayloadTooLargeCause(ex)) {
                log.warn("Rejected oversized streaming request body method={} path={} limit={}",
                        request.getMethod(), LogSanitizer.sanitize(normalizedUri), maxRequestBodyBytes);
                if (!response.isCommitted()) {
                    writePayloadTooLarge(response);
                }
                return;
            }
            if (ex instanceof ServletException se) {
                throw se;
            }
            if (ex instanceof IOException ioe) {
                throw ioe;
            }
            if (ex instanceof RuntimeException re) {
                throw re;
            }
            throw new ServletException(ex);
        }
    }

    private static void writePayloadTooLarge(HttpServletResponse response) throws IOException {
        response.setStatus(413);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.setContentType("application/json");
        response.getWriter().write(PAYLOAD_TOO_LARGE_JSON);
    }

    public static boolean hasPayloadTooLargeCause(Throwable ex) {
        Throwable current = ex;
        int depth = 0;
        while (current != null && depth < 16) {
            if (current instanceof RequestPayloadTooLargeException) {
                return true;
            }
            current = current.getCause();
            depth++;
        }
        return false;
    }

    private static final class BoundedRequestWrapper extends HttpServletRequestWrapper {
        private final long maxBytes;
        private ServletInputStream cachedInputStream;
        private BufferedReader cachedReader;

        BoundedRequestWrapper(HttpServletRequest request, long maxBytes) {
            super(request);
            this.maxBytes = maxBytes;
        }

        @Override
        public ServletInputStream getInputStream() throws IOException {
            if (cachedInputStream == null) {
                cachedInputStream = new BoundedServletInputStream(super.getInputStream(), maxBytes);
            }
            return cachedInputStream;
        }

        @Override
        public BufferedReader getReader() throws IOException {
            if (cachedReader == null) {
                String enc = getCharacterEncoding();
                Charset charset = enc != null ? Charset.forName(enc) : StandardCharsets.UTF_8;
                cachedReader = new BufferedReader(new InputStreamReader(getInputStream(), charset));
            }
            return cachedReader;
        }
    }

    private static final class BoundedServletInputStream extends ServletInputStream {
        private final ServletInputStream delegate;
        private final long maxBytes;
        private long bytesRead;

        BoundedServletInputStream(ServletInputStream delegate, long maxBytes) {
            this.delegate = delegate;
            this.maxBytes = maxBytes;
        }

        private void countBytes(long count) {
            if (count <= 0) {
                return;
            }
            bytesRead += count;
            if (bytesRead > maxBytes) {
                throw new RequestPayloadTooLargeException();
            }
        }

        @Override
        public int read() throws IOException {
            int b = delegate.read();
            if (b != -1) {
                countBytes(1);
            }
            return b;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            int n = delegate.read(b, off, len);
            if (n > 0) {
                countBytes(n);
            }
            return n;
        }

        @Override
        public boolean isFinished() {
            return delegate.isFinished();
        }

        @Override
        public boolean isReady() {
            return delegate.isReady();
        }

        @Override
        public void setReadListener(ReadListener readListener) {
            delegate.setReadListener(readListener);
        }

        @Override
        public void close() throws IOException {
            delegate.close();
        }
    }
}
