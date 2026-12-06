package com.hexscript.room;

import com.hexscript.api.dto.ApiErrorResponse;
import com.hexscript.api.dto.EmoteEvent;
import com.hexscript.api.dto.RoomDeltaMessage;
import com.hexscript.api.dto.RoomViewResponse;
import com.hexscript.api.dto.TileView;
import com.hexscript.api.dto.TurnEventView;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Predicate;

/**
 * Projects and pushes viewer-scoped room snapshots, incremental EXECUTING deltas, and emotes over STOMP user queues.
 */
@Component
public class RoomBroadcaster {

    public static final String USER_STATE_QUEUE = "/queue/state";
    public static final String USER_EMOTE_QUEUE = "/queue/emotes";
    public static final String USER_ERROR_QUEUE = "/queue/errors";

    private final SimpMessagingTemplate messagingTemplate;
    private final ConcurrentHashMap<String, RoomViewResponse> lastSnapshotsByPrincipal = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Object> roomLocks = new ConcurrentHashMap<>();
    private volatile long idleTtlMs = 600_000L;
    private volatile long finishedTtlMs = 60_000L;
    private volatile Clock clock = Clock.systemUTC();

    public RoomBroadcaster(SimpMessagingTemplate messagingTemplate) {
        this.messagingTemplate = Objects.requireNonNull(messagingTemplate, "messagingTemplate must not be null");
    }

    public void configureLifecycle(long idleTtlMs, long finishedTtlMs, Clock clock) {
        this.idleTtlMs = idleTtlMs;
        this.finishedTtlMs = finishedTtlMs;
        this.clock = Objects.requireNonNull(clock, "clock must not be null");
    }

    public void broadcastRoomState(GameSession session) {
        broadcastInternal(session, false);
    }

    public void broadcastRoomTick(GameSession session) {
        broadcastInternal(session, true);
    }

    private void broadcastInternal(GameSession session, boolean allowDelta) {
        Objects.requireNonNull(session, "session must not be null");
        Object roomLock = roomLocks.computeIfAbsent(session.roomId(), ignored -> new Object());
        synchronized (roomLock) {
            if (session.isClosed()) {
                roomLocks.remove(session.roomId(), roomLock);
                return;
            }
            for (SeatPrincipal principal : session.allViewerPrincipals()) {
                if (principal.isSpectator() && !session.isViewerConnected(principal)) {
                    continue;
                }
                RoomViewResponse next = session.viewForSeat(principal.seatIndex(), idleTtlMs, finishedTtlMs, clock.millis());
                RoomViewResponse prev = lastSnapshotsByPrincipal.get(principal.getName());
                if (prev != null
                        && prev.roomId().equals(next.roomId())
                        && prev.stateSeq() > next.stateSeq()) {
                    continue;
                }
                lastSnapshotsByPrincipal.put(principal.getName(), next);
                Object payload = (allowDelta && canSendDelta(prev, next)) ? buildDelta(prev, next) : next;
                messagingTemplate.convertAndSendToUser(principal.getName(), USER_STATE_QUEUE, payload);
            }
        }
    }

    public void broadcastEmote(GameSession session, EmoteEvent emote) {
        Objects.requireNonNull(session, "session must not be null");
        Objects.requireNonNull(emote, "emote must not be null");
        for (SeatPrincipal principal : session.allViewerPrincipals()) {
            messagingTemplate.convertAndSendToUser(principal.getName(), USER_EMOTE_QUEUE, emote);
        }
    }

    public void sendStateToSeat(GameSession session, SeatPrincipal principal) {
        Objects.requireNonNull(session, "session must not be null");
        Objects.requireNonNull(principal, "principal must not be null");
        Object roomLock = roomLocks.computeIfAbsent(session.roomId(), ignored -> new Object());
        synchronized (roomLock) {
            if (session.isClosed()) {
                roomLocks.remove(session.roomId(), roomLock);
                return;
            }
            RoomViewResponse view = session.viewForSeat(principal.seatIndex(), idleTtlMs, finishedTtlMs, clock.millis());
            RoomViewResponse prev = lastSnapshotsByPrincipal.get(principal.getName());
            if (prev != null
                    && prev.roomId().equals(view.roomId())
                    && prev.stateSeq() > view.stateSeq()) {
                return;
            }
            lastSnapshotsByPrincipal.put(principal.getName(), view);
            messagingTemplate.convertAndSendToUser(principal.getName(), USER_STATE_QUEUE, view);
        }
    }

    public void clearPrincipalBaseline(String roomId, String principalName) {
        if (principalName == null || principalName.isBlank()) {
            return;
        }
        Object roomLock = (roomId != null && !roomId.isBlank()) ? roomLocks.get(roomId) : null;
        if (roomLock != null) {
            synchronized (roomLock) {
                lastSnapshotsByPrincipal.remove(principalName);
            }
        } else {
            lastSnapshotsByPrincipal.remove(principalName);
        }
    }

