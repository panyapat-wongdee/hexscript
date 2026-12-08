package com.hexscript.api;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import com.hexscript.api.dto.ApiErrorResponse;
import com.hexscript.api.dto.CreateRoomRequest;
import com.hexscript.api.dto.CreateRoomResponse;
import com.hexscript.api.dto.JoinRoomRequest;
import com.hexscript.api.dto.JoinRoomResponse;
import com.hexscript.api.dto.PlanSubmitRequest;
import com.hexscript.api.dto.PlaybackRequest;
import com.hexscript.api.dto.PlayerSummaryView;
import com.hexscript.api.dto.RoomViewResponse;
import com.hexscript.api.dto.SyntaxCheckRequest;
import com.hexscript.api.dto.SyntaxCheckResponse;
import com.hexscript.api.dto.TileView;
import com.hexscript.api.dto.TurnEventView;
import com.hexscript.bot.BotDifficulty;
import com.hexscript.bot.BotPlanLibrary;
import com.hexscript.engine.GameConfig;
import com.hexscript.room.GameMode;
import com.hexscript.room.PlaybackSpeed;
import com.hexscript.room.RoomManager;
import com.hexscript.room.TurnPhase;
import jakarta.websocket.ContainerProvider;
import jakarta.websocket.WebSocketContainer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.MediaType;
import org.springframework.messaging.converter.JacksonJsonMessageConverter;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompFrameHandler;
import org.springframework.messaging.simp.stomp.StompHeaders;
import org.springframework.messaging.simp.stomp.StompSession;
import org.springframework.messaging.simp.stomp.StompSessionHandlerAdapter;
import org.springframework.test.web.servlet.client.RestTestClient;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;

import java.lang.reflect.Type;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.function.Predicate;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.fail;

@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "hexscript.scheduler.tick-ms=50"
)
class StompMultiRoomIntegrationTest {

    @LocalServerPort
    private int port;

    @Autowired
    private JsonMapper objectMapper;

    @Autowired
    private RoomManager roomManager;

    private final List<StompSession> activeSessions = new ArrayList<>();
    private final List<WebSocketStompClient> activeClients = new ArrayList<>();
    private RestTestClient cachedRestClient;
    private int cachedRestClientPort;

    @BeforeEach
    void clearRooms() {
        roomManager.evictIdleRooms(Long.MAX_VALUE);
    }

    @AfterEach
    void tearDown() {
        for (StompSession session : activeSessions) {
            try {
                if (session.isConnected()) {
                    session.disconnect();
                }
            } catch (RuntimeException ignored) {
                // Already disconnected by server error or close.
            }
        }
        activeSessions.clear();
        for (WebSocketStompClient client : activeClients) {
            client.stop();
        }
        activeClients.clear();
    }

    @Test
    void onePlayerVsBotLifecycleProgressesTurnsAndHidesBotPlan() throws Exception {
        GameConfig config = new GameConfig(15, 15, 30, 60, 10_000, 100, 100, 1_000_000, 5, true, 10_000);
        CreateRoomResponse created = createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Alice", BotDifficulty.NORMAL, config, true));
        assertEquals(0, created.seatIndex());
        assertEquals(TurnPhase.INIT_PLANNING, created.phase());

        SeatStompConnection seat0 = connectAndSubscribe(created.roomId(), created.seatToken(), false);
        RoomViewResponse initial = seat0.awaitState(v -> v.phase() == TurnPhase.INIT_PLANNING, Duration.ofSeconds(5));
        assertEquals(0, initial.viewerSeat());
        assertEquals("", initial.myPlan());

        String humanPlan = "invest 25\ndone";
        seat0.send("/app/rooms/" + created.roomId() + "/plan", new PlanSubmitRequest(humanPlan));
        RoomViewResponse revision1 = seat0.awaitState(
                v -> v.phase() == TurnPhase.REVISION && v.realTurn() == 1 && v.activeSeatIndex() == 0,
                Duration.ofSeconds(5));
        assertEquals(humanPlan, revision1.myPlan());

        seat0.send("/app/rooms/" + created.roomId() + "/playback", new PlaybackRequest(false, PlaybackSpeed.X4));
        seat0.send("/app/rooms/" + created.roomId() + "/turn/execute", "");

        RoomViewResponse humanExecuting = seat0.awaitState(
                v -> v.phase() == TurnPhase.EXECUTING && v.activeSeatIndex() == 0,
                Duration.ofSeconds(5));
        assertEquals(0, humanExecuting.activeSeatIndex());

        RoomViewResponse botExecuting = seat0.awaitState(
                v -> v.phase() == TurnPhase.EXECUTING && v.activeSeatIndex() == 1,
                Duration.ofSeconds(5));
        assertEquals(1, botExecuting.activeSeatIndex());

        RoomViewResponse turn2Revision = seat0.awaitState(
                v -> v.phase() == TurnPhase.REVISION && v.realTurn() == 2 && v.activeSeatIndex() == 0,
                Duration.ofSeconds(8));
        assertEquals(humanPlan, turn2Revision.myPlan());
        assertNotNull(turn2Revision.players().get(0).budget());
        assertTrue(turn2Revision.players().get(0).budget() < 10_000);
        assertNotNull(turn2Revision.players().get(1).budget());

        String botScript = BotPlanLibrary.planSource(BotDifficulty.NORMAL);
        for (RoomViewResponse snapshot : seat0.receivedStates()) {
            assertTrue(snapshot.players().get(1).bot());
            String json = objectMapper.writeValueAsString(snapshot);
            assertFalse(json.contains(botScript), "Bot script leaked in STOMP snapshot");
            assertFalse(json.contains("Normal bot"), "Bot script comment leaked in STOMP snapshot");
            assertFalse(json.contains("steps = steps + 1"), "Bot script body leaked in STOMP snapshot");
        }
    }

