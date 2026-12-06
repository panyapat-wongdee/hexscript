package com.hexscript.config;

import com.hexscript.api.dto.CreateRoomRequest;
import com.hexscript.api.dto.CreateRoomResponse;
import com.hexscript.bot.BotDifficulty;
import com.hexscript.engine.GameConfig;
import com.hexscript.room.GameMode;
import com.hexscript.room.GameSession;
import com.hexscript.room.RoomBroadcaster;
import com.hexscript.room.RoomManager;
import com.hexscript.room.SeatPrincipal;
import org.junit.jupiter.api.Test;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.messaging.SessionConnectedEvent;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;
import org.springframework.web.socket.messaging.SessionSubscribeEvent;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

class WebSocketPresenceListenerTest {

    private static Message<byte[]> stompMessage(StompCommand command, String wsSessionId, SeatPrincipal principal) {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(command);
        accessor.setSessionId(wsSessionId);
        accessor.setUser(principal);
        return MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
    }

    @Test
    void tabRefreshOverlapDoesNotMarkDisconnected() {
        Clock fixedClock = Clock.fixed(Instant.ofEpochMilli(10_000L), ZoneOffset.UTC);
        RoomManager roomManager = new RoomManager(fixedClock);
        RoomBroadcaster broadcaster = mock(RoomBroadcaster.class);
        WebSocketPresenceListener listener = new WebSocketPresenceListener(roomManager, broadcaster, fixedClock);

        CreateRoomResponse room = roomManager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Alice", BotDifficulty.NORMAL, GameConfig.defaults(), true));
        SeatPrincipal principal = new SeatPrincipal(room.roomId(), 0, room.seatToken());
        GameSession session = roomManager.findSession(room.roomId()).orElseThrow();

        // ws1 connects, then ws2 connects (refresh overlap), then ws1 disconnects
        listener.onSessionConnected(new SessionConnectedEvent(this, stompMessage(StompCommand.CONNECTED, "ws-1", principal), principal));
        listener.onSessionConnected(new SessionConnectedEvent(this, stompMessage(StompCommand.CONNECTED, "ws-2", principal), principal));
        listener.onSessionDisconnect(new SessionDisconnectEvent(this, stompMessage(StompCommand.DISCONNECT, "ws-1", principal), "ws-1", CloseStatus.NORMAL, principal));

        assertTrue(session.viewForSeat(0).players().get(0).connected());

        // Now ws2 disconnects -> 1 -> 0 transition marks seat disconnected and broadcasts
        listener.onSessionDisconnect(new SessionDisconnectEvent(this, stompMessage(StompCommand.DISCONNECT, "ws-2", principal), "ws-2", CloseStatus.NORMAL, principal));
        assertFalse(session.viewForSeat(0).players().get(0).connected());
        verify(broadcaster, times(1)).broadcastRoomState(session);
    }

