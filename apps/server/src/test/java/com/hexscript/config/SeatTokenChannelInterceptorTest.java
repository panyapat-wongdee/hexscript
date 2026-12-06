package com.hexscript.config;

import com.hexscript.api.dto.CreateRoomRequest;
import com.hexscript.api.dto.CreateRoomResponse;
import com.hexscript.api.dto.JoinRoomResponse;
import com.hexscript.engine.GameConfig;
import com.hexscript.room.GameMode;
import com.hexscript.room.RoomAccessDeniedException;
import com.hexscript.room.RoomManager;
import com.hexscript.room.SeatPrincipal;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;

class SeatTokenChannelInterceptorTest {

    private RoomManager roomManager;
    private SeatTokenChannelInterceptor interceptor;
    private MessageChannel channel;
    private CreateRoomResponse roomA;
    private JoinRoomResponse roomASeat1;
    private CreateRoomResponse roomB;

    @BeforeEach
    void setUp() {
        roomManager = new RoomManager();
        interceptor = new SeatTokenChannelInterceptor(roomManager);
        channel = mock(MessageChannel.class);
        roomA = roomManager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "Alice", null, GameConfig.defaults(), true));
        roomASeat1 = roomManager.joinRoom(roomA.roomId(), "Bob");
        roomB = roomManager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Eve", null, GameConfig.defaults(), true));
    }

    @Test
    void connectWithValidTokenSetsSeatPrincipalOnMutableAndImmutableMessages() {
        StompHeaderAccessor mutableAccessor = StompHeaderAccessor.create(StompCommand.CONNECT);
        mutableAccessor.addNativeHeader("X-Seat-Token", roomA.seatToken());
        mutableAccessor.setLeaveMutable(true);
        Message<byte[]> mutableMsg = MessageBuilder.createMessage(new byte[0], mutableAccessor.getMessageHeaders());

        Message<?> result = interceptor.preSend(mutableMsg, channel);
        SeatPrincipal principal = assertInstanceOf(SeatPrincipal.class, mutableAccessor.getUser());
        assertEquals(roomA.roomId(), principal.roomId());
        assertEquals(0, principal.seatIndex());
        assertEquals(roomA.seatToken(), principal.seatToken());
        assertSame(mutableMsg, result);

        StompHeaderAccessor immutableAccessor = StompHeaderAccessor.create(StompCommand.CONNECT);
        immutableAccessor.addNativeHeader("x-seat-token", roomASeat1.seatToken());
        Message<byte[]> immutableMsg = MessageBuilder.createMessage(new byte[0], immutableAccessor.getMessageHeaders());

        Message<?> wrappedResult = interceptor.preSend(immutableMsg, channel);
        StompHeaderAccessor wrapped = StompHeaderAccessor.wrap(wrappedResult);
        SeatPrincipal seat1Principal = assertInstanceOf(SeatPrincipal.class, wrapped.getUser());
        assertEquals(roomA.roomId(), seat1Principal.roomId());
        assertEquals(1, seat1Principal.seatIndex());
    }

    @Test
    void connectRejectsMissingBlankOrInvalidSeatToken() {
        StompHeaderAccessor missing = StompHeaderAccessor.create(StompCommand.CONNECT);
        Message<byte[]> missingMsg = MessageBuilder.createMessage(new byte[0], missing.getMessageHeaders());
        assertThrows(RoomAccessDeniedException.class, () -> interceptor.preSend(missingMsg, channel));

        StompHeaderAccessor blank = StompHeaderAccessor.create(StompCommand.CONNECT);
        blank.addNativeHeader("X-Seat-Token", "   ");
        Message<byte[]> blankMsg = MessageBuilder.createMessage(new byte[0], blank.getMessageHeaders());
        assertThrows(RoomAccessDeniedException.class, () -> interceptor.preSend(blankMsg, channel));

        StompHeaderAccessor invalid = StompHeaderAccessor.create(StompCommand.CONNECT);
        invalid.addNativeHeader("X-Seat-Token", "forged-token");
        Message<byte[]> invalidMsg = MessageBuilder.createMessage(new byte[0], invalid.getMessageHeaders());
        assertThrows(RoomAccessDeniedException.class, () -> interceptor.preSend(invalidMsg, channel));
    }

    @Test
    void subscribePermitsOwnUserQueuesAndOwnRoomTopicsAndBlocksCrossRoomOrUnauthenticated() {
        SeatPrincipal principalA = new SeatPrincipal(roomA.roomId(), 0, roomA.seatToken());

        assertSameMessageReturned(StompCommand.SUBSCRIBE, "/user/queue/state", principalA);
        assertSameMessageReturned(StompCommand.SUBSCRIBE, "/user/queue/errors", principalA);
        assertSameMessageReturned(StompCommand.SUBSCRIBE, "/topic/rooms/" + roomA.roomId() + "/events", principalA);
        assertSameMessageReturned(StompCommand.SUBSCRIBE,
                "/topic/rooms/" + roomA.roomId().toLowerCase() + "/events", principalA);

        assertThrows(RoomAccessDeniedException.class,
                () -> sendFrame(StompCommand.SUBSCRIBE, "/user/queue/state", null));
        assertThrows(RoomAccessDeniedException.class,
                () -> sendFrame(StompCommand.SUBSCRIBE, "/topic/rooms/" + roomB.roomId() + "/events", principalA));
        assertThrows(RoomAccessDeniedException.class,
                () -> sendFrame(StompCommand.SUBSCRIBE, "/topic/rooms", principalA));
        assertThrows(RoomAccessDeniedException.class,
                () -> sendFrame(StompCommand.SUBSCRIBE, "/queue/state", principalA));
        assertThrows(RoomAccessDeniedException.class,
                () -> sendFrame(StompCommand.SUBSCRIBE, "/user/queue/secret", principalA));
    }

    @Test
    void sendPermitsOwnRoomAppDestinationsAndBlocksCrossRoomOrUnauthenticated() {
        SeatPrincipal principalA = new SeatPrincipal(roomA.roomId(), 0, roomA.seatToken());

        assertSameMessageReturned(StompCommand.SEND, "/app/rooms/" + roomA.roomId() + "/plan", principalA);
        assertSameMessageReturned(StompCommand.SEND,
                "/app/rooms/" + roomA.roomId().toLowerCase() + "/turn/execute", principalA);
        assertSameMessageReturned(StompCommand.SEND, "/app/rooms/" + roomA.roomId() + "/sync", principalA);

        assertThrows(RoomAccessDeniedException.class,
                () -> sendFrame(StompCommand.SEND, "/app/rooms/" + roomA.roomId() + "/plan", null));
        assertThrows(RoomAccessDeniedException.class,
                () -> sendFrame(StompCommand.SEND, "/app/rooms/" + roomB.roomId() + "/plan", principalA));
        assertThrows(RoomAccessDeniedException.class,
                () -> sendFrame(StompCommand.SEND, "/app/rooms/", principalA));
        assertThrows(RoomAccessDeniedException.class,
                () -> sendFrame(StompCommand.SEND, "/app/other", principalA));
        assertThrows(RoomAccessDeniedException.class,
                () -> sendFrame(StompCommand.SEND, null, principalA));
    }

    @Test
    void disconnectAndHeartbeatFramesPassThroughCleanly() {
        StompHeaderAccessor disconnect = StompHeaderAccessor.create(StompCommand.DISCONNECT);
        Message<byte[]> disconnectMsg = MessageBuilder.createMessage(new byte[0], disconnect.getMessageHeaders());
        assertSame(disconnectMsg, interceptor.preSend(disconnectMsg, channel));

        SimpMessageHeaderAccessor heartbeat = SimpMessageHeaderAccessor.create(SimpMessageType.HEARTBEAT);
        Message<byte[]> heartbeatMsg = MessageBuilder.createMessage(new byte[0], heartbeat.getMessageHeaders());
        assertSame(heartbeatMsg, interceptor.preSend(heartbeatMsg, channel));
    }

    @Test
    void spectatorPrincipalCanSubscribeAndSyncButCannotSendGameplayOrEmoteFrames() {
        var spectate = roomManager.spectateRoom(roomB.roomId(), "Spec");
        SeatPrincipal spectator = new SeatPrincipal(roomB.roomId(), SeatPrincipal.SPECTATOR_SEAT, spectate.spectatorToken());

        assertSameMessageReturned(StompCommand.SUBSCRIBE, "/user/queue/state", spectator);
        assertSameMessageReturned(StompCommand.SUBSCRIBE, "/user/queue/errors", spectator);
        assertSameMessageReturned(StompCommand.SUBSCRIBE, "/user/queue/emotes", spectator);
        assertSameMessageReturned(StompCommand.SEND, "/app/rooms/" + roomB.roomId() + "/sync", spectator);

        assertThrows(RoomAccessDeniedException.class,
                () -> sendFrame(StompCommand.SEND, "/app/rooms/" + roomB.roomId() + "/plan", spectator));
        assertThrows(RoomAccessDeniedException.class,
                () -> sendFrame(StompCommand.SEND, "/app/rooms/" + roomB.roomId() + "/turn/execute", spectator));
        assertThrows(RoomAccessDeniedException.class,
                () -> sendFrame(StompCommand.SEND, "/app/rooms/" + roomB.roomId() + "/turn/auto-play", spectator));
        assertThrows(RoomAccessDeniedException.class,
                () -> sendFrame(StompCommand.SEND, "/app/rooms/" + roomB.roomId() + "/playback", spectator));
        assertThrows(RoomAccessDeniedException.class,
                () -> sendFrame(StompCommand.SEND, "/app/rooms/" + roomB.roomId() + "/emote", spectator));
    }

    @Test
    void preDeserializationSendRateLimitRejectsExcessiveFramesPerToken() {
        SeatPrincipal principalA = new SeatPrincipal(roomA.roomId(), 0, roomA.seatToken());
        for (int i = 0; i < 60; i++) {
            assertSameMessageReturned(StompCommand.SEND, "/app/rooms/" + roomA.roomId() + "/sync", principalA);
        }
        assertThrows(RoomAccessDeniedException.class,
                () -> sendFrame(StompCommand.SEND, "/app/rooms/" + roomA.roomId() + "/sync", principalA));
    }

    @Test
    void rejectsExcessiveSubscriptionsPerSessionAndFreesOnUnsubscribeAndDisconnect() {
        SeatPrincipal principalA = new SeatPrincipal(roomA.roomId(), 0, roomA.seatToken());
        for (int i = 0; i < SeatTokenChannelInterceptor.MAX_SUBSCRIPTIONS_PER_SESSION; i++) {
            sendSubscribeFrame("sess-1", "sub-" + i, "/user/queue/state", principalA);
        }
        assertThrows(RoomAccessDeniedException.class,
                () -> sendSubscribeFrame("sess-1", "sub-overflow", "/user/queue/state", principalA));

        StompHeaderAccessor unsub = StompHeaderAccessor.create(StompCommand.UNSUBSCRIBE);
        unsub.setSessionId("sess-1");
        unsub.setSubscriptionId("sub-0");
        unsub.setUser(principalA);
        interceptor.preSend(MessageBuilder.createMessage(new byte[0], unsub.getMessageHeaders()), channel);

        sendSubscribeFrame("sess-1", "sub-replacement", "/user/queue/state", principalA);

        StompHeaderAccessor disc = StompHeaderAccessor.create(StompCommand.DISCONNECT);
        disc.setSessionId("sess-1");
        disc.setUser(principalA);
        interceptor.preSend(MessageBuilder.createMessage(new byte[0], disc.getMessageHeaders()), channel);

        sendSubscribeFrame("sess-1", "sub-fresh", "/user/queue/state", principalA);
    }

    @Test
    void spectatorSendWithUnicodeCaseExpandingRoomIdThrowsAccessDeniedNotIndexOutOfBounds() {
        SeatPrincipal specPrincipal = new SeatPrincipal("SS" + roomB.roomId().substring(0, 4), SeatPrincipal.SPECTATOR_SEAT, specBToken());
        assertThrows(RoomAccessDeniedException.class,
                () -> sendFrame(StompCommand.SEND, "/app/rooms/ß" + roomB.roomId().substring(0, 4), specPrincipal));
    }

    private String specBToken() {
        return roomManager.spectateRoom(roomB.roomId(), "Watcher").spectatorToken();
    }

    private void sendSubscribeFrame(String sessionId, String subId, String destination, SeatPrincipal principal) {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        accessor.setSessionId(sessionId);
        accessor.setSubscriptionId(subId);
        accessor.setDestination(destination);
        accessor.setUser(principal);
        interceptor.preSend(MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders()), channel);
    }

    private void assertSameMessageReturned(StompCommand command, String destination, SeatPrincipal principal) {
        Message<byte[]> msg = buildFrame(command, destination, principal);
        assertSame(msg, interceptor.preSend(msg, channel));
    }

    private void sendFrame(StompCommand command, String destination, SeatPrincipal principal) {
        interceptor.preSend(buildFrame(command, destination, principal), channel);
    }

    private static Message<byte[]> buildFrame(StompCommand command, String destination, SeatPrincipal principal) {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(command);
        if (destination != null) {
            accessor.setDestination(destination);
        }
        if (principal != null) {
            accessor.setUser(principal);
        }
        return MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
    }
}