    @Test
    void twoPlayerOnlineEnforcesPlanPrivacyAndFogOfWarOverStomp() throws Exception {
        GameConfig config = new GameConfig(10, 10, 30, 60, 10_000, 100, 100, 1_000_000, 5, true, 10_000);
        CreateRoomResponse created = createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "Alice", null, config, true));
        assertEquals(TurnPhase.LOBBY, created.phase());

        SeatStompConnection seat0 = connectAndSubscribe(created.roomId(), created.seatToken(), false);
        seat0.awaitState(v -> v.phase() == TurnPhase.LOBBY, Duration.ofSeconds(5));

        JoinRoomResponse joined = joinRoom(created.roomId(), "Bob");
        assertEquals(1, joined.seatIndex());
        assertEquals(TurnPhase.INIT_PLANNING, joined.phase());

        seat0.awaitState(v -> v.phase() == TurnPhase.INIT_PLANNING, Duration.ofSeconds(5));
        SeatStompConnection seat1 = connectAndSubscribe(created.roomId(), joined.seatToken(), false);
        seat1.awaitState(v -> v.phase() == TurnPhase.INIT_PLANNING && v.viewerSeat() == 1, Duration.ofSeconds(5));

        String secretPlan0 = "secretVar0 = 9111911\ninvest 20\ndone";
        String secretPlan1 = "secretVar1 = 9222922\ninvest 30\ndone";
        seat0.send("/app/rooms/" + created.roomId() + "/plan", new PlanSubmitRequest(secretPlan0));
        seat1.send("/app/rooms/" + created.roomId() + "/plan", new PlanSubmitRequest(secretPlan1));

        RoomViewResponse revSeat0 = seat0.awaitState(
                v -> v.phase() == TurnPhase.REVISION && v.realTurn() == 1,
                Duration.ofSeconds(5));
        RoomViewResponse revSeat1 = seat1.awaitState(
                v -> v.phase() == TurnPhase.REVISION && v.realTurn() == 1,
                Duration.ofSeconds(5));
        assertEquals(secretPlan0, revSeat0.myPlan());
        assertEquals(secretPlan1, revSeat1.myPlan());

        seat0.send("/app/rooms/" + created.roomId() + "/playback", new PlaybackRequest(false, PlaybackSpeed.INSTANT));
        seat0.send("/app/rooms/" + created.roomId() + "/turn/execute", "");

        seat1.awaitState(
                v -> v.phase() == TurnPhase.REVISION && v.realTurn() == 1 && v.activeSeatIndex() == 1,
                Duration.ofSeconds(5));
        seat1.send("/app/rooms/" + created.roomId() + "/turn/execute", "");

        RoomViewResponse turn2Seat0 = seat0.awaitState(
                v -> v.phase() == TurnPhase.REVISION && v.realTurn() == 2 && v.activeSeatIndex() == 0,
                Duration.ofSeconds(5));
        RoomViewResponse turn2Seat1 = seat1.awaitState(
                v -> v.phase() == TurnPhase.REVISION && v.realTurn() == 2 && v.activeSeatIndex() == 0,
                Duration.ofSeconds(5));

        for (RoomViewResponse snapshot : seat0.receivedStates()) {
            String json = objectMapper.writeValueAsString(snapshot);
            assertFalse(json.contains("secretVar1"), "Seat 0 received Seat 1's secret script");
            assertFalse(json.contains("9222922"), "Seat 0 received Seat 1's secret constant");
            assertFalse(json.contains(joined.seatToken()), "Seat 0 received Seat 1's token");
        }
        for (RoomViewResponse snapshot : seat1.receivedStates()) {
            String json = objectMapper.writeValueAsString(snapshot);
            assertFalse(json.contains("secretVar0"), "Seat 1 received Seat 0's secret script");
            assertFalse(json.contains("9111911"), "Seat 1 received Seat 0's secret constant");
            assertFalse(json.contains(created.seatToken()), "Seat 1 received Seat 0's token");
        }

        assertFogProjectionHidesOpponent(turn2Seat0, 1);
        assertFogProjectionHidesOpponent(turn2Seat1, 0);
    }

    @Test
    void securityIsolationRejectsInvalidTokensAndCrossRoomFrames() throws Exception {
        CreateRoomResponse roomA = createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "Alice", null, GameConfig.defaults(true), true));
        CreateRoomResponse roomB = createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Eve", BotDifficulty.EASY, GameConfig.defaults(true), true));

        // REST rejects missing, invalid, and cross-room X-Seat-Token
        restClient().get()
                .uri("/api/rooms/{roomId}", roomA.roomId())
                .exchange()
                .expectStatus().isForbidden()
                .expectBody(ApiErrorResponse.class);

        getRoomWithTokenExpectForbidden(roomA.roomId(), "invalid-seat-token");
        getRoomWithTokenExpectForbidden(roomA.roomId(), roomB.seatToken());

        // STOMP CONNECT rejects missing or invalid X-Seat-Token
        assertThrows(ExecutionException.class, () -> connectRaw(null).get(5, TimeUnit.SECONDS));
        assertThrows(ExecutionException.class, () -> connectRaw("invalid-seat-token").get(5, TimeUnit.SECONDS));

        // Connected Seat 0 of Room A cannot SEND plans to Room B
        SeatStompConnection roomASeat0 = connectAndSubscribe(roomA.roomId(), roomA.seatToken(), false);
        roomASeat0.awaitState(v -> v.phase() == TurnPhase.LOBBY, Duration.ofSeconds(5));
        roomASeat0.send("/app/rooms/" + roomB.roomId() + "/plan", new PlanSubmitRequest("done"));
        Throwable sendViolation = roomASeat0.awaitErrorOrDisconnect(Duration.ofSeconds(5));
        assertNotNull(sendViolation);

        // Connected Seat 0 of Room A cannot SUBSCRIBE to Room B topics
        SeatStompConnection roomASeat0SecondConn = connectAndSubscribe(roomA.roomId(), roomA.seatToken(), false);
        roomASeat0SecondConn.awaitState(v -> v.phase() == TurnPhase.LOBBY, Duration.ofSeconds(5));
        roomASeat0SecondConn.subscribeTopic("/topic/rooms/" + roomB.roomId() + "/events");
        Throwable subscribeViolation = roomASeat0SecondConn.awaitErrorOrDisconnect(Duration.ofSeconds(5));
        assertNotNull(subscribeViolation);

        // Verify Room B remained completely untouched
        RoomViewResponse roomBView = getRoomView(roomB.roomId(), roomB.seatToken());
        assertNotNull(roomBView);
        assertEquals(TurnPhase.INIT_PLANNING, roomBView.phase());
        assertEquals("", roomBView.myPlan());
    }

    @Test
    void syntaxValidationDiagnosticsOverRestAndStompLeaveStateUnchanged() throws Exception {
        String malformedScript = "x = 1\nmove north";
        SyntaxCheckResponse restValidation = restClient().post()
                .uri("/api/plans/validate")
                .contentType(MediaType.APPLICATION_JSON)
                .body(new SyntaxCheckRequest(malformedScript))
                .exchange()
                .expectStatus().isOk()
                .expectBody(SyntaxCheckResponse.class)
                .returnResult()
                .getResponseBody();
        assertNotNull(restValidation);
        assertFalse(restValidation.valid());
        assertEquals(1, restValidation.diagnostics().size());
        assertEquals(2, restValidation.diagnostics().get(0).line());
        assertEquals(6, restValidation.diagnostics().get(0).column());
        assertTrue(restValidation.diagnostics().get(0).message().contains("direction"));

        CreateRoomResponse created = createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Alice", BotDifficulty.EASY, GameConfig.defaults(true), true));
        SeatStompConnection seat0 = connectAndSubscribe(created.roomId(), created.seatToken(), true);
        seat0.awaitState(v -> v.phase() == TurnPhase.INIT_PLANNING, Duration.ofSeconds(5));

        String validPlan = "invest 10\ndone";
        seat0.send("/app/rooms/" + created.roomId() + "/plan", new PlanSubmitRequest(validPlan));
        RoomViewResponse revView = seat0.awaitState(
                v -> v.phase() == TurnPhase.REVISION && v.realTurn() == 1,
                Duration.ofSeconds(5));
        assertEquals(validPlan, revView.myPlan());
        assertEquals(10_000, revView.players().get(0).budget());

        seat0.send("/app/rooms/" + created.roomId() + "/plan", new PlanSubmitRequest(malformedScript));
        JsonNode errPayload = seat0.awaitErrorPayload(Duration.ofSeconds(5));
        SyntaxCheckResponse wsDiagnostics = objectMapper.treeToValue(errPayload, SyntaxCheckResponse.class);
        assertFalse(wsDiagnostics.valid());
        assertEquals(1, wsDiagnostics.diagnostics().size());
        assertEquals(2, wsDiagnostics.diagnostics().get(0).line());
        assertEquals(6, wsDiagnostics.diagnostics().get(0).column());
        assertTrue(wsDiagnostics.diagnostics().get(0).message().contains("direction"));

        // Re-sync and verify room phase, saved plan, and budget were not mutated
        seat0.send("/app/rooms/" + created.roomId() + "/sync", "");
        RoomViewResponse afterErrorSync = seat0.awaitState(v -> v.phase() == TurnPhase.REVISION, Duration.ofSeconds(5));
        assertEquals(1, afterErrorSync.realTurn());
        assertEquals(validPlan, afterErrorSync.myPlan());
        assertEquals(10_000, afterErrorSync.players().get(0).budget());
    }

    @Test
    void timedRoomAutoSubmitsFallbackPlanAndAutoExecutesWithoutDeadlock() throws Exception {
        GameConfig timedConfig = new GameConfig(6, 6, 1, 1, 10_000, 100, 100, 1_000_000, 5, false, 10_000);
        CreateRoomResponse created = createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "Alice", null, timedConfig, false));

        // Connect and subscribe in LOBBY before the 1-second timer starts on join
        SeatStompConnection seat0 = connectAndSubscribe(created.roomId(), created.seatToken(), false);
        RoomViewResponse lobbyView = seat0.awaitState(v -> v.phase() == TurnPhase.LOBBY, Duration.ofSeconds(5));
        assertFalse(lobbyView.unlimitedTimers());
        assertNull(lobbyView.phaseDeadlineEpochMs());

        joinRoom(created.roomId(), "Bob");
        RoomViewResponse initPlanningView = seat0.awaitState(
                v -> v.phase() == TurnPhase.INIT_PLANNING && v.phaseDeadlineEpochMs() != null,
                Duration.ofSeconds(5));
        assertEquals("", initPlanningView.myPlan());

        // Neither player submits: 1s INIT_PLANNING timer auto-fills fallback plan "done"
        RoomViewResponse turn1Revision = seat0.awaitState(
                v -> v.phase() == TurnPhase.REVISION && v.realTurn() == 1 && v.activeSeatIndex() == 0,
                Duration.ofSeconds(5));
        assertEquals("done", turn1Revision.myPlan());
        assertTrue(turn1Revision.players().get(0).submittedInitialPlan());
        assertTrue(turn1Revision.players().get(1).submittedInitialPlan());
        assertNotNull(turn1Revision.phaseDeadlineEpochMs());

        // Neither player clicks execute: 1s REVISION timers auto-execute Seat 0 then Seat 1 into Turn 2
        RoomViewResponse turn2Revision = seat0.awaitState(
                v -> v.phase() == TurnPhase.REVISION && v.realTurn() == 2 && v.activeSeatIndex() == 0,
                Duration.ofSeconds(8));
        assertEquals(2, turn2Revision.realTurn());
        assertTrue(seat0.receivedStates().stream().anyMatch(v -> v.phase() == TurnPhase.EXECUTING));
        assertTrue(seat0.receivedStates().stream().anyMatch(v -> v.activeSeatIndex() == 1));
    }

    @Test
    void twoPlayerOnlineRejectsUnauthorizedSeatPlaybackChangesOverStomp() throws Exception {
        GameConfig config = new GameConfig(8, 8, 30, 60, 10_000, 100, 100, 1_000_000, 5, true, 10_000);
        CreateRoomResponse created = createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "Alice", null, config, true));
        SeatStompConnection seat0 = connectAndSubscribe(created.roomId(), created.seatToken(), true);
        seat0.awaitState(v -> v.phase() == TurnPhase.LOBBY, Duration.ofSeconds(5));

        JoinRoomResponse joined = joinRoom(created.roomId(), "Bob");
        SeatStompConnection seat1 = connectAndSubscribe(created.roomId(), joined.seatToken(), true);
        seat1.awaitState(v -> v.phase() == TurnPhase.INIT_PLANNING && v.viewerSeat() == 1, Duration.ofSeconds(5));

        seat0.send("/app/rooms/" + created.roomId() + "/plan",
                new PlanSubmitRequest("invest 5\ninvest 5\ninvest 5\ninvest 5\ndone"));
        seat1.send("/app/rooms/" + created.roomId() + "/plan", new PlanSubmitRequest("done"));

        seat0.awaitState(v -> v.phase() == TurnPhase.REVISION && v.activeSeatIndex() == 0, Duration.ofSeconds(5));
        seat0.send("/app/rooms/" + created.roomId() + "/turn/execute", "");
        seat0.awaitState(v -> v.phase() == TurnPhase.EXECUTING && v.activeSeatIndex() == 0, Duration.ofSeconds(5));

        // Seat 1 attempts to pause/change speed during Seat 0's EXECUTING turn -> rejected via /user/queue/errors
        seat1.send("/app/rooms/" + created.roomId() + "/playback", new PlaybackRequest(true, PlaybackSpeed.X4));
        JsonNode errNode = seat1.awaitErrorPayload(Duration.ofSeconds(5));
        ApiErrorResponse error = objectMapper.treeToValue(errNode, ApiErrorResponse.class);
        assertEquals(409, error.status());
        assertEquals("ILLEGAL_ROOM_STATE", error.error());

        // Active Seat 0 CAN pause and change speed
        seat0.send("/app/rooms/" + created.roomId() + "/playback", new PlaybackRequest(true, PlaybackSpeed.X4));
        RoomViewResponse pausedView = seat0.awaitState(
                v -> v.paused() && v.speed() == PlaybackSpeed.X4, Duration.ofSeconds(5));
        assertTrue(pausedView.paused());
        assertEquals(PlaybackSpeed.X4, pausedView.speed());
    }

    @Test
    void thirtyByThirtyRoomDeliversFullSnapshotAndLargePlanOverStomp() throws Exception {
        GameConfig largeConfig = new GameConfig(30, 30, 30, 60, 10_000, 100, 100, 1_000_000, 5, true, 10_000);
        CreateRoomResponse created = createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Alice", BotDifficulty.EASY, largeConfig, true));

        SeatStompConnection seat0 = connectAndSubscribe(created.roomId(), created.seatToken(), true);
        RoomViewResponse initial = seat0.awaitState(v -> v.phase() == TurnPhase.INIT_PLANNING, Duration.ofSeconds(5));
        assertEquals(30, initial.rows());
        assertEquals(30, initial.cols());
        assertEquals(900, initial.tiles().size());

        // Also verify a large Construction Plan (> 16 KB STOMP frame, within 32 KB script cap) + 900-tile snapshot round-trips cleanly
        String largePlan = "# padding\n".repeat(2_000) + "done";
        assertTrue(largePlan.length() > 16_384);
        seat0.send("/app/rooms/" + created.roomId() + "/plan", new PlanSubmitRequest(largePlan));
        RoomViewResponse revision = seat0.awaitState(v -> v.phase() == TurnPhase.REVISION, Duration.ofSeconds(5));
        assertEquals(900, revision.tiles().size());
        assertEquals(largePlan, revision.myPlan());
    }

    @Test
    void twoPlayerFogSpectatorResignAndRematchOverStomp() throws Exception {
        GameConfig fogConfig = new GameConfig(10, 10, 30, 60, 10_000, 100, 100, 1_000_000, 5, true, 10_000, 6, 100, false, true, 0);
        CreateRoomResponse created = createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "Alpha", null, fogConfig, true, true));
        JoinRoomResponse joined = joinRoom(created.roomId(), "Beta");

        var specRes = restClient().post()
                .uri("/api/rooms/" + created.roomId() + "/spectate")
                .contentType(MediaType.APPLICATION_JSON)
                .body("{\"viewerName\":\"Watcher\"}")
                .exchange()
                .expectStatus().isOk()
                .expectBody(com.hexscript.api.dto.SpectateRoomResponse.class)
                .returnResult()
                .getResponseBody();
        assertNotNull(specRes);

        SeatStompConnection seat0 = connectAndSubscribe(created.roomId(), created.seatToken(), true);
        SeatStompConnection seat1 = connectAndSubscribe(created.roomId(), joined.seatToken(), true);
        SeatStompConnection spectator = connectAndSubscribe(created.roomId(), specRes.spectatorToken(), true);

        seat0.send("/app/rooms/" + created.roomId() + "/plan", new PlanSubmitRequest("invest 50\ndone"));
        seat1.send("/app/rooms/" + created.roomId() + "/plan", new PlanSubmitRequest("done"));
        seat0.awaitState(v -> v.phase() == TurnPhase.REVISION, Duration.ofSeconds(5));
        seat0.send("/app/rooms/" + created.roomId() + "/turn/execute", "{}");

        // Opted-in spectator in 2P Fog match sees open-observer telemetry while Seat 1 sees HIDDEN events
        RoomViewResponse specActive = spectator.awaitState(
                v -> v.recentEvents().stream().anyMatch(e -> !e.redacted() && "INVEST".equals(e.type())),
                Duration.ofSeconds(5)
        );
        assertNotNull(specActive.players().get(0).ownedRegionCount());
        assertNotNull(specActive.players().get(1).ownedRegionCount());

        RoomViewResponse seat1Active = seat1.awaitState(
                v -> v.recentEvents().stream().anyMatch(e -> e.redacted() && "HIDDEN".equals(e.type())),
                Duration.ofSeconds(5)
        );
        assertNull(seat1Active.players().get(0).ownedRegionCount());
        assertNotNull(seat1Active.players().get(1).ownedRegionCount());

        // Seat 1 resigns via REST -> GAME_OVER with winReason SURRENDER
        restClient().post()
                .uri("/api/rooms/" + created.roomId() + "/resign")
                .header("X-Seat-Token", joined.seatToken())
                .exchange()
                .expectStatus().isOk();

        RoomViewResponse gameOver0 = seat0.awaitState(v -> v.phase() == TurnPhase.GAME_OVER, Duration.ofSeconds(5));
        assertEquals("SURRENDER", gameOver0.winReason());
        assertEquals(0, gameOver0.winnerSeat());

        // Both players request rematch -> INIT_PLANNING
        restClient().post()
                .uri("/api/rooms/" + created.roomId() + "/rematch")
                .header("X-Seat-Token", created.seatToken())
                .exchange()
                .expectStatus().isOk();
        restClient().post()
                .uri("/api/rooms/" + created.roomId() + "/rematch")
                .header("X-Seat-Token", joined.seatToken())
                .exchange()
                .expectStatus().isOk();

        RoomViewResponse rematchView = seat1.awaitState(v -> v.phase() == TurnPhase.INIT_PLANNING, Duration.ofSeconds(5));
        assertNull(rematchView.winnerSeat());
    }

    private RestTestClient restClient() {
        if (cachedRestClient == null || cachedRestClientPort != port) {
            cachedRestClient = RestTestClient.bindToServer()
                    .baseUrl("http://localhost:" + port)
                    .build();
            cachedRestClientPort = port;
        }
        return cachedRestClient;
    }

    private CreateRoomResponse createRoom(CreateRoomRequest request) {
        CreateRoomResponse body = restClient().post()
                .uri("/api/rooms")
                .contentType(MediaType.APPLICATION_JSON)
                .body(request)
                .exchange()
                .expectStatus().isCreated()
                .expectBody(CreateRoomResponse.class)
                .returnResult()
                .getResponseBody();
        assertNotNull(body);
        return body;
    }

    private JoinRoomResponse joinRoom(String roomId, String playerName) {
        JoinRoomResponse body = restClient().post()
                .uri("/api/rooms/{roomId}/join", roomId)
                .contentType(MediaType.APPLICATION_JSON)
                .body(new JoinRoomRequest(playerName))
                .exchange()
                .expectStatus().isOk()
                .expectBody(JoinRoomResponse.class)
                .returnResult()
                .getResponseBody();
        assertNotNull(body);
        return body;
    }

    private void getRoomWithTokenExpectForbidden(String roomId, String seatToken) {
        restClient().get()
                .uri("/api/rooms/{roomId}", roomId)
                .header("X-Seat-Token", seatToken)
                .exchange()
                .expectStatus().isForbidden()
                .expectBody(ApiErrorResponse.class);
    }

    private RoomViewResponse getRoomView(String roomId, String seatToken) {
        return restClient().get()
                .uri("/api/rooms/{roomId}", roomId)
                .header("X-Seat-Token", seatToken)
                .exchange()
                .expectStatus().isOk()
                .expectBody(RoomViewResponse.class)
                .returnResult()
                .getResponseBody();
    }

    private WebSocketStompClient createStompClient() {
        WebSocketContainer container = ContainerProvider.getWebSocketContainer();
        container.setDefaultMaxTextMessageBufferSize(256 * 1024);
        container.setDefaultMaxBinaryMessageBufferSize(256 * 1024);
        WebSocketStompClient client = new WebSocketStompClient(new StandardWebSocketClient(container));
        client.setInboundMessageSizeLimit(256 * 1024);
        client.setMessageConverter(new JacksonJsonMessageConverter(objectMapper));
        activeClients.add(client);
        return client;
    }

    private CompletableFuture<StompSession> connectRaw(String seatToken) {
        WebSocketStompClient client = createStompClient();

        StompHeaders connectHeaders = new StompHeaders();
        if (seatToken != null) {
            connectHeaders.add("X-Seat-Token", seatToken);
        }
        return client.connectAsync(
                "ws://localhost:" + port + "/ws",
                (WebSocketHttpHeaders) null,
                connectHeaders,
                new StompSessionHandlerAdapter() {
                });
    }

    private SeatStompConnection connectAndSubscribe(String roomId, String seatToken, boolean subscribeErrors)
            throws Exception {
        WebSocketStompClient client = createStompClient();

        BlockingQueue<RoomViewResponse> stateQueue = new LinkedBlockingQueue<>();
        BlockingQueue<JsonNode> errorQueue = new LinkedBlockingQueue<>();
        List<RoomViewResponse> history = new CopyOnWriteArrayList<>();
        CompletableFuture<Throwable> errorOrDisconnect = new CompletableFuture<>();

        StompSessionHandlerAdapter handler = new StompSessionHandlerAdapter() {
            @Override
            public void handleException(
                    StompSession session,
                    StompCommand command,
                    StompHeaders headers,
                    byte[] payload,
                    Throwable exception
            ) {
                errorOrDisconnect.complete(exception);
            }

            @Override
            public void handleTransportError(StompSession session, Throwable exception) {
                errorOrDisconnect.complete(exception);
            }
        };

        StompHeaders connectHeaders = new StompHeaders();
        connectHeaders.add("X-Seat-Token", seatToken);

        StompSession session = client.connectAsync(
                        "ws://localhost:" + port + "/ws",
                        (WebSocketHttpHeaders) null,
                        connectHeaders,
                        handler)
                .get(5, TimeUnit.SECONDS);
        activeSessions.add(session);

        if (subscribeErrors) {
            session.subscribe("/user/queue/errors", new StompFrameHandler() {
                @Override
                public Type getPayloadType(StompHeaders headers) {
                    return JsonNode.class;
                }

                @Override
                public void handleFrame(StompHeaders headers, Object payload) {
                    if (payload instanceof JsonNode node) {
                        errorQueue.offer(node);
                    }
                }
            });
        }

        final RoomViewResponse[] lastSnapshotRef = new RoomViewResponse[1];
        session.subscribe("/user/queue/state", new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return JsonNode.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                if (!(payload instanceof JsonNode node)) {
                    return;
                }
                try {
                    RoomViewResponse resolved;
                    if ("DELTA".equals(node.path("kind").asString())) {
                        com.hexscript.api.dto.RoomDeltaMessage delta =
                                objectMapper.treeToValue(node, com.hexscript.api.dto.RoomDeltaMessage.class);
                        RoomViewResponse base = lastSnapshotRef[0];
                        if (base == null) {
                            return;
                        }
                        resolved = mergeDelta(base, delta);
                    } else {
                        resolved = objectMapper.treeToValue(node, RoomViewResponse.class);
                    }
                    lastSnapshotRef[0] = resolved;
                    history.add(resolved);
                    stateQueue.offer(resolved);
                } catch (Exception ex) {
                    errorOrDisconnect.complete(ex);
                }
            }
        });

        SeatStompConnection connection = new SeatStompConnection(
                session, stateQueue, errorQueue, history, errorOrDisconnect);
        connection.confirmStateSubscription(roomId);
        return connection;
    }

    private static void assertFogProjectionHidesOpponent(RoomViewResponse view, int opponentSeat) {
        assertNotNull(view.players().get(view.viewerSeat()).budget());
        PlayerSummaryView opponent = view.players().get(opponentSeat);
        assertNull(opponent.budget());
        assertNull(opponent.ownedRegionCount());
        assertNull(opponent.cityCenterRow());
        assertNull(opponent.cityCenterCol());
        assertNull(opponent.crewRow());
        assertNull(opponent.crewCol());

        long fogTiles = view.tiles().stream()
                .filter(t -> "FOG".equals(t.visibility()))
                .peek(t -> {
                    assertNull(t.ownerSeat());
                    assertEquals("HIDDEN", t.type());
                    assertNull(t.deposit());
                })
                .count();
        assertTrue(fogTiles > 0, "Expected distant un-scouted tiles to remain in FOG");

        long visibleOpponentTiles = view.tiles().stream()
                .filter(t -> Integer.valueOf(opponentSeat).equals(t.ownerSeat()))
                .count();
        assertEquals(0, visibleOpponentTiles, "Distant opponent tiles must not be revealed outside vision");

        List<TurnEventView> opponentHiddenEvents = view.recentEvents().stream()
                .filter(e -> e.seatIndex() == opponentSeat && "HIDDEN".equals(e.type()))
                .toList();
        assertFalse(opponentHiddenEvents.isEmpty());
        for (TurnEventView event : opponentHiddenEvents) {
            assertTrue(event.redacted());
            assertNull(event.row());
            assertNull(event.col());
        }
    }

    private static final class SeatStompConnection {
        private final StompSession session;
        private final BlockingQueue<RoomViewResponse> stateQueue;
        private final BlockingQueue<JsonNode> errorQueue;
        private final List<RoomViewResponse> history;
        private final CompletableFuture<Throwable> errorOrDisconnect;

        private SeatStompConnection(
                StompSession session,
                BlockingQueue<RoomViewResponse> stateQueue,
                BlockingQueue<JsonNode> errorQueue,
                List<RoomViewResponse> history,
                CompletableFuture<Throwable> errorOrDisconnect
        ) {
            this.session = session;
            this.stateQueue = stateQueue;
            this.errorQueue = errorQueue;
            this.history = history;
            this.errorOrDisconnect = errorOrDisconnect;
        }

        void confirmStateSubscription(String roomId) throws InterruptedException {
            for (int attempt = 0; attempt < 6; attempt++) {
                if (errorOrDisconnect.isDone()) {
                    fail("STOMP connection closed/errored during subscription confirm: " + errorOrDisconnect.getNow(null));
                }
                session.send("/app/rooms/" + roomId + "/sync", "");
                RoomViewResponse snapshot = stateQueue.poll(300, TimeUnit.MILLISECONDS);
                if (snapshot != null) {
                    stateQueue.offer(snapshot);
                    return;
                }
            }
            fail("Timed out confirming /user/queue/state STOMP subscription for room " + roomId
                    + "; error=" + errorOrDisconnect.getNow(null));
        }

        void send(String destination, Object payload) {
            session.send(destination, payload);
        }

        void subscribeTopic(String destination) {
            session.subscribe(destination, new StompFrameHandler() {
                @Override
                public Type getPayloadType(StompHeaders headers) {
                    return String.class;
                }

                @Override
                public void handleFrame(StompHeaders headers, Object payload) {
                    // Not expected for unauthorized room topics.
                }
            });
        }

        RoomViewResponse awaitState(Predicate<RoomViewResponse> predicate, Duration timeout)
                throws InterruptedException {
            long deadlineNanos = System.nanoTime() + timeout.toNanos();
            while (true) {
                long remainingNanos = deadlineNanos - System.nanoTime();
                if (remainingNanos <= 0) {
                    fail("Timed out waiting for matching RoomViewResponse after " + timeout
                            + "; history=" + summarizeHistory());
                }
                RoomViewResponse view = stateQueue.poll(remainingNanos, TimeUnit.NANOSECONDS);
                if (view == null) {
                    fail("Timed out waiting for matching RoomViewResponse after " + timeout
                            + "; history=" + summarizeHistory());
                }
                if (predicate.test(view)) {
                    return view;
                }
            }
        }

        JsonNode awaitErrorPayload(Duration timeout) throws InterruptedException {
            JsonNode payload = errorQueue.poll(timeout.toMillis(), TimeUnit.MILLISECONDS);
            assertNotNull(payload, "Expected STOMP error payload on /user/queue/errors within " + timeout);
            return payload;
        }

        Throwable awaitErrorOrDisconnect(Duration timeout) throws Exception {
            return errorOrDisconnect.get(timeout.toMillis(), TimeUnit.MILLISECONDS);
        }

        List<RoomViewResponse> receivedStates() {
            return List.copyOf(history);
        }

        private List<String> summarizeHistory() {
            return history.stream()
                    .map(v -> v.phase() + "(turn=" + v.realTurn() + ",seat=" + v.activeSeatIndex() + ")")
                    .toList();
        }
    }

    private static RoomViewResponse mergeDelta(RoomViewResponse base, com.hexscript.api.dto.RoomDeltaMessage delta) {
        java.util.Map<String, TileView> tileMap = new java.util.LinkedHashMap<>(base.tiles().size());
        for (TileView t : base.tiles()) {
            tileMap.put(t.row() + "," + t.col(), t);
        }
        for (TileView changed : delta.changedTiles()) {
            tileMap.put(changed.row() + "," + changed.col(), changed);
        }
        List<TurnEventView> mergedEvents = new ArrayList<>(base.recentEvents());
        mergedEvents.addAll(delta.appendedEvents());
        if (mergedEvents.size() > 100) {
            mergedEvents = mergedEvents.subList(mergedEvents.size() - 100, mergedEvents.size());
        }
        return new RoomViewResponse(
                base.roomId(),
                base.mode(),
                delta.phase(),
                base.viewerSeat(),
                delta.realTurn(),
                delta.totalTurn(),
                delta.activeSeatIndex(),
                delta.winnerSeat(),
                delta.paused(),
                delta.speed(),
                base.unlimitedTimers(),
                delta.phaseDeadlineEpochMs(),
                base.rows(),
                base.cols(),
                base.config(),
                base.myPlan(),
                delta.players(),
                List.copyOf(tileMap.values()),
                mergedEvents,
                delta.myVariables(),
                delta.currentExecutingLine(),
                "SNAPSHOT",
                delta.stateSeq(),
                delta.postMatchStats() != null ? delta.postMatchStats() : base.postMatchStats(),
                delta.revealedPlans() != null ? delta.revealedPlans() : base.revealedPlans(),
                delta.allowSpectators(),
                delta.spectatorCount(),
                delta.forfeitedByDisconnect(),
                delta.canContinueVsBot(),
                delta.evictionDeadlineEpochMs(),
                delta.evictionReason(),
                delta.serverNowEpochMs(),
                delta.rematchReady() != null ? delta.rematchReady() : base.rematchReady(),
                delta.winReason() != null ? delta.winReason() : base.winReason(),
                delta.territoryControlStreak() != null ? delta.territoryControlStreak() : base.territoryControlStreak()
        );
    }
}
