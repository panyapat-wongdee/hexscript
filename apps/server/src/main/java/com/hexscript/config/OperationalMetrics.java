package com.hexscript.config;

import org.springframework.stereotype.Component;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.atomic.LongAdder;

/**
 * Lightweight thread-safe operational counters for single-instance observability.
 */
@Component
public class OperationalMetrics {

    private final LongAdder httpRateLimitRejections = new LongAdder();
    private final LongAdder stompRateLimitRejections = new LongAdder();
    private final LongAdder wsConnectionLimitRejections = new LongAdder();
    private final LongAdder schedulerTicks = new LongAdder();

    public void recordHttpRateLimitRejection() {
        httpRateLimitRejections.increment();
    }

    public void recordStompRateLimitRejection() {
        stompRateLimitRejections.increment();
    }

    public void recordWsConnectionLimitRejection() {
        wsConnectionLimitRejections.increment();
    }

    public void recordSchedulerTick() {
        schedulerTicks.increment();
    }

    public long httpRateLimitRejections() {
        return httpRateLimitRejections.sum();
    }

    public long stompRateLimitRejections() {
        return stompRateLimitRejections.sum();
    }

    public long wsConnectionLimitRejections() {
        return wsConnectionLimitRejections.sum();
    }

    public long schedulerTicks() {
        return schedulerTicks.sum();
    }

    public Map<String, Object> snapshot(int activeRooms, int activeWsConnections) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("activeRooms", activeRooms);
        map.put("activeWsConnections", activeWsConnections);
        map.put("httpRateLimitRejections", httpRateLimitRejections.sum());
        map.put("stompRateLimitRejections", stompRateLimitRejections.sum());
        map.put("wsConnectionLimitRejections", wsConnectionLimitRejections.sum());
        map.put("schedulerTicks", schedulerTicks.sum());
        return Map.copyOf(map);
    }
}