    public void clearRoomBaselines(String roomId) {
        if (roomId == null || roomId.isBlank()) {
            return;
        }
        Object roomLock = roomLocks.get(roomId);
        if (roomLock != null) {
            synchronized (roomLock) {
                lastSnapshotsByPrincipal.entrySet().removeIf(entry -> roomId.equals(entry.getValue().roomId()));
            }
        } else {
            lastSnapshotsByPrincipal.entrySet().removeIf(entry -> roomId.equals(entry.getValue().roomId()));
        }
    }

    public void evictRoom(String roomId) {
        if (roomId == null || roomId.isBlank()) {
            return;
        }
        Object roomLock = roomLocks.remove(roomId);
        if (roomLock != null) {
            synchronized (roomLock) {
                lastSnapshotsByPrincipal.entrySet().removeIf(entry -> roomId.equals(entry.getValue().roomId()));
            }
        } else {
            lastSnapshotsByPrincipal.entrySet().removeIf(entry -> roomId.equals(entry.getValue().roomId()));
        }
    }

    int trackedRoomLockCount() {
        return roomLocks.size();
    }

    public void broadcastServerRestarting(Collection<GameSession> sessions) {
        if (sessions == null || sessions.isEmpty()) {
            return;
        }
        ApiErrorResponse payload = ApiErrorResponse.of(
                503,
                "SERVER_RESTARTING",
                "Server instance is restarting or scaling down; active in-memory match ended."
        );
        for (GameSession session : sessions) {
            for (SeatPrincipal principal : session.allViewerPrincipals()) {
                messagingTemplate.convertAndSendToUser(principal.seatToken(), USER_ERROR_QUEUE, payload);
            }
        }
    }

    public void broadcastRoomClosed(GameSession session, String code, String message) {
        if (session == null) {
            return;
        }
        ApiErrorResponse payload = ApiErrorResponse.of(410, code, message);
        for (SeatPrincipal principal : session.allViewerPrincipals()) {
            messagingTemplate.convertAndSendToUser(principal.seatToken(), USER_ERROR_QUEUE, payload);
        }
        evictRoom(session.roomId());
    }

    public void retainActiveRooms(Predicate<String> isActiveRoom) {
        if (isActiveRoom == null) {
            lastSnapshotsByPrincipal.clear();
            roomLocks.clear();
            return;
        }
        for (String roomId : roomLocks.keySet()) {
            if (!isActiveRoom.test(roomId)) {
                roomLocks.computeIfPresent(roomId, (id, lock) -> {
                    if (isActiveRoom.test(id)) {
                        return lock;
                    }
                    synchronized (lock) {
                        lastSnapshotsByPrincipal.entrySet().removeIf(entry -> id.equals(entry.getValue().roomId()));
                    }
                    return null;
                });
            }
        }
        lastSnapshotsByPrincipal.entrySet().removeIf(entry -> !isActiveRoom.test(entry.getValue().roomId()));
    }

    private static boolean canSendDelta(RoomViewResponse prev, RoomViewResponse next) {
        return prev != null
                && prev.roomId().equals(next.roomId())
                && prev.viewerSeat() == next.viewerSeat()
                && prev.phase() == TurnPhase.EXECUTING
                && next.phase() == TurnPhase.EXECUTING
                && prev.forfeitedByDisconnect() == next.forfeitedByDisconnect()
                && Objects.equals(prev.evictionReason(), next.evictionReason())
                && next.stateSeq() > prev.stateSeq()
                && prev.tiles().size() == next.tiles().size();
    }

    private static RoomDeltaMessage buildDelta(RoomViewResponse prev, RoomViewResponse next) {
        List<TileView> prevTiles = prev.tiles();
        List<TileView> nextTiles = next.tiles();
        List<TileView> changedTiles = new ArrayList<>();
        for (int i = 0; i < nextTiles.size(); i++) {
            TileView candidate = nextTiles.get(i);
            if (!Objects.equals(prevTiles.get(i), candidate)) {
                changedTiles.add(candidate);
            }
        }

        long prevMaxEventSeq = prev.recentEvents().isEmpty()
                ? 0L
                : prev.recentEvents().get(prev.recentEvents().size() - 1).seq();
        List<TurnEventView> appendedEvents = new ArrayList<>();
        for (TurnEventView ev : next.recentEvents()) {
            if (ev.seq() > prevMaxEventSeq) {
                appendedEvents.add(ev);
            }
        }

        return new RoomDeltaMessage(
                "DELTA",
                next.roomId(),
                next.stateSeq(),
                prev.stateSeq(),
                next.phase(),
                next.realTurn(),
                next.totalTurn(),
                next.activeSeatIndex(),
                next.winnerSeat(),
                next.paused(),
                next.speed(),
                next.phaseDeadlineEpochMs(),
                next.players(),
                changedTiles,
                appendedEvents,
                next.myVariables(),
                next.currentExecutingLine(),
                next.postMatchStats(),
                next.revealedPlans(),
                next.forfeitedByDisconnect(),
                next.canContinueVsBot(),
                next.evictionDeadlineEpochMs(),
                next.evictionReason(),
                next.spectatorCount(),
                next.allowSpectators(),
                next.serverNowEpochMs(),
                next.rematchReady(),
                next.winReason(),
                next.territoryControlStreak()
        );
    }
}