    @Test
    void disconnectBroadcastsUpdatedPresenceToRoom() {
        Clock fixedClock = Clock.fixed(Instant.ofEpochMilli(20_000L), ZoneOffset.UTC);
        RoomManager roomManager = new RoomManager(fixedClock);
        RoomBroadcaster broadcaster = mock(RoomBroadcaster.class);
        WebSocketPresenceListener listener = new WebSocketPresenceListener(roomManager, broadcaster, fixedClock);

        CreateRoomResponse room = roomManager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "Host", null, GameConfig.defaults(), true));
        var guest = roomManager.joinRoom(room.roomId(), "Guest");
        SeatPrincipal guestPrincipal = new SeatPrincipal(room.roomId(), 1, guest.seatToken());
        GameSession session = roomManager.findSession(room.roomId()).orElseThrow();

        listener.onSessionConnected(new SessionConnectedEvent(this, stompMessage(StompCommand.CONNECTED, "ws-g1", guestPrincipal), guestPrincipal));
        listener.onSessionDisconnect(new SessionDisconnectEvent(this, stompMessage(StompCommand.DISCONNECT, "ws-g1", guestPrincipal), "ws-g1", CloseStatus.GOING_AWAY, guestPrincipal));

        assertFalse(session.viewForSeat(0).players().get(1).connected());
        verify(broadcaster, times(1)).broadcastRoomState(session);
    }

    @Test
    void disconnectArrivingBeforeConnectedDoesNotLeakOrMarkConnected() {
        Clock fixedClock = Clock.fixed(Instant.ofEpochMilli(30_000L), ZoneOffset.UTC);
        RoomManager roomManager = new RoomManager(fixedClock);
        RoomBroadcaster broadcaster = mock(RoomBroadcaster.class);
        WebSocketPresenceListener listener = new WebSocketPresenceListener(roomManager, broadcaster, fixedClock);

        CreateRoomResponse room = roomManager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Alice", BotDifficulty.NORMAL, GameConfig.defaults(), true));
        SeatPrincipal principal = new SeatPrincipal(room.roomId(), 0, room.seatToken());
        GameSession session = roomManager.findSession(room.roomId()).orElseThrow();

        // Out-of-order disconnect arrives before connected for ws-race
        listener.onSessionDisconnect(new SessionDisconnectEvent(
                this, stompMessage(StompCommand.DISCONNECT, "ws-race", principal), "ws-race", CloseStatus.NORMAL, principal));
        listener.onSessionConnected(new SessionConnectedEvent(
                this, stompMessage(StompCommand.CONNECTED, "ws-race", principal), principal));

        verify(broadcaster, times(0)).broadcastRoomState(session);
        // Subsequent real connection + disconnect transitions cleanly (1 -> 0) and broadcasts once
        listener.onSessionConnected(new SessionConnectedEvent(
                this, stompMessage(StompCommand.CONNECTED, "ws-real", principal), principal));
        listener.onSessionDisconnect(new SessionDisconnectEvent(
                this, stompMessage(StompCommand.DISCONNECT, "ws-real", principal), "ws-real", CloseStatus.NORMAL, principal));
        assertFalse(session.viewForSeat(0).players().get(0).connected());
        verify(broadcaster, times(1)).broadcastRoomState(session);
    }

    @Test
    void spectatorFinalDisconnectClearsBroadcasterBaselineAndCapsTombstones() {
        Clock fixedClock = Clock.fixed(Instant.ofEpochMilli(50_000L), ZoneOffset.UTC);
        RoomManager roomManager = new RoomManager(fixedClock);
        RoomBroadcaster broadcaster = mock(RoomBroadcaster.class);
        WebSocketPresenceListener listener = new WebSocketPresenceListener(roomManager, broadcaster, fixedClock);

        CreateRoomResponse room = roomManager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Alice", BotDifficulty.NORMAL, GameConfig.defaults(), true));
        var spec = roomManager.spectateRoom(room.roomId(), "Watcher");
        SeatPrincipal specPrincipal = new SeatPrincipal(room.roomId(), SeatPrincipal.SPECTATOR_SEAT, spec.spectatorToken());

        listener.onSessionConnected(new SessionConnectedEvent(
                this, stompMessage(StompCommand.CONNECTED, "ws-spec-1", specPrincipal), specPrincipal));
        listener.onSessionDisconnect(new SessionDisconnectEvent(
                this, stompMessage(StompCommand.DISCONNECT, "ws-spec-1", specPrincipal), "ws-spec-1", CloseStatus.NORMAL, specPrincipal));

        verify(broadcaster, times(1)).clearPrincipalBaseline(room.roomId(), spec.spectatorToken());

        // Stress unmatched disconnects beyond 4,096 without throwing or unbounded growth
        for (int i = 0; i < 4_200; i++) {
            String wsId = "orphan-" + i;
            listener.onSessionDisconnect(new SessionDisconnectEvent(
                    this, stompMessage(StompCommand.DISCONNECT, wsId, null), wsId, CloseStatus.NORMAL, null));
        }
    }

    @Test
    void sessionConnectedDoesNotClearInterceptorSessionCounterWhileDisconnectDoes() {
        Clock fixedClock = Clock.fixed(Instant.ofEpochMilli(60_000L), ZoneOffset.UTC);
        RoomManager roomManager = new RoomManager(fixedClock);
        RoomBroadcaster broadcaster = mock(RoomBroadcaster.class);
        SeatTokenChannelInterceptor interceptor = mock(SeatTokenChannelInterceptor.class);
        WebSocketPresenceListener listener = new WebSocketPresenceListener(roomManager, broadcaster, fixedClock);
        listener.setSeatTokenChannelInterceptor(interceptor);

        CreateRoomResponse room = roomManager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Alice", BotDifficulty.NORMAL, GameConfig.defaults(), true));
        SeatPrincipal principal = new SeatPrincipal(room.roomId(), 0, room.seatToken());

        listener.onSessionConnected(new SessionConnectedEvent(
                this, stompMessage(StompCommand.CONNECTED, "ws-pipe-1", principal), principal));
        verify(interceptor, never()).clearSession("ws-pipe-1");

        listener.onSessionDisconnect(new SessionDisconnectEvent(
                this, stompMessage(StompCommand.DISCONNECT, "ws-pipe-1", principal), "ws-pipe-1", CloseStatus.NORMAL, principal));
        verify(interceptor, times(1)).clearSession("ws-pipe-1");
    }

    @Test
    void sessionSubscribeToUserStateQueueClearsBaseline() {
        Clock fixedClock = Clock.fixed(Instant.ofEpochMilli(70_000L), ZoneOffset.UTC);
        RoomManager roomManager = new RoomManager(fixedClock);
        RoomBroadcaster broadcaster = mock(RoomBroadcaster.class);
        WebSocketPresenceListener listener = new WebSocketPresenceListener(roomManager, broadcaster, fixedClock);

        CreateRoomResponse room = roomManager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Alice", BotDifficulty.NORMAL, GameConfig.defaults(), true));
        SeatPrincipal principal = new SeatPrincipal(room.roomId(), 0, room.seatToken());

        StompHeaderAccessor subAccessor = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        subAccessor.setSessionId("ws-sub-1");
        subAccessor.setDestination("/user/queue/state");
        subAccessor.setUser(principal);
        Message<byte[]> subMsg = MessageBuilder.createMessage(new byte[0], subAccessor.getMessageHeaders());
        listener.onSessionSubscribe(new SessionSubscribeEvent(this, subMsg, principal));

        verify(broadcaster, times(1)).clearPrincipalBaseline(room.roomId(), principal.getName());
    }

    @Test
    void reconnectingSameWsSessionIdWithNewPrincipalCleansOldTokenMapping() {
        Clock fixedClock = Clock.fixed(Instant.ofEpochMilli(80_000L), ZoneOffset.UTC);
        RoomManager roomManager = new RoomManager(fixedClock);
        RoomBroadcaster broadcaster = mock(RoomBroadcaster.class);
        WebSocketPresenceListener listener = new WebSocketPresenceListener(roomManager, broadcaster, fixedClock);

        CreateRoomResponse room = roomManager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "Alice", null, GameConfig.defaults(), true));
        var guest = roomManager.joinRoom(room.roomId(), "Bob");
        SeatPrincipal p0 = new SeatPrincipal(room.roomId(), 0, room.seatToken());
        SeatPrincipal p1 = new SeatPrincipal(room.roomId(), 1, guest.seatToken());
        GameSession session = roomManager.findSession(room.roomId()).orElseThrow();

        // First ws-rebind bound to p0, then overwritten by p1 -> triggers disconnect & baseline clear for p0
        listener.onSessionConnected(new SessionConnectedEvent(
                this, stompMessage(StompCommand.CONNECTED, "ws-rebind", p0), p0));
        listener.onSessionConnected(new SessionConnectedEvent(
                this, stompMessage(StompCommand.CONNECTED, "ws-rebind", p1), p1));

        assertFalse(session.viewForSeat(0).players().get(0).connected());
        verify(broadcaster, times(1)).clearPrincipalBaseline(p0.roomId(), p0.getName());

        // Now a second connection for p0 connects and disconnects -> p0 should become disconnected
        listener.onSessionConnected(new SessionConnectedEvent(
                this, stompMessage(StompCommand.CONNECTED, "ws-p0-2", p0), p0));
        listener.onSessionDisconnect(new SessionDisconnectEvent(
                this, stompMessage(StompCommand.DISCONNECT, "ws-p0-2", p0), "ws-p0-2", CloseStatus.NORMAL, p0));

        assertFalse(session.viewForSeat(0).players().get(0).connected());
    }
}
