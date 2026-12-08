package com.hexscript.room;

import com.hexscript.api.RoomWebSocketController;
import com.hexscript.api.dto.ApiErrorResponse;
import com.hexscript.api.dto.CreateRoomRequest;
import com.hexscript.config.OperationalMetrics;
import com.hexscript.config.RateLimitFilter;
import com.hexscript.config.SeatTokenChannelInterceptor;
import com.hexscript.engine.GameConfig;
import com.hexscript.engine.HexGrid;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.Test;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;

class Sprint2HardeningTest {

    @Test
    void rematchInitiationExtendsFinishedEpochMsToPreventMidNegotiationEviction() {
        GameSession session = GameSession.withSpawns(
                "RMTX01",
                GameMode.TWO_PLAYER_ONLINE,
                new GameConfig(6, 6, 300, 1800, 10_000, 100, 100, 1_000_000, 5, true, 10_000),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(1, 2))
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_100L);
        session.submitPlan(0, "shoot up 100\ndone", 1_200L);
        session.submitPlan(1, "done", 1_300L);
        session.executeTurn(0, 1_400L);
        session.stepExecution(1_500L);
        assertEquals(TurnPhase.GAME_OVER, session.phase());
        assertEquals(1_500L, session.finishedEpochMs());

        // Seat 0 initiates rematch at 50_000ms -> finishedEpochMs extends to 50_000ms
        session.rematch(0, 50_000L);
        assertEquals(50_000L, session.finishedEpochMs());
        // At 70_000ms (past original 61_500ms deadline), room is NOT evictable
        assertFalse(session.isEvictable(70_000L, 600_000L, 60_000L));
    }

    @Test
    void disconnectForfeitedPlayerGetsDisconnectForfeitedErrorCodeOnRestAndStomp() {
        AtomicLong now = new AtomicLong(1_000L);
        Clock mutableClock = new Clock() {
            @Override public ZoneOffset getZone() { return ZoneOffset.UTC; }
            @Override public Clock withZone(java.time.ZoneId zone) { return this; }
            @Override public Instant instant() { return Instant.ofEpochMilli(now.get()); }
        };
        RoomManager manager = new RoomManager(mutableClock);
        var created = manager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "Alice", null, GameConfig.defaults(true), true, false));
        var joined = manager.joinRoom(created.roomId(), "Bob");
        GameSession session = manager.findSession(created.roomId()).orElseThrow();

        // Seat 1 disconnects at t=2_000, grace expires at t=62_000
        manager.onPrincipalDisconnected(new SeatPrincipal(created.roomId(), 1, joined.seatToken()), 2_000L);
        now.set(62_000L);
        assertTrue(manager.processRoomPresence(session, 62_000L));

        // REST authorization throws DISCONNECT_FORFEITED
        RoomAccessDeniedException restEx = assertThrows(RoomAccessDeniedException.class,
                () -> manager.getAuthorizedSession(created.roomId(), joined.seatToken()));
        assertEquals("DISCONNECT_FORFEITED", restEx.errorCode());

        // STOMP CONNECT throws DISCONNECT_FORFEITED
        SeatTokenChannelInterceptor interceptor = new SeatTokenChannelInterceptor(manager, mutableClock);
        StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.CONNECT);
        accessor.setNativeHeader(SeatTokenChannelInterceptor.SEAT_TOKEN_HEADER, joined.seatToken());
        Message<byte[]> msg = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
        RoomAccessDeniedException stompEx = assertThrows(RoomAccessDeniedException.class,
                () -> interceptor.preSend(msg, mock(MessageChannel.class)));
        assertEquals("DISCONNECT_FORFEITED", stompEx.errorCode());
    }

    @Test
    void stompRateLimitReturns429AndDynamicRetryAfterAndMetricsIncrement() throws Exception {
        RoomManager manager = new RoomManager();
        RoomBroadcaster broadcaster = new RoomBroadcaster(mock(SimpMessagingTemplate.class));
        OperationalMetrics metrics = new OperationalMetrics();
        RoomWebSocketController wsController = new RoomWebSocketController(manager, broadcaster, Clock.systemUTC(), metrics);

        ApiErrorResponse rateLimitErr = wsController.handleRuntimeException(
                new IllegalRoomStateException("RATE_LIMITED", "Too many requests"));
        assertEquals(429, rateLimitErr.status());
        assertEquals("RATE_LIMITED", rateLimitErr.error());

        // Dynamic Retry-After on HTTP RateLimitFilter (create_room capacity=5 -> ceil(60/5) = 12s)
        Clock fixed = Clock.fixed(Instant.ofEpochMilli(10_000L), ZoneOffset.UTC);
        RateLimitFilter filter = new RateLimitFilter(true, false, fixed, metrics);
        FilterChain noop = (req, res) -> {};
        for (int i = 0; i < 5; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/rooms");
            req.setRemoteAddr("198.51.100.42");
            MockHttpServletResponse resp = new MockHttpServletResponse();
            filter.doFilter(req, resp, noop);
            assertEquals(200, resp.getStatus());
        }
        MockHttpServletRequest blockedReq = new MockHttpServletRequest("POST", "/api/rooms");
        blockedReq.setRemoteAddr("198.51.100.42");
        MockHttpServletResponse blockedResp = new MockHttpServletResponse();
        filter.doFilter(blockedReq, blockedResp, noop);
        assertEquals(429, blockedResp.getStatus());
        assertEquals("12", blockedResp.getHeader("Retry-After"));
        assertEquals(1L, metrics.httpRateLimitRejections());
        assertEquals(1L, metrics.snapshot(0, 0).get("httpRateLimitRejections"));
    }
}
