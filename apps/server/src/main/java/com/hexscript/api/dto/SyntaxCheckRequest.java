package com.hexscript.api.dto;

/**
 * Request payload to validate a construction plan without mutating room state.
 */
public record SyntaxCheckRequest(String script) {
}
