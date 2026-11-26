package com.hexscript.api.dto;

/**
 * STOMP request payload for submitting an initial or revised construction plan.
 */
public record PlanSubmitRequest(String script) {
}
