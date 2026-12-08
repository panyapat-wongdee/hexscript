package com.hexscript.room;

import com.hexscript.api.dto.ApiErrorResponse;
import com.hexscript.api.dto.CreateRoomRequest;
import com.hexscript.api.dto.CreateRoomResponse;
import com.hexscript.bot.BotDifficulty;
import com.hexscript.engine.GameConfig;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.scheduling.TaskScheduler;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.concurrent.ScheduledFuture;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ServerShutdownNotifierTest {

    @Test
    void contextClosedEventBroadcastsBeforeLifecycleStopAndIsIdempotent() {
        Clock clock = Clock.fixed(Instant.ofEpochMilli(10_000L), ZoneOffset.UTC);
        RoomManager roomManager = new RoomManager(clock);
        SimpMessagingTemplate messagingTemplate = mock(SimpMessagingTemplate.class);
        RoomBroadcaster broadcaster = new RoomBroadcaster(messagingTemplate);

        TaskScheduler taskScheduler = mock(TaskScheduler.class);
        @SuppressWarnings("unchecked")
        ScheduledFuture<Object> future = mock(ScheduledFuture.class);
        when(taskScheduler.scheduleWithFixedDelay(any(Runnable.class), any(java.time.Duration.class)))
                .thenAnswer(inv -> future);

        TurnScheduler turnScheduler = new TurnScheduler(roomManager, broadcaster, clock, 600_000L, 60_000L, 5_000L, 1_000L, 100L, taskScheduler);
        turnScheduler.registerLifecycleHooks();

        CreateRoomResponse room = roomManager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Alice", BotDifficulty.NORMAL, GameConfig.defaults(true), true, true));
        assertTrue(turnScheduler.isRunning());

        ServerShutdownNotifier notifier = new ServerShutdownNotifier(roomManager, broadcaster, turnScheduler);
        notifier.start();
        assertTrue(notifier.isRunning());

        notifier.onContextClosed();

        assertTrue(notifier.isShuttingDown());
        assertFalse(notifier.isRunning());
        assertFalse(turnScheduler.isRunning());

        // Subsequent SmartLifecycle.stop() must be idempotent and not duplicate broadcasts.
        notifier.stop();

        verify(messagingTemplate, times(1))
                .convertAndSendToUser(eq(room.seatToken()), eq(RoomBroadcaster.USER_ERROR_QUEUE), any(ApiErrorResponse.class));
    }

    @Test
    void stopBroadcastsServerRestartingToAllHumanAndSpectatorViewersAndStopsScheduler() {
        Clock clock = Clock.fixed(Instant.ofEpochMilli(10_000L), ZoneOffset.UTC);
        RoomManager roomManager = new RoomManager(clock);
        SimpMessagingTemplate messagingTemplate = mock(SimpMessagingTemplate.class);
        RoomBroadcaster broadcaster = new RoomBroadcaster(messagingTemplate);

        TaskScheduler taskScheduler = mock(TaskScheduler.class);
        @SuppressWarnings("unchecked")
        ScheduledFuture<Object> future = mock(ScheduledFuture.class);
        when(taskScheduler.scheduleWithFixedDelay(any(Runnable.class), any(java.time.Duration.class)))
                .thenAnswer(inv -> future);

        TurnScheduler turnScheduler = new TurnScheduler(roomManager, broadcaster, clock, 600_000L, 60_000L, 5_000L, 1_000L, 100L, taskScheduler);
        turnScheduler.registerLifecycleHooks();

        CreateRoomResponse room = roomManager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Alice", BotDifficulty.NORMAL, GameConfig.defaults(true), true, true));
        var spec = roomManager.spectateRoom(room.roomId(), "Watcher");
        assertTrue(turnScheduler.isRunning());

        ServerShutdownNotifier notifier = new ServerShutdownNotifier(roomManager, broadcaster, turnScheduler);
        notifier.start();
        assertTrue(notifier.isRunning());

        notifier.stop();

        assertFalse(notifier.isRunning());
        assertFalse(turnScheduler.isRunning());

        ArgumentCaptor<ApiErrorResponse> playerErr = ArgumentCaptor.forClass(ApiErrorResponse.class);
        verify(messagingTemplate).convertAndSendToUser(eq(room.seatToken()), eq(RoomBroadcaster.USER_ERROR_QUEUE), playerErr.capture());
        assertEquals(503, playerErr.getValue().status());
        assertEquals("SERVER_RESTARTING", playerErr.getValue().error());

        ArgumentCaptor<ApiErrorResponse> specErr = ArgumentCaptor.forClass(ApiErrorResponse.class);
        verify(messagingTemplate).convertAndSendToUser(eq(spec.spectatorToken()), eq(RoomBroadcaster.USER_ERROR_QUEUE), specErr.capture());
        assertEquals(503, specErr.getValue().status());
        assertEquals("SERVER_RESTARTING", specErr.getValue().error());
    }

    @Test
    void phasePrecedesWebServerGracefulShutdownAndBlocksJoinSpectateRematchDuringShutdown() {
        Clock clock = Clock.fixed(Instant.ofEpochMilli(10_000L), ZoneOffset.UTC);
        RoomManager roomManager = new RoomManager(clock);
        SimpMessagingTemplate messagingTemplate = mock(SimpMessagingTemplate.class);
        RoomBroadcaster broadcaster = new RoomBroadcaster(messagingTemplate);
        TurnScheduler turnScheduler = new TurnScheduler(roomManager, broadcaster, clock);

        CreateRoomResponse twoPlayerRoom = roomManager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "Alice", null, GameConfig.defaults(true), true, true));

        ServerShutdownNotifier notifier = new ServerShutdownNotifier(roomManager, broadcaster, turnScheduler, 15L);
        assertEquals(Integer.MAX_VALUE, notifier.getPhase());
        assertFalse(notifier.isPauseable());

        notifier.start();
        long startNanos = System.nanoTime();
        notifier.stop();
        long elapsedMs = (System.nanoTime() - startNanos) / 1_000_000L;
        assertTrue(elapsedMs >= 10L, "Expected bounded flush delay when active rooms exist, got " + elapsedMs + "ms");

        org.junit.jupiter.api.Assertions.assertThrows(ServerShuttingDownException.class,
                () -> roomManager.joinRoom(twoPlayerRoom.roomId(), "Bob"));
        org.junit.jupiter.api.Assertions.assertThrows(ServerShuttingDownException.class,
                () -> roomManager.spectateRoom(twoPlayerRoom.roomId(), "Watcher"));
        org.junit.jupiter.api.Assertions.assertThrows(ServerShuttingDownException.class,
                () -> roomManager.rematchRoom(twoPlayerRoom.roomId(), twoPlayerRoom.seatToken()));
    }
}
