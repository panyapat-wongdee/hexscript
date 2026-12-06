package com.hexscript.config;

import com.hexscript.room.RoomBroadcaster;
import com.hexscript.room.RoomManager;
import com.hexscript.room.SeatPrincipal;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.event.EventListener;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.messaging.SessionConnectedEvent;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;
import org.springframework.web.socket.messaging.SessionSubscribeEvent;

import java.security.Principal;
import java.time.Clock;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Tracks active STOMP WebSocket sessions per seatToken so tab-refresh overlaps do not trigger false disconnects.
 */
@Component
public class WebSocketPresenceListener {

    private static final long TOMBSTONE_TTL_MS = 60_000L;
    private static final int MAX_TOMBSTONES = 4_096;

    private final RoomManager roomManager;
    private final RoomBroadcaster broadcaster;
    private final Clock clock;
    private SeatTokenChannelInterceptor seatTokenChannelInterceptor;
    private final Object presenceLock = new Object();
    private final ConcurrentHashMap<String, Set<String>> activeSessionsByToken = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, SeatPrincipal> principalByWsSessionId = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Long> disconnectedTombstones = new ConcurrentHashMap<>();

    @Autowired
    public WebSocketPresenceListener(RoomManager roomManager, RoomBroadcaster broadcaster) {
        this(roomManager, broadcaster, Clock.systemUTC());
    }

    public WebSocketPresenceListener(RoomManager roomManager, RoomBroadcaster broadcaster, Clock clock) {
        this.roomManager = Objects.requireNonNull(roomManager, "roomManager must not be null");
        this.broadcaster = Objects.requireNonNull(broadcaster, "broadcaster must not be null");
        this.clock = Objects.requireNonNull(clock, "clock must not be null");
    }

    @Autowired(required = false)
    public void setSeatTokenChannelInterceptor(SeatTokenChannelInterceptor seatTokenChannelInterceptor) {
        this.seatTokenChannelInterceptor = seatTokenChannelInterceptor;
    }

    @EventListener
    public void onSessionConnected(SessionConnectedEvent event) {
        StompHeaderAccessor accessor = StompHeaderAccessor.wrap(event.getMessage());
        String wsSessionId = accessor.getSessionId();
        SeatPrincipal principal = extractPrincipal(event.getUser(), accessor.getUser());
        if (wsSessionId == null || principal == null) {
            return;
        }
        boolean[] stateChanged = new boolean[1];
        long nowMs = clock.millis();
        SeatPrincipal[] displacedPrincipal = new SeatPrincipal[1];
        synchronized (presenceLock) {
            if (disconnectedTombstones.remove(wsSessionId) != null) {
                return;
            }
            SeatPrincipal previous = principalByWsSessionId.put(wsSessionId, principal);
            if (previous != null && !Objects.equals(previous.seatToken(), principal.seatToken())) {
                activeSessionsByToken.computeIfPresent(previous.seatToken(), (t, set) -> {
                    set.remove(wsSessionId);
                    if (set.isEmpty()) {
                        displacedPrincipal[0] = previous;
                        stateChanged[0] |= roomManager.onPrincipalDisconnected(previous, nowMs);
                        return null;
                    }
                    return set;
                });
            }
            activeSessionsByToken.compute(principal.seatToken(), (token, existing) -> {
                Set<String> set = existing != null ? existing : ConcurrentHashMap.newKeySet();
                if (set.isEmpty()) {
                    stateChanged[0] |= roomManager.onPrincipalConnected(principal, nowMs);
                }
                set.add(wsSessionId);
                return set;
            });
        }
        if (displacedPrincipal[0] != null) {
            broadcaster.clearPrincipalBaseline(displacedPrincipal[0].roomId(), displacedPrincipal[0].getName());
            if (stateChanged[0] && !Objects.equals(displacedPrincipal[0].roomId(), principal.roomId())) {
                roomManager.findSession(displacedPrincipal[0].roomId()).ifPresent(broadcaster::broadcastRoomState);
            }
        }
        if (stateChanged[0]) {
            roomManager.findSession(principal.roomId()).ifPresent(broadcaster::broadcastRoomState);
        }
    }

    @EventListener
    public void onSessionSubscribe(SessionSubscribeEvent event) {
        StompHeaderAccessor accessor = StompHeaderAccessor.wrap(event.getMessage());
        if (!"/user/queue/state".equals(accessor.getDestination())) {
            return;
        }
        SeatPrincipal principal = extractPrincipal(event.getUser(), accessor.getUser());
        if (principal != null) {
            broadcaster.clearPrincipalBaseline(principal.roomId(), principal.getName());
        }
    }

    @EventListener
    public void onSessionDisconnect(SessionDisconnectEvent event) {
        StompHeaderAccessor accessor = StompHeaderAccessor.wrap(event.getMessage());
        String wsSessionId = event.getSessionId() != null ? event.getSessionId() : accessor.getSessionId();
        if (wsSessionId == null) {
            return;
        }
        if (seatTokenChannelInterceptor != null) {
            seatTokenChannelInterceptor.clearSession(wsSessionId);
        }
        long nowMs = clock.millis();
        SeatPrincipal principal;
        boolean[] stateChanged = new boolean[1];
        boolean[] lastSessionClosed = new boolean[1];
        synchronized (presenceLock) {
            disconnectedTombstones.entrySet().removeIf(e -> nowMs - e.getValue() >= TOMBSTONE_TTL_MS);
            SeatPrincipal removedPrincipal = principalByWsSessionId.remove(wsSessionId);
            if (removedPrincipal == null) {
                if (disconnectedTombstones.size() >= MAX_TOMBSTONES
                        && !disconnectedTombstones.containsKey(wsSessionId)) {
                    int toRemove = Math.max(1, disconnectedTombstones.size() - MAX_TOMBSTONES + 1);
                    disconnectedTombstones.entrySet().stream()
                            .sorted(java.util.Map.Entry.comparingByValue())
                            .limit(toRemove)
                            .map(java.util.Map.Entry::getKey)
                            .toList()
                            .forEach(disconnectedTombstones::remove);
                }
                disconnectedTombstones.put(wsSessionId, nowMs);
                return;
            }
            principal = removedPrincipal;
            activeSessionsByToken.computeIfPresent(principal.seatToken(), (token, set) -> {
                set.remove(wsSessionId);
                if (set.isEmpty()) {
                    lastSessionClosed[0] = true;
                    stateChanged[0] = roomManager.onPrincipalDisconnected(principal, nowMs);
                    return null;
                }
                return set;
            });
        }
        if (lastSessionClosed[0]) {
            broadcaster.clearPrincipalBaseline(principal.roomId(), principal.seatToken());
        }
        if (stateChanged[0]) {
            roomManager.findSession(principal.roomId()).ifPresent(broadcaster::broadcastRoomState);
        }
    }

    private static SeatPrincipal extractPrincipal(Principal primary, Principal fallback) {
        if (primary instanceof SeatPrincipal sp) {
            return sp;
        }
        if (fallback instanceof SeatPrincipal sp) {
            return sp;
        }
        return null;
    }
}
