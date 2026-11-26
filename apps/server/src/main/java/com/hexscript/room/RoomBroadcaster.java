package com.hexscript.room;

import com.hexscript.api.dto.RoomViewResponse;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;

import java.util.Objects;

/**
 * Projects and pushes viewer-scoped room snapshots over STOMP user queues.
 */
@Component
public class RoomBroadcaster {

    public static final String USER_STATE_QUEUE = "/queue/state";

    private final SimpMessagingTemplate messagingTemplate;

    public RoomBroadcaster(SimpMessagingTemplate messagingTemplate) {
        this.messagingTemplate = Objects.requireNonNull(messagingTemplate, "messagingTemplate must not be null");
    }

    public void broadcastRoomState(GameSession session) {
        Objects.requireNonNull(session, "session must not be null");
        for (SeatPrincipal principal : session.humanPrincipals()) {
            sendStateToSeat(session, principal);
        }
    }

    public void sendStateToSeat(GameSession session, SeatPrincipal principal) {
        Objects.requireNonNull(session, "session must not be null");
        Objects.requireNonNull(principal, "principal must not be null");
        RoomViewResponse view = RoomViewProjection.project(session, principal.seatIndex());
        messagingTemplate.convertAndSendToUser(principal.getName(), USER_STATE_QUEUE, view);
    }
}
