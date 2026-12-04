package com.hexscript.config;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.server.PathContainer;
import org.springframework.http.server.RequestPath;

/**
 * Canonicalizes servlet request URIs by stripping RFC 3986 matrix parameters ({@code ;key=val})
 * and decoding path segments consistently with Spring MVC routing.
 */
public final class RequestPathNormalizer {

    private RequestPathNormalizer() {
    }

    public static String normalizePath(HttpServletRequest request) {
        if (request == null) {
            return null;
        }
        return normalizePath(request.getRequestURI(), request.getContextPath());
    }

    public static String normalizePath(String rawUri, String contextPath) {
        if (rawUri == null) {
            return null;
        }
        try {
            PathContainer path = RequestPath.parse(rawUri, contextPath != null ? contextPath : "")
                    .pathWithinApplication();
            StringBuilder sb = new StringBuilder();
            for (PathContainer.Element element : path.elements()) {
                if (element instanceof PathContainer.PathSegment segment) {
                    String value = segment.valueToMatch();
                    if (!value.isEmpty()) {
                        sb.append('/').append(value);
                    }
                }
            }
            return sb.isEmpty() ? "/" : sb.toString();
        } catch (IllegalArgumentException ex) {
            return stripMatrixFallback(rawUri);
        }
    }

    private static String stripMatrixFallback(String rawUri) {
        String[] parts = rawUri.split("/");
        StringBuilder sb = new StringBuilder();
        for (String part : parts) {
            int semi = part.indexOf(';');
            String clean = semi >= 0 ? part.substring(0, semi) : part;
            if (!clean.isEmpty()) {
                sb.append('/').append(clean);
            }
        }
        return sb.isEmpty() ? "/" : sb.toString();
    }
}
