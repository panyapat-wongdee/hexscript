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

    private final RoomManager roomManager;
    private final RoomBroadcaster broadcaster;
    private final Clock clock;
    private final ConcurrentHashMap<String, Set<String>> activeSessionsByToken = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, SeatPrincipal> principalByWsSessionId = new ConcurrentHashMap<>();

    @Autowired
    public WebSocketPresenceListener(RoomManager roomManager, RoomBroadcaster broadcaster) {
        this(roomManager, broadcaster, Clock.systemUTC());
    }

    public WebSocketPresenceListener(RoomManager roomManager, RoomBroadcaster broadcaster, Clock clock) {
        this.roomManager = Objects.requireNonNull(roomManager, "roomManager must not be null");
        this.broadcaster = Objects.requireNonNull(broadcaster, "broadcaster must not be null");
        this.clock = Objects.requireNonNull(clock, "clock must not be null");
    }

    @EventListener
    public void onSessionConnected(SessionConnectedEvent event) {
        StompHeaderAccessor accessor = StompHeaderAccessor.wrap(event.getMessage());
        String wsSessionId = accessor.getSessionId();
        SeatPrincipal principal = extractPrincipal(event.getUser(), accessor.getUser());
        if (wsSessionId == null || principal == null) {
            return;
        }
        principalByWsSessionId.put(wsSessionId, principal);
        boolean[] transitionedToConnected = new boolean[1];
        activeSessionsByToken.compute(principal.seatToken(), (token, existing) -> {
            Set<String> set = existing != null ? existing : ConcurrentHashMap.newKeySet();
            if (set.isEmpty()) {
                transitionedToConnected[0] = true;
            }
            set.add(wsSessionId);
            return set;
        });
        if (transitionedToConnected[0]) {
            boolean stateChanged = roomManager.onPrincipalConnected(principal, clock.millis());
            if (stateChanged) {
                roomManager.findSession(principal.roomId()).ifPresent(broadcaster::broadcastRoomState);
            }
        }
    }

    @EventListener
    public void onSessionDisconnect(SessionDisconnectEvent event) {
        StompHeaderAccessor accessor = StompHeaderAccessor.wrap(event.getMessage());
        String wsSessionId = event.getSessionId() != null ? event.getSessionId() : accessor.getSessionId();
        if (wsSessionId == null) {
            return;
        }
        SeatPrincipal principal = principalByWsSessionId.remove(wsSessionId);
        if (principal == null) {
            principal = extractPrincipal(event.getUser(), accessor.getUser());
        }
        if (principal == null) {
            return;
        }
        boolean[] transitionedToDisconnected = new boolean[1];
        activeSessionsByToken.computeIfPresent(principal.seatToken(), (token, set) -> {
            set.remove(wsSessionId);
            if (set.isEmpty()) {
                transitionedToDisconnected[0] = true;
                return null;
            }
            return set;
        });
        if (transitionedToDisconnected[0]) {
            boolean stateChanged = roomManager.onPrincipalDisconnected(principal, clock.millis());
            if (stateChanged) {
                roomManager.findSession(principal.roomId()).ifPresent(broadcaster::broadcastRoomState);
            }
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
