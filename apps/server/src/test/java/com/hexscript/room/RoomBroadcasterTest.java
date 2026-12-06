package com.hexscript.room;

import com.hexscript.api.dto.RoomDeltaMessage;
import com.hexscript.api.dto.RoomViewResponse;
import com.hexscript.api.dto.TileView;
import com.hexscript.engine.GameConfig;
import com.hexscript.engine.HexGrid;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.messaging.simp.SimpMessagingTemplate;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.verify;

class RoomBroadcasterTest {

    private static GameConfig config6x6() {
        return new GameConfig(6, 6, 30, 60, 10_000, 100, 100, 1_000_000, 5, true, 10_000);
    }

    @Test
    void broadcastsSnapshotFirstThenDeltaDuringExecutingWithOnlyChangedTilesAndAppendedEvents() {
        SimpMessagingTemplate messagingTemplate = mock(SimpMessagingTemplate.class);
        RoomBroadcaster broadcaster = new RoomBroadcaster(messagingTemplate);

        GameSession session = GameSession.withSpawns(
                "DLT101",
                GameMode.TWO_PLAYER_ONLINE,
                config6x6(),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(5, 5))
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_100L);
        session.submitPlan(0, "move down\ninvest 50\ndone", 1_200L);
        session.submitPlan(1, "done", 1_300L);
        session.executeTurn(0, 1_400L);

        // First broadcast (no prior baseline) -> full SNAPSHOT
        broadcaster.broadcastRoomState(session);
        ArgumentCaptor<Object> firstCaptor = ArgumentCaptor.forClass(Object.class);
        verify(messagingTemplate).convertAndSendToUser(eq("tok-0"), eq("/queue/state"), firstCaptor.capture());
        RoomViewResponse snap0 = assertInstanceOf(RoomViewResponse.class, firstCaptor.getValue());
        assertEquals("SNAPSHOT", snap0.kind());
        long seqAfterStart = snap0.stateSeq();
        long prevMaxEventSeq = snap0.recentEvents().isEmpty()
                ? 0L
                : snap0.recentEvents().get(snap0.recentEvents().size() - 1).seq();

        reset(messagingTemplate);

        // Step 1: move down changes fog-of-war visibility around (3,2) without modifying all 36 tiles
        assertTrue(session.stepExecution(2_000L));
        broadcaster.broadcastRoomTick(session);

        ArgumentCaptor<Object> deltaCaptor = ArgumentCaptor.forClass(Object.class);
        verify(messagingTemplate).convertAndSendToUser(eq("tok-0"), eq("/queue/state"), deltaCaptor.capture());
        RoomDeltaMessage delta1 = assertInstanceOf(RoomDeltaMessage.class, deltaCaptor.getValue());
        assertEquals("DELTA", delta1.kind());
        assertEquals(seqAfterStart, delta1.baseSeq());
        assertTrue(delta1.stateSeq() > seqAfterStart);
        assertFalseAllTilesReplaced(delta1.changedTiles(), 36);
        assertEquals(1, delta1.appendedEvents().size());
        assertEquals("MOVE", delta1.appendedEvents().get(0).type());
        assertTrue(delta1.appendedEvents().get(0).seq() > prevMaxEventSeq);

        reset(messagingTemplate);

        // Explicit /sync sends full SNAPSHOT even during EXECUTING
        SeatPrincipal principal0 = new SeatPrincipal("DLT101", 0, "tok-0");
        broadcaster.sendStateToSeat(session, principal0);
        ArgumentCaptor<Object> syncCaptor = ArgumentCaptor.forClass(Object.class);
        verify(messagingTemplate).convertAndSendToUser(eq("tok-0"), eq("/queue/state"), syncCaptor.capture());
        RoomViewResponse syncSnap = assertInstanceOf(RoomViewResponse.class, syncCaptor.getValue());
        assertEquals("SNAPSHOT", syncSnap.kind());
        assertEquals(delta1.stateSeq(), syncSnap.stateSeq());

        reset(messagingTemplate);

