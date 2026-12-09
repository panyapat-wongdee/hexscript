package com.hexscript.room;

import com.hexscript.api.dto.CreateRoomRequest;
import com.hexscript.api.dto.CreateRoomResponse;
import com.hexscript.api.dto.JoinRoomResponse;
import com.hexscript.api.dto.RoomViewResponse;
import com.hexscript.bot.BotDifficulty;
import com.hexscript.engine.GameConfig;
import com.hexscript.engine.HexGrid;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.messaging.simp.SimpMessagingTemplate;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

class TurnSchedulerTest {

    private static final class MutableClock extends Clock {
        private final AtomicLong millis;

        MutableClock(long initialMillis) {
            this.millis = new AtomicLong(initialMillis);
        }

        void setMillis(long newMillis) {
            millis.set(newMillis);
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return Instant.ofEpochMilli(millis.get());
        }

        @Override
        public long millis() {
            return millis.get();
        }
    }

    private MutableClock clock;
    private RoomManager roomManager;
    private SimpMessagingTemplate messagingTemplate;
    private RoomBroadcaster broadcaster;
    private TurnScheduler scheduler;

    @BeforeEach
    void setUp() {
        clock = new MutableClock(10_000L);
        roomManager = new RoomManager(clock);
        messagingTemplate = mock(SimpMessagingTemplate.class);
        broadcaster = new RoomBroadcaster(messagingTemplate);
        scheduler = new TurnScheduler(roomManager, broadcaster, clock, 7_200_000L);
    }

