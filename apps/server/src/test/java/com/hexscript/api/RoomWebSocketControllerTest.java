package com.hexscript.api;

import com.hexscript.api.dto.ApiErrorResponse;
import com.hexscript.api.dto.AutoPlayRequest;
import com.hexscript.api.dto.CreateRoomRequest;
import com.hexscript.api.dto.CreateRoomResponse;
import com.hexscript.api.dto.JoinRoomResponse;
import com.hexscript.api.dto.PlanSubmitRequest;
import com.hexscript.api.dto.PlaybackRequest;
import com.hexscript.api.dto.RoomViewResponse;
import com.hexscript.api.dto.SyntaxCheckResponse;
import com.hexscript.bot.BotDifficulty;
import com.hexscript.engine.GameConfig;
import com.hexscript.room.GameMode;
import com.hexscript.room.GameSession;
import com.hexscript.room.IllegalRoomStateException;
import com.hexscript.room.InvalidPlanException;
import com.hexscript.room.PlaybackSpeed;
import com.hexscript.room.RoomAccessDeniedException;
import com.hexscript.room.RoomBroadcaster;
import com.hexscript.room.RoomManager;
import com.hexscript.room.SeatPrincipal;
import com.hexscript.room.TurnPhase;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.messaging.simp.SimpMessagingTemplate;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

class RoomWebSocketControllerTest {

    private RoomManager roomManager;
    private SimpMessagingTemplate messagingTemplate;
    private RoomBroadcaster broadcaster;
    private RoomWebSocketController controller;
    private CreateRoomResponse roomA;
    private JoinRoomResponse roomASeat1;
    private SeatPrincipal seat0Principal;
    private SeatPrincipal seat1Principal;