        // Step 2: invest 50 -> DELTA changes only the invested tile (3,2)
        assertTrue(session.stepExecution(2_600L));
        broadcaster.broadcastRoomTick(session);
        ArgumentCaptor<Object> delta2Captor = ArgumentCaptor.forClass(Object.class);
        verify(messagingTemplate).convertAndSendToUser(eq("tok-0"), eq("/queue/state"), delta2Captor.capture());
        RoomDeltaMessage delta2 = assertInstanceOf(RoomDeltaMessage.class, delta2Captor.getValue());
        assertEquals(syncSnap.stateSeq(), delta2.baseSeq());
        assertTrue(delta2.changedTiles().stream().anyMatch(t -> t.row() == 3 && t.col() == 2 && "OWNED".equals(t.visibility())));
        assertFalseAllTilesReplaced(delta2.changedTiles(), 36);

        reset(messagingTemplate);

        // Step 3: done -> transitions to REVISION -> broadcaster sends full SNAPSHOT at phase boundary
        assertTrue(session.stepExecution(3_200L));
        assertEquals(TurnPhase.REVISION, session.phase());
        broadcaster.broadcastRoomTick(session);
        ArgumentCaptor<Object> boundaryCaptor = ArgumentCaptor.forClass(Object.class);
        verify(messagingTemplate).convertAndSendToUser(eq("tok-0"), eq("/queue/state"), boundaryCaptor.capture());
        RoomViewResponse revSnap = assertInstanceOf(RoomViewResponse.class, boundaryCaptor.getValue());
        assertEquals("SNAPSHOT", revSnap.kind());