    @Test
    void tickChecksDeadlinesAndBroadcastsFallbackTransitionsPerHumanSeat() {
        GameConfig timedConfig = new GameConfig(6, 6, 5, 10, 10_000, 100, 100, 1_000_000, 5, false, 10_000);
        CreateRoomResponse created = roomManager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "Alice", null, timedConfig, false));
        JoinRoomResponse joined = roomManager.joinRoom(created.roomId(), "Bob");

        // Only Seat 0 submits; Seat 1 misses the 5s deadline (10_000 + 5_000 = 15_000)
        GameSession session = roomManager.findSession(created.roomId()).orElseThrow();
        session.submitPlan(0, "invest 15\ndone", 11_000L);

        scheduler.tick(14_999L);
        verify(messagingTemplate, never()).convertAndSendToUser(any(), any(), any());
        assertEquals(TurnPhase.INIT_PLANNING, session.phase());

        scheduler.tick(15_000L);
        assertEquals(TurnPhase.REVISION, session.phase());
        assertEquals(0, session.activeSeatIndex());

        ArgumentCaptor<RoomViewResponse> seat0View = ArgumentCaptor.forClass(RoomViewResponse.class);
        ArgumentCaptor<RoomViewResponse> seat1View = ArgumentCaptor.forClass(RoomViewResponse.class);
        verify(messagingTemplate).convertAndSendToUser(eq(created.seatToken()), eq("/queue/state"), seat0View.capture());
        verify(messagingTemplate).convertAndSendToUser(eq(joined.seatToken()), eq("/queue/state"), seat1View.capture());
        assertEquals(0, seat0View.getValue().viewerSeat());
        assertEquals("invest 15\ndone", seat0View.getValue().myPlan());
        assertEquals(1, seat1View.getValue().viewerSeat());
        assertEquals("done", seat1View.getValue().myPlan());
    }

    @Test
    void tickStepsExecutionRespectingSpeedIntervalsPauseAndInstantMode() {
        CreateRoomResponse created = roomManager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Alice", BotDifficulty.EASY, GameConfig.defaults(true), true));
        GameSession session = roomManager.findSession(created.roomId()).orElseThrow();
        session.submitPlan(0, """
                invest 10
                invest 10
                invest 10
                done
                """, 10_100L);
        session.executeTurn(0, 10_200L); // speed = X1 (400ms), lastTick = 10_200

        // Not due yet at +300ms
        scheduler.tick(10_500L);
        verify(messagingTemplate, never()).convertAndSendToUser(any(), any(), any());

        // Due at +400ms -> executes 1 action and broadcasts only to human Seat 0
        scheduler.tick(10_600L);
        ArgumentCaptor<RoomViewResponse> viewCaptor = ArgumentCaptor.forClass(RoomViewResponse.class);
        verify(messagingTemplate, times(1))
                .convertAndSendToUser(eq(created.seatToken()), eq("/queue/state"), viewCaptor.capture());
        assertEquals(TurnPhase.EXECUTING, viewCaptor.getValue().phase());
        assertEquals(1_989, viewCaptor.getValue().players().get(0).budget());

        reset(messagingTemplate);

        // Paused blocks execution even when interval elapsed
        session.setPlayback(0, true, PlaybackSpeed.X4, 10_900L);
        scheduler.tick(12_000L);
        verify(messagingTemplate, never()).convertAndSendToUser(any(), any(), any());

        // Instant unpaused finishes remaining turn actions in one tick and broadcasts once (DELTA while still EXECUTING)
        session.setPlayback(0, false, PlaybackSpeed.INSTANT, 12_100L);
        scheduler.tick(12_100L);
        ArgumentCaptor<com.hexscript.api.dto.RoomDeltaMessage> deltaCaptor =
                ArgumentCaptor.forClass(com.hexscript.api.dto.RoomDeltaMessage.class);
        verify(messagingTemplate, times(1))
                .convertAndSendToUser(eq(created.seatToken()), eq("/queue/state"), deltaCaptor.capture());
        assertEquals("DELTA", deltaCaptor.getValue().kind());
        assertEquals(viewCaptor.getValue().stateSeq(), deltaCaptor.getValue().baseSeq());
        assertEquals(1, deltaCaptor.getValue().activeSeatIndex());
        assertEquals(TurnPhase.EXECUTING, deltaCaptor.getValue().phase());
    }

    @Test
    void tickEvictsIdleRoomsPastTtlWhilePreservingActiveRooms() {
        CreateRoomResponse stale = roomManager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Stale", BotDifficulty.NORMAL, GameConfig.defaults(true), true));
        clock.setMillis(5_000_000L);
        CreateRoomResponse fresh = roomManager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Fresh", BotDifficulty.NORMAL, GameConfig.defaults(true), true));
        roomManager.onPrincipalConnected(new SeatPrincipal(fresh.roomId(), 0, fresh.seatToken()), 5_000_500L);

        // 10_000 + 7_200_000 = 7_210_000 -> stale is evicted at 7_210_001, fresh (5_000_000) stays active
        clock.setMillis(7_210_001L);
        scheduler.tick(7_210_001L);

        assertTrue(roomManager.findSession(stale.roomId()).isEmpty());
        assertTrue(roomManager.resolveSeat(stale.seatToken()).isEmpty());
        assertTrue(roomManager.findSession(fresh.roomId()).isPresent());
        assertFalse(roomManager.resolveSeat(fresh.seatToken()).isEmpty());
    }

    @Test
    void tickDefaultsTo10mIdleAnd1mGameOverWithFiveSecondEvictionCadence() {
        TurnScheduler defaultScheduler = new TurnScheduler(roomManager, broadcaster, clock);
        assertEquals(600_000L, TurnScheduler.DEFAULT_IDLE_TTL_MS);
        assertEquals(60_000L, TurnScheduler.DEFAULT_FINISHED_TTL_MS);
        assertEquals(5_000L, TurnScheduler.DEFAULT_EVICTION_INTERVAL_MS);

        CreateRoomResponse idleRoom = roomManager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "IdleHost", BotDifficulty.NORMAL, GameConfig.defaults(true), true));

        GameSession finishedSession = GameSession.withSpawns(
                "FIN101",
                GameMode.TWO_PLAYER_ONLINE,
                new GameConfig(6, 6, 30, 60, 10_000, 100, 100, 1_000_000, 5, true, 10_000),
                null,
                "Alice",
                "tok-fin-0",
                10_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(1, 2))
        );
        finishedSession.joinSecondPlayer("Bob", "tok-fin-1", 10_100L);
        finishedSession.submitPlan(0, "shoot up 120\ndone", 10_200L);
        finishedSession.submitPlan(1, "done", 10_300L);
        finishedSession.executeTurn(0, 10_400L);
        finishedSession.stepExecution(10_500L);
        assertEquals(TurnPhase.GAME_OVER, finishedSession.phase());
        assertEquals(10_500L, finishedSession.finishedEpochMs());
        roomManager.registerSessionForTest(finishedSession);

        // First tick runs eviction at 10_500 -> neither evicted yet
        defaultScheduler.tick(10_500L);
        assertEquals(2, roomManager.activeSessions().size());

        // Eviction runs at 66_000L (< 60s finished) -> kept; tick at 70_500L is within 5s cadence so skipped; tick at 71_000L (>= 5s later) evicts GAME_OVER room
        defaultScheduler.tick(66_000L);
        assertTrue(roomManager.findSession("FIN101").isPresent());
        defaultScheduler.tick(70_500L);
        assertTrue(roomManager.findSession("FIN101").isPresent());
        defaultScheduler.tick(71_000L);
        assertTrue(roomManager.findSession("FIN101").isEmpty());
        assertTrue(roomManager.findSession(idleRoom.roomId()).isPresent());

        // Advance past 10m idle (610_000L) -> idleRoom evicted
        defaultScheduler.tick(610_000L);
        assertTrue(roomManager.findSession(idleRoom.roomId()).isEmpty());
    }

    @Test
    void tickPrunesBroadcasterBaselinesEvenWhenRoomWasEvictedDuringCreateRoom() {
        RoomBroadcaster spyBroadcaster = org.mockito.Mockito.spy(new RoomBroadcaster(messagingTemplate));
        TurnScheduler schedulerWithSpy = new TurnScheduler(roomManager, spyBroadcaster, clock, 600_000L, 60_000L, 5_000L);

        CreateRoomResponse oldRoom = roomManager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "OldHost", BotDifficulty.NORMAL, GameConfig.defaults(true), true));
        GameSession oldSession = roomManager.findSession(oldRoom.roomId()).orElseThrow();
        spyBroadcaster.broadcastRoomState(oldSession);

        schedulerWithSpy.tick(10_000L);

        // Advance past idle TTL and evict via createRoom directly between scheduler ticks
        clock.setMillis(620_000L);
        roomManager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "NewHost", BotDifficulty.NORMAL, GameConfig.defaults(true), true));
        assertTrue(roomManager.findSession(oldRoom.roomId()).isEmpty());

        org.mockito.Mockito.reset(spyBroadcaster);
        schedulerWithSpy.tick(620_000L);
        org.mockito.Mockito.verify(spyBroadcaster).retainActiveRooms(org.mockito.ArgumentMatchers.argThat(
                isActive -> !isActive.test(oldRoom.roomId())));
    }

    @Test
    void schedulerStartsOnlyWhenRoomCreatedAndStopsWhenEmpty() {
        org.springframework.scheduling.TaskScheduler taskScheduler = mock(org.springframework.scheduling.TaskScheduler.class);
        @SuppressWarnings("unchecked")
        java.util.concurrent.ScheduledFuture<Object> future = mock(java.util.concurrent.ScheduledFuture.class);
        org.mockito.Mockito.when(taskScheduler.scheduleWithFixedDelay(any(Runnable.class), any(java.time.Duration.class)))
                .thenAnswer(inv -> future);

        TurnScheduler onDemand = new TurnScheduler(roomManager, broadcaster, clock, 600_000L, 60_000L, 5_000L, 1_000L, 100L, taskScheduler);
        onDemand.registerLifecycleHooks();
        assertFalse(onDemand.isRunning());

        CreateRoomResponse room = roomManager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Alice", BotDifficulty.NORMAL, GameConfig.defaults(true), true));
        assertTrue(onDemand.isRunning());
        verify(taskScheduler, times(1)).scheduleWithFixedDelay(any(Runnable.class), eq(java.time.Duration.ofMillis(100L)));

        roomManager.closeRoom(room.roomId(), room.seatToken());
        onDemand.tick(clock.millis() + 5_000L);
        assertFalse(onDemand.isRunning());
        verify(future, times(1)).cancel(false);
    }

    @Test
    void tickProcessesPresenceForfeitsAndSpectatorExpiry() {
        TurnScheduler presenceScheduler = new TurnScheduler(roomManager, broadcaster, clock, 600_000L, 60_000L, 5_000L, 1_000L, 100L, null);

        CreateRoomResponse created = roomManager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "Alice", null, GameConfig.defaults(true), true, true));
        var joined = roomManager.joinRoom(created.roomId(), "Bob");
        var spec = roomManager.spectateRoom(created.roomId(), "Watcher");
        GameSession session = roomManager.findSession(created.roomId()).orElseThrow();
        session.submitPlan(0, "done", clock.millis());
        session.submitPlan(1, "done", clock.millis());

        roomManager.onPrincipalDisconnected(new SeatPrincipal(created.roomId(), SeatPrincipal.SPECTATOR_SEAT, spec.spectatorToken()), clock.millis());
        roomManager.onPrincipalDisconnected(new SeatPrincipal(created.roomId(), 1, joined.seatToken()), clock.millis());

        // At +10s: spectator purged
        presenceScheduler.tick(clock.millis() + 10_000L);
        assertEquals(0, session.summaryView().spectatorCount());
        assertEquals(TurnPhase.REVISION, session.phase());

        // At +60s: Seat 1 forfeited
        presenceScheduler.tick(clock.millis() + 60_000L);
        assertEquals(TurnPhase.GAME_OVER, session.phase());
        assertEquals(0, session.winnerSeat().orElseThrow());
    }

    @Test
    void stackOverflowErrorInOneSessionDoesNotStopSchedulerOrOtherRooms() {
        RoomBroadcaster throwingBroadcaster = mock(RoomBroadcaster.class);
        TurnScheduler resilientScheduler = new TurnScheduler(roomManager, throwingBroadcaster, clock, 600_000L, 60_000L, 5_000L);

        CreateRoomResponse broken = roomManager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Broken", BotDifficulty.EASY, GameConfig.defaults(true), true));
        CreateRoomResponse healthy = roomManager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Healthy", BotDifficulty.EASY, GameConfig.defaults(true), true));
        GameSession brokenSession = roomManager.findSession(broken.roomId()).orElseThrow();
        GameSession healthySession = roomManager.findSession(healthy.roomId()).orElseThrow();
        brokenSession.submitPlan(0, "invest 1\ndone", clock.millis());
        healthySession.submitPlan(0, "invest 1\ndone", clock.millis());
        brokenSession.executeTurn(0, clock.millis());
        healthySession.executeTurn(0, clock.millis());

        org.mockito.Mockito.doThrow(new StackOverflowError("simulated stack overflow"))
                .when(throwingBroadcaster).broadcastRoomTick(eq(brokenSession));

        long tickAt = clock.millis() + 1_000L;
        org.junit.jupiter.api.Assertions.assertDoesNotThrow(() -> resilientScheduler.tick(tickAt));
        verify(throwingBroadcaster, times(1)).broadcastRoomTick(eq(healthySession));
    }

    @Test
    void ensureRunningIsNoOpAfterStopForShutdown() {
        scheduler.stopForShutdown();
        assertTrue(scheduler.isShuttingDown());
        scheduler.ensureRunning();
        assertFalse(scheduler.isRunning());
    }
}