    @BeforeEach
    void setUp() {
        Clock fixedClock = Clock.fixed(Instant.ofEpochMilli(50_000L), ZoneOffset.UTC);
        roomManager = new RoomManager(fixedClock);
        messagingTemplate = mock(SimpMessagingTemplate.class);
        broadcaster = new RoomBroadcaster(messagingTemplate);
        controller = new RoomWebSocketController(roomManager, broadcaster, fixedClock);

        roomA = roomManager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "Alice", null, GameConfig.defaults(true), true));
        roomASeat1 = roomManager.joinRoom(roomA.roomId(), "Bob");
        seat0Principal = new SeatPrincipal(roomA.roomId(), 0, roomA.seatToken());
        seat1Principal = new SeatPrincipal(roomA.roomId(), 1, roomASeat1.seatToken());
    }

    @Test
    void planExecuteAutoPlayPlaybackAndSyncBroadcastPerSeatSnapshots() {
        controller.submitPlan(roomA.roomId(), new PlanSubmitRequest("invest 10\ndone"), seat0Principal);
        controller.submitPlan(roomA.roomId(), new PlanSubmitRequest("done"), seat1Principal);

        GameSession session = roomManager.findSession(roomA.roomId()).orElseThrow();
        assertEquals(TurnPhase.REVISION, session.phase());

        reset(messagingTemplate);
        controller.executeTurn(roomA.roomId(), seat0Principal);
        assertEquals(TurnPhase.EXECUTING, session.phase());
        verify(messagingTemplate, times(1))
                .convertAndSendToUser(eq(roomA.seatToken()), eq("/queue/state"), any(RoomViewResponse.class));
        verify(messagingTemplate, times(1))
                .convertAndSendToUser(eq(roomASeat1.seatToken()), eq("/queue/state"), any(RoomViewResponse.class));

        reset(messagingTemplate);
        controller.setPlayback(roomA.roomId(), new PlaybackRequest(true, PlaybackSpeed.X4), seat0Principal);
        assertTrue(session.isPaused());
        assertEquals(PlaybackSpeed.X4, session.speed());
        verify(messagingTemplate, times(2))
                .convertAndSendToUser(any(), eq("/queue/state"), any(RoomViewResponse.class));

        reset(messagingTemplate);
        controller.setAutoPlay(roomA.roomId(), new AutoPlayRequest(true), seat1Principal);
        assertTrue(session.viewForSeat(1).players().get(1).autoPlay());
        verify(messagingTemplate, times(2))
                .convertAndSendToUser(any(), eq("/queue/state"), any(RoomViewResponse.class));

        reset(messagingTemplate);
        controller.syncRoom(roomA.roomId(), seat0Principal);
        ArgumentCaptor<RoomViewResponse> syncCaptor = ArgumentCaptor.forClass(RoomViewResponse.class);
        verify(messagingTemplate, times(1))
                .convertAndSendToUser(eq(roomA.seatToken()), eq("/queue/state"), syncCaptor.capture());
        assertEquals(0, syncCaptor.getValue().viewerSeat());
    }

    @Test
    void enforcesCrossRoomIsolationAndMapsExceptionsToUserErrorPayloads() {
        CreateRoomResponse otherRoom = roomManager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Eve", null, GameConfig.defaults(true), true));

        assertThrows(RoomAccessDeniedException.class,
                () -> controller.submitPlan(otherRoom.roomId(), new PlanSubmitRequest("done"), seat0Principal));

        InvalidPlanException invalidEx = assertThrows(InvalidPlanException.class,
                () -> controller.submitPlan(roomA.roomId(), new PlanSubmitRequest("move north"), seat0Principal));
        SyntaxCheckResponse syntaxErr = controller.handleInvalidPlan(invalidEx);
        assertFalse(syntaxErr.valid());
        assertEquals(1, syntaxErr.diagnostics().get(0).line());

        ApiErrorResponse denied = controller.handleRuntimeException(new RoomAccessDeniedException("Denied"));
        assertEquals(403, denied.status());
        assertEquals("ACCESS_DENIED", denied.error());

        ApiErrorResponse stateErr = controller.handleRuntimeException(
                new IllegalRoomStateException("Wrong turn"));
        assertEquals(409, stateErr.status());
        assertEquals("ILLEGAL_ROOM_STATE", stateErr.error());
    }

    @Test
    void playbackRejectsUnauthorizedSeatInTwoPlayerOnlineAndAllowsActiveSeat() {
        controller.submitPlan(roomA.roomId(), new PlanSubmitRequest("invest 10\ndone"), seat0Principal);
        controller.submitPlan(roomA.roomId(), new PlanSubmitRequest("done"), seat1Principal);
        controller.executeTurn(roomA.roomId(), seat0Principal);

        GameSession session = roomManager.findSession(roomA.roomId()).orElseThrow();
        assertEquals(TurnPhase.EXECUTING, session.phase());
        assertEquals(0, session.activeSeatIndex());

        reset(messagingTemplate);
        assertThrows(IllegalRoomStateException.class, () -> controller.setPlayback(
                roomA.roomId(), new PlaybackRequest(true, PlaybackSpeed.X4), seat1Principal));
        assertFalse(session.isPaused());
        assertEquals(PlaybackSpeed.X1, session.speed());
        verify(messagingTemplate, never()).convertAndSendToUser(any(), any(), any());

        controller.setPlayback(roomA.roomId(), new PlaybackRequest(true, PlaybackSpeed.X4), seat0Principal);
        assertTrue(session.isPaused());
        assertEquals(PlaybackSpeed.X4, session.speed());

        // Complete Seat 0 turn -> Seat 1 becomes active and can control playback while Seat 0 cannot
        controller.setPlayback(roomA.roomId(), new PlaybackRequest(false, PlaybackSpeed.INSTANT), seat0Principal);
        session.stepExecution(51_000L);
        assertEquals(1, session.activeSeatIndex());
        assertEquals(TurnPhase.REVISION, session.phase());

        assertThrows(IllegalRoomStateException.class, () -> controller.setPlayback(
                roomA.roomId(), new PlaybackRequest(true, PlaybackSpeed.X1), seat0Principal));
        controller.setPlayback(roomA.roomId(), new PlaybackRequest(true, PlaybackSpeed.X2), seat1Principal);
        assertTrue(session.isPaused());
        assertEquals(PlaybackSpeed.X2, session.speed());
    }

    @Test
    void emotesBroadcastToJoinedSeatsAndEnforceCooldownAndSpectatorRejection() {
        reset(messagingTemplate);
        controller.sendEmote(roomA.roomId(), new com.hexscript.api.dto.EmoteRequest(com.hexscript.room.EmoteType.GLHF), seat0Principal);

        ArgumentCaptor<com.hexscript.api.dto.EmoteEvent> emoteCaptor =
                ArgumentCaptor.forClass(com.hexscript.api.dto.EmoteEvent.class);
        verify(messagingTemplate, times(1))
                .convertAndSendToUser(eq(roomA.seatToken()), eq("/queue/emotes"), emoteCaptor.capture());
        verify(messagingTemplate, times(1))
                .convertAndSendToUser(eq(roomASeat1.seatToken()), eq("/queue/emotes"), emoteCaptor.capture());
        assertEquals(com.hexscript.room.EmoteType.GLHF, emoteCaptor.getValue().emote());
        assertEquals(0, emoteCaptor.getValue().seatIndex());

        // Sending again immediately (< 1500ms) hits rate limit
        assertThrows(IllegalRoomStateException.class, () -> controller.sendEmote(
                roomA.roomId(), new com.hexscript.api.dto.EmoteRequest(com.hexscript.room.EmoteType.GG), seat0Principal));

        // Spectator cannot emit emotes
        var botRoom = roomManager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Eve", BotDifficulty.NORMAL, GameConfig.defaults(true), true));
        var spec = roomManager.spectateRoom(botRoom.roomId(), "Watcher");
        SeatPrincipal specPrincipal = new SeatPrincipal(botRoom.roomId(), SeatPrincipal.SPECTATOR_SEAT, spec.spectatorToken());
        assertThrows(RoomAccessDeniedException.class, () -> controller.sendEmote(
                botRoom.roomId(), new com.hexscript.api.dto.EmoteRequest(com.hexscript.room.EmoteType.GG), specPrincipal));
    }

    @Test
    void stepPlaybackEndpointAdvancesSingleActionAndRejectsUnauthorizedSeat() {
        controller.submitPlan(roomA.roomId(), new PlanSubmitRequest("invest 10\ndone"), seat0Principal);
        controller.submitPlan(roomA.roomId(), new PlanSubmitRequest("done"), seat1Principal);
        controller.executeTurn(roomA.roomId(), seat0Principal);
        controller.setPlayback(roomA.roomId(), new PlaybackRequest(true, PlaybackSpeed.INSTANT), seat0Principal);

        GameSession session = roomManager.findSession(roomA.roomId()).orElseThrow();
        assertThrows(IllegalRoomStateException.class, () -> controller.stepPlayback(roomA.roomId(), seat1Principal));

        reset(messagingTemplate);
        controller.stepPlayback(roomA.roomId(), seat0Principal);
        assertEquals(TurnPhase.EXECUTING, session.phase());
        verify(messagingTemplate, times(1)).convertAndSendToUser(eq(roomA.seatToken()), eq("/queue/state"), any());
        verify(messagingTemplate, times(1)).convertAndSendToUser(eq(roomASeat1.seatToken()), eq("/queue/state"), any());
    }

    @Test
    void syncEndpointEnforcesPerSeatStompRateLimit() {
        for (int i = 0; i < 10; i++) {
            controller.syncRoom(roomA.roomId(), seat0Principal);
        }
        IllegalRoomStateException ex = assertThrows(
                IllegalRoomStateException.class,
                () -> controller.syncRoom(roomA.roomId(), seat0Principal)
        );
        assertEquals("RATE_LIMITED", ex.errorCode());
    }

    @Test
    void planPlaybackEmoteAndResignEnforceStompRateLimitsAndGeneric500() {
        for (int i = 0; i < 15; i++) {
            controller.submitPlan(roomA.roomId(), new com.hexscript.api.dto.PlanSubmitRequest("done"), seat0Principal);
        }
        IllegalRoomStateException planEx = assertThrows(
                IllegalRoomStateException.class,
                () -> controller.submitPlan(roomA.roomId(), new com.hexscript.api.dto.PlanSubmitRequest("done"), seat0Principal)
        );
        assertEquals("RATE_LIMITED", planEx.errorCode());

        for (int i = 0; i < 30; i++) {
            controller.setPlayback(roomA.roomId(), new com.hexscript.api.dto.PlaybackRequest(true, null), seat0Principal);
        }
        IllegalRoomStateException playbackEx = assertThrows(
                IllegalRoomStateException.class,
                () -> controller.setPlayback(roomA.roomId(), new com.hexscript.api.dto.PlaybackRequest(true, null), seat0Principal)
        );
        assertEquals("RATE_LIMITED", playbackEx.errorCode());

        // Single resign still succeeds, and 5+ rapid resign attempts trip RATE_LIMITED
        controller.resign(roomA.roomId(), seat0Principal);
        for (int i = 1; i < 5; i++) {
            assertThrows(IllegalRoomStateException.class, () -> controller.resign(roomA.roomId(), seat0Principal));
        }
        IllegalRoomStateException resignEx = assertThrows(
                IllegalRoomStateException.class,
                () -> controller.resign(roomA.roomId(), seat0Principal)
        );
        assertEquals("RATE_LIMITED", resignEx.errorCode());

        var err500 = controller.handleRuntimeException(new RuntimeException("secret internal detail"));
        assertEquals(500, err500.status());
        assertEquals("Internal server error", err500.message());

        var errConv = controller.handleRuntimeException(
                new org.springframework.messaging.converter.MessageConversionException(
                        "Cannot deserialize value of type com.hexscript.room.PlaybackSpeed"));
        assertEquals(400, errConv.status());
        assertEquals("BAD_REQUEST", errConv.error());
        assertEquals("Malformed STOMP JSON payload", errConv.message());
        assertFalse(errConv.message().contains("com.hexscript"));
    }
}