        // Clear baselines forces next broadcast to be SNAPSHOT even if already cached
        reset(messagingTemplate);
        broadcaster.clearRoomBaselines("DLT101");
        broadcaster.broadcastRoomState(session);
        ArgumentCaptor<Object> resetCaptor = ArgumentCaptor.forClass(Object.class);
        verify(messagingTemplate).convertAndSendToUser(eq("tok-0"), eq("/queue/state"), resetCaptor.capture());
        assertInstanceOf(RoomViewResponse.class, resetCaptor.getValue());
    }

    @Test
    void deltaCarriesLiveSpectatorCountAndAllowSpectatorsFields() {
        SimpMessagingTemplate messagingTemplate = mock(SimpMessagingTemplate.class);
        RoomBroadcaster broadcaster = new RoomBroadcaster(messagingTemplate);

        GameSession session = GameSession.withSpawns(
                "SPC777",
                GameMode.ONE_PLAYER_BOT,
                config6x6(),
                com.hexscript.bot.BotDifficulty.EASY,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(5, 5)),
                true
        );
        session.addSpectator("spec-1", "Watcher");
        session.submitPlan(0, "invest 10\ndone", 1_100L);
        session.executeTurn(0, 1_200L);

        broadcaster.broadcastRoomState(session);
        reset(messagingTemplate);

        assertTrue(session.stepExecution(1_800L));
        broadcaster.broadcastRoomTick(session);

        ArgumentCaptor<Object> captor = ArgumentCaptor.forClass(Object.class);
        verify(messagingTemplate).convertAndSendToUser(eq("tok-0"), eq("/queue/state"), captor.capture());
        RoomDeltaMessage delta = assertInstanceOf(RoomDeltaMessage.class, captor.getValue());
        assertEquals(1, delta.spectatorCount());
        assertTrue(delta.allowSpectators());
    }

    @Test
    void broadcastRoomClosedSendsErrorToAllViewersAndClearsBaselines() {
        SimpMessagingTemplate messagingTemplate = mock(SimpMessagingTemplate.class);
        RoomBroadcaster broadcaster = new RoomBroadcaster(messagingTemplate);

        GameSession session = GameSession.withSpawns(
                "CLS101",
                GameMode.TWO_PLAYER_ONLINE,
                config6x6(),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(5, 5)),
                true
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_100L);
        session.addSpectator("spec-1", "Watcher");

        broadcaster.broadcastRoomClosed(session, "ROOM_CLOSED", "Room closed by host.");

        verify(messagingTemplate).convertAndSendToUser(
                eq("tok-0"), eq("/queue/errors"), org.mockito.ArgumentMatchers.any(com.hexscript.api.dto.ApiErrorResponse.class));
        verify(messagingTemplate).convertAndSendToUser(
                eq("tok-1"), eq("/queue/errors"), org.mockito.ArgumentMatchers.any(com.hexscript.api.dto.ApiErrorResponse.class));
        verify(messagingTemplate).convertAndSendToUser(
                eq("spec-1"), eq("/queue/errors"), org.mockito.ArgumentMatchers.any(com.hexscript.api.dto.ApiErrorResponse.class));
        assertEquals(0, broadcaster.trackedRoomLockCount());

        broadcaster.clearRoomBaselines("UNKNOWN_CLOSED_ROOM");
        assertEquals(0, broadcaster.trackedRoomLockCount());
    }

    @Test
    void clearRoomBaselinesPreservesActiveRoomLockWhileEvictRoomRemovesIt() {
        SimpMessagingTemplate messagingTemplate = mock(SimpMessagingTemplate.class);
        RoomBroadcaster broadcaster = new RoomBroadcaster(messagingTemplate);

        GameSession session = GameSession.withSpawns(
                "ACT101",
                GameMode.ONE_PLAYER_BOT,
                config6x6(),
                com.hexscript.bot.BotDifficulty.EASY,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(5, 5))
        );
        broadcaster.broadcastRoomState(session);
        assertEquals(1, broadcaster.trackedRoomLockCount());

        broadcaster.clearRoomBaselines("ACT101");
        assertEquals(1, broadcaster.trackedRoomLockCount());

        broadcaster.evictRoom("ACT101");
        assertEquals(0, broadcaster.trackedRoomLockCount());
    }

    @Test
    void retainActiveRoomsWithLivePredicateDoesNotPruneNewlyCreatedRoom() {
        SimpMessagingTemplate messagingTemplate = mock(SimpMessagingTemplate.class);
        RoomBroadcaster broadcaster = new RoomBroadcaster(messagingTemplate);

        GameSession active = GameSession.withSpawns(
                "LIVE1",
                GameMode.ONE_PLAYER_BOT,
                config6x6(),
                com.hexscript.bot.BotDifficulty.EASY,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(5, 5))
        );
        GameSession stale = GameSession.withSpawns(
                "OLD1",
                GameMode.ONE_PLAYER_BOT,
                config6x6(),
                com.hexscript.bot.BotDifficulty.EASY,
                "Bob",
                "tok-1",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(5, 5))
        );
        broadcaster.broadcastRoomState(active);
        broadcaster.broadcastRoomState(stale);
        assertEquals(2, broadcaster.trackedRoomLockCount());

        broadcaster.retainActiveRooms(roomId -> "LIVE1".equals(roomId));
        assertEquals(1, broadcaster.trackedRoomLockCount());
    }

    @Test
    void unconnectedSpectatorDoesNotGetPreSeededForDeltaBeforeSnapshot() {
        SimpMessagingTemplate messagingTemplate = mock(SimpMessagingTemplate.class);
        RoomBroadcaster broadcaster = new RoomBroadcaster(messagingTemplate);

        GameSession session = GameSession.withSpawns(
                "SPC888",
                GameMode.ONE_PLAYER_BOT,
                config6x6(),
                com.hexscript.bot.BotDifficulty.EASY,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(5, 5)),
                true
        );
        session.submitPlan(0, "invest 10\ndone", 1_100L);
        session.executeTurn(0, 1_200L);
        // Spectator added via REST while EXECUTING, before WS connect/subscribe
        session.addSpectator("spec-unconn", "Watcher");
        broadcaster.broadcastRoomState(session);
        reset(messagingTemplate);

        // Spectator now connects and a scheduler tick runs before /sync
        session.markSeatConnected(SeatPrincipal.SPECTATOR_SEAT, "spec-unconn", 1_500L);
        assertTrue(session.stepExecution(1_800L));
        broadcaster.broadcastRoomTick(session);

        ArgumentCaptor<Object> specCaptor = ArgumentCaptor.forClass(Object.class);
        verify(messagingTemplate).convertAndSendToUser(eq("spec-unconn"), eq("/queue/state"), specCaptor.capture());
        RoomViewResponse firstDelivered = assertInstanceOf(RoomViewResponse.class, specCaptor.getValue());
        assertEquals("SNAPSHOT", firstDelivered.kind());
    }

    @Test
    void disconnectedSpectatorDuringGracePeriodDoesNotGetPreSeededForDelta() {
        SimpMessagingTemplate messagingTemplate = mock(SimpMessagingTemplate.class);
        RoomBroadcaster broadcaster = new RoomBroadcaster(messagingTemplate);

        GameSession session = GameSession.withSpawns(
                "SPC889",
                GameMode.ONE_PLAYER_BOT,
                config6x6(),
                com.hexscript.bot.BotDifficulty.EASY,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(5, 5)),
                true
        );
        session.submitPlan(0, "invest 10\ndone", 1_100L);
        session.executeTurn(0, 1_200L);
        session.addSpectator("spec-grace", "Watcher");
        session.markSeatConnected(SeatPrincipal.SPECTATOR_SEAT, "spec-grace", 1_300L);
        broadcaster.broadcastRoomState(session);

        // Spectator disconnects during grace period (connected=false, wsConnected still true)
        session.markSeatDisconnected(SeatPrincipal.SPECTATOR_SEAT, "spec-grace", 1_400L, 60_000L, 10_000L, 60_000L);
        broadcaster.clearPrincipalBaseline("SPC889", "spec-grace");
        reset(messagingTemplate);

        // Tick runs while spectator is in grace period -> must NOT project or pre-seed baseline
        assertTrue(session.stepExecution(1_500L));
        broadcaster.broadcastRoomTick(session);
        verify(messagingTemplate, org.mockito.Mockito.never())
                .convertAndSendToUser(eq("spec-grace"), eq("/queue/state"), org.mockito.ArgumentMatchers.any());

        // Spectator reconnects before grace expires -> receives full SNAPSHOT, not DELTA
        session.markSeatConnected(SeatPrincipal.SPECTATOR_SEAT, "spec-grace", 1_600L);
        assertTrue(session.stepExecution(1_700L));
        broadcaster.broadcastRoomTick(session);

        ArgumentCaptor<Object> specCaptor = ArgumentCaptor.forClass(Object.class);
        verify(messagingTemplate).convertAndSendToUser(eq("spec-grace"), eq("/queue/state"), specCaptor.capture());
        RoomViewResponse firstDelivered = assertInstanceOf(RoomViewResponse.class, specCaptor.getValue());
        assertEquals("SNAPSHOT", firstDelivered.kind());
    }

    @Test
    void broadcastOnClosedSessionDoesNotRecreateRoomLockOrBaseline() {
        SimpMessagingTemplate messagingTemplate = mock(SimpMessagingTemplate.class);
        RoomBroadcaster broadcaster = new RoomBroadcaster(messagingTemplate);

        GameSession session = GameSession.withSpawns(
                "CLS901",
                GameMode.ONE_PLAYER_BOT,
                config6x6(),
                com.hexscript.bot.BotDifficulty.EASY,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(5, 5))
        );
        broadcaster.broadcastRoomState(session);
        assertEquals(1, broadcaster.trackedRoomLockCount());

        session.markClosed();
        broadcaster.evictRoom("CLS901");
        assertEquals(0, broadcaster.trackedRoomLockCount());

        reset(messagingTemplate);
        broadcaster.broadcastRoomState(session);
        broadcaster.sendStateToSeat(session, new SeatPrincipal("CLS901", 0, "tok-0"));
        assertEquals(0, broadcaster.trackedRoomLockCount());
        verify(messagingTemplate, org.mockito.Mockito.never())
                .convertAndSendToUser(eq("tok-0"), eq("/queue/state"), org.mockito.ArgumentMatchers.any());
    }

    @Test
    void clearPrincipalBaselineSynchronizesWithConcurrentBroadcastRoomTick() throws Exception {
        SimpMessagingTemplate messagingTemplate = mock(SimpMessagingTemplate.class);
        RoomBroadcaster broadcaster = new RoomBroadcaster(messagingTemplate);

        GameSession session = GameSession.withSpawns(
                "SYNC99",
                GameMode.ONE_PLAYER_BOT,
                config6x6(),
                com.hexscript.bot.BotDifficulty.EASY,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(5, 5))
        );
        session.submitPlan(0, "invest 10\ndone", 1_100L);
        session.executeTurn(0, 1_200L);
        broadcaster.broadcastRoomState(session);
        broadcaster.clearPrincipalBaseline("SYNC99", "tok-0");
        reset(messagingTemplate);

        broadcaster.broadcastRoomTick(session);
        ArgumentCaptor<Object> captor = ArgumentCaptor.forClass(Object.class);
        verify(messagingTemplate).convertAndSendToUser(eq("tok-0"), eq("/queue/state"), captor.capture());
        RoomViewResponse snap = assertInstanceOf(RoomViewResponse.class, captor.getValue());
        assertEquals("SNAPSHOT", snap.kind());
    }

    private static void assertFalseAllTilesReplaced(List<TileView> changedTiles, int totalTiles) {
        assertTrue(!changedTiles.isEmpty() && changedTiles.size() < totalTiles,
                "Expected partial changedTiles (< " + totalTiles + "), got " + changedTiles.size());
    }
}
