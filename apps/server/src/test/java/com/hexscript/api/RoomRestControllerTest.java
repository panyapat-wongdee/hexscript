package com.hexscript.api;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.hexscript.api.dto.CreateRoomRequest;
import com.hexscript.api.dto.CreateRoomResponse;
import com.hexscript.api.dto.JoinRoomRequest;
import com.hexscript.api.dto.JoinRoomResponse;
import com.hexscript.api.dto.SyntaxCheckRequest;
import com.hexscript.bot.BotDifficulty;
import com.hexscript.engine.GameConfig;
import com.hexscript.room.GameMode;
import com.hexscript.room.GameSession;
import com.hexscript.room.RoomBroadcaster;
import com.hexscript.room.RoomManager;
import com.hexscript.room.ServerShutdownNotifier;
import com.hexscript.room.TurnPhase;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
class RoomRestControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private RoomManager roomManager;

    @MockitoSpyBean
    private RoomBroadcaster broadcaster;

    @Autowired
    private ServerShutdownNotifier shutdownNotifier;

    @BeforeEach
    void clearRooms() {
        roomManager.evictIdleRooms(Long.MAX_VALUE);
    }

    @Test
    void createJoinAndFetchRoomEnforcesAuthPrivacyAndBroadcastsJoinTransition() throws Exception {
        CreateRoomRequest createReq = new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE,
                "Alice",
                null,
                GameConfig.defaults(true),
                true
        );

        MvcResult createResult = mockMvc.perform(post("/api/rooms")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(createReq)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.seatIndex", is(0)))
                .andExpect(jsonPath("$.mode", is("TWO_PLAYER_ONLINE")))
                .andExpect(jsonPath("$.phase", is("LOBBY")))
                .andReturn();

        CreateRoomResponse created = objectMapper.readValue(
                createResult.getResponse().getContentAsString(), CreateRoomResponse.class);
        assertNotNull(created.roomId());
        assertNotNull(created.seatToken());

        // Seat 1 joins -> 200 OK, INIT_PLANNING, and triggers RoomBroadcaster
        MvcResult joinResult = mockMvc.perform(post("/api/rooms/" + created.roomId() + "/join")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new JoinRoomRequest("Bob"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.roomId", is(created.roomId())))
                .andExpect(jsonPath("$.seatIndex", is(1)))
                .andExpect(jsonPath("$.phase", is("INIT_PLANNING")))
                .andReturn();

        JoinRoomResponse joined = objectMapper.readValue(
                joinResult.getResponse().getContentAsString(), JoinRoomResponse.class);

        verify(broadcaster, atLeastOnce()).broadcastRoomState(
                argThat((GameSession s) -> s.roomId().equals(created.roomId()) && s.phase() == TurnPhase.INIT_PLANNING));

        // 3rd join rejected with 409
        mockMvc.perform(post("/api/rooms/" + created.roomId() + "/join")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new JoinRoomRequest("Charlie"))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.status", is(409)));

        // Submit distinct secret plans directly on session, then inspect GET /api/rooms/{roomId}
        GameSession session = roomManager.findSession(created.roomId()).orElseThrow();
        session.submitPlan(0, "secretZero = 111\ndone", System.currentTimeMillis());
        session.submitPlan(1, "secretOne = 222\ndone", System.currentTimeMillis());

        String seat0Body = mockMvc.perform(get("/api/rooms/" + created.roomId())
                        .header("X-Seat-Token", created.seatToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.viewerSeat", is(0)))
                .andExpect(jsonPath("$.myPlan", is("secretZero = 111\ndone")))
                .andExpect(jsonPath("$.players[0].budget").isNumber())
                .andExpect(jsonPath("$.players[1].budget", nullValue()))
                .andReturn()
                .getResponse()
                .getContentAsString();
        assertFalse(seat0Body.contains("secretOne"));
        assertFalse(seat0Body.contains(joined.seatToken()));

        JsonNode seat1Json = objectMapper.readTree(mockMvc.perform(get("/api/rooms/" + created.roomId())
                        .header("X-Seat-Token", joined.seatToken()))
                .andExpect(status().isOk())
                .andReturn()
                .getResponse()
                .getContentAsString());
        assertEquals(1, seat1Json.get("viewerSeat").asInt());
        assertEquals("secretOne = 222\ndone", seat1Json.get("myPlan").asString());
        assertFalse(seat1Json.get("players").get(0).hasNonNull("budget"));
        assertFalse(seat1Json.get("players").get(1).get("budget").isNull());
    }

    @Test
    void handlesMissingTokenBadTokenUnknownRoomBotJoinConflictAndMalformedRequestsCleanly() throws Exception {
        CreateRoomResponse botRoom = objectMapper.readValue(
                mockMvc.perform(post("/api/rooms")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(objectMapper.writeValueAsString(new CreateRoomRequest(
                                        GameMode.ONE_PLAYER_BOT, "Solo", BotDifficulty.HARD, null, true))))
                        .andExpect(status().isCreated())
                        .andExpect(jsonPath("$.phase", is("INIT_PLANNING")))
                        .andReturn()
                        .getResponse()
                        .getContentAsString(),
                CreateRoomResponse.class);

        CreateRoomResponse otherRoom = objectMapper.readValue(
                mockMvc.perform(post("/api/rooms")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{}"))
                        .andExpect(status().isCreated())
                        .andReturn()
                        .getResponse()
                        .getContentAsString(),
                CreateRoomResponse.class);

        // Missing or blank X-Seat-Token -> 403 (never 500)
        mockMvc.perform(get("/api/rooms/" + botRoom.roomId()))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.status", is(403)));

        mockMvc.perform(get("/api/rooms/" + botRoom.roomId())
                        .header("X-Seat-Token", "   "))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.status", is(403)));

        // Invalid or cross-room token -> 403
        mockMvc.perform(get("/api/rooms/" + botRoom.roomId())
                        .header("X-Seat-Token", "bad-token"))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/rooms/" + botRoom.roomId())
                        .header("X-Seat-Token", otherRoom.seatToken()))
                .andExpect(status().isForbidden());

        // Unknown room -> 404
        mockMvc.perform(get("/api/rooms/NOPE99")
                        .header("X-Seat-Token", botRoom.seatToken()))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.status", is(404)));

        // Joining 1P_BOT room -> 409
        mockMvc.perform(post("/api/rooms/" + botRoom.roomId() + "/join"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.status", is(409)));

        // Joining unknown room -> 404
        mockMvc.perform(post("/api/rooms/NOPE99/join"))
                .andExpect(status().isNotFound());

        // Malformed JSON -> 400
        mockMvc.perform(post("/api/rooms")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{invalid-json"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status", is(400)));

        // Invalid GameConfig bounds (rows = 99) -> 400
        mockMvc.perform(post("/api/rooms")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "mode": "ONE_PLAYER_BOT",
                                  "config": {
                                    "rows": 99, "cols": 15,
                                    "initPlanSeconds": 300, "planRevSeconds": 1800,
                                    "initBudget": 10000, "initCenterDeposit": 100,
                                    "revCost": 100, "maxDeposit": 1000000,
                                    "interestPct": 5, "unlimitedTimers": true,
                                    "maxStatementsPerTurn": 10000
                                  }
                                }
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status", is(400)));

        // Impossible minSpawnDistance on 4x4 (> maxCornerDistance 5) -> 400
        mockMvc.perform(post("/api/rooms")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "mode": "ONE_PLAYER_BOT",
                                  "config": {
                                    "rows": 4, "cols": 4,
                                    "initPlanSeconds": 300, "planRevSeconds": 1800,
                                    "initBudget": 10000, "initCenterDeposit": 100,
                                    "revCost": 100, "maxDeposit": 1000000,
                                    "interestPct": 5, "unlimitedTimers": true,
                                    "maxStatementsPerTurn": 10000,
                                    "minSpawnDistance": 6, "maxTurns": 50
                                  }
                                }
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status", is(400)));

        // Legacy 11-field config omitting minSpawnDistance & maxTurns resolves to smart defaults (5 and DEFAULT_MAX_TURNS, never 0)
        CreateRoomResponse legacyCreated = objectMapper.readValue(
                mockMvc.perform(post("/api/rooms")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("""
                                        {
                                          "mode": "ONE_PLAYER_BOT",
                                          "config": {
                                            "rows": 8, "cols": 8,
                                            "initPlanSeconds": 300, "planRevSeconds": 1800,
                                            "initBudget": 10000, "initCenterDeposit": 100,
                                            "revCost": 100, "maxDeposit": 1000000,
                                            "interestPct": 5, "unlimitedTimers": true,
                                            "maxStatementsPerTurn": 10000
                                          }
                                        }
                                        """))
                        .andExpect(status().isCreated())
                        .andReturn()
                        .getResponse()
                        .getContentAsString(),
                CreateRoomResponse.class);
        GameSession legacySession = roomManager.findSession(legacyCreated.roomId()).orElseThrow();
        var legacyConfig = legacySession.viewForSeat(0).config();
        assertEquals(5, legacyConfig.minSpawnDistance());
        assertEquals(GameConfig.DEFAULT_MAX_TURNS, legacyConfig.maxTurns());
        assertEquals(GameConfig.DEFAULT_MAX_ACTIONS_PER_TURN, legacyConfig.maxActionsPerTurn());
        assertEquals(GameConfig.DEFAULT_SECOND_PLAYER_BUDGET_BONUS_PCT, legacyConfig.secondPlayerBudgetBonusPct());
    }

    @Test
    void validatePlanReturnsDiagnosticsWithExactLineAndColumnWithoutMutatingState() throws Exception {
        CreateRoomResponse room = objectMapper.readValue(
                mockMvc.perform(post("/api/rooms")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(objectMapper.writeValueAsString(new CreateRoomRequest(
                                        GameMode.ONE_PLAYER_BOT, "Validator", BotDifficulty.EASY, null, true))))
                        .andExpect(status().isCreated())
                        .andReturn()
                        .getResponse()
                        .getContentAsString(),
                CreateRoomResponse.class);

        GameSession session = roomManager.findSession(room.roomId()).orElseThrow();
        session.submitPlan(0, "invest 10\ndone", System.currentTimeMillis());

        mockMvc.perform(post("/api/plans/validate")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new SyntaxCheckRequest("t = t + 1\ninvest 10\ndone"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid", is(true)))
                .andExpect(jsonPath("$.diagnostics", hasSize(0)));

        mockMvc.perform(post("/api/plans/validate")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new SyntaxCheckRequest("x = 1\nmove north"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid", is(false)))
                .andExpect(jsonPath("$.diagnostics", hasSize(1)))
                .andExpect(jsonPath("$.diagnostics[0].line", is(2)))
                .andExpect(jsonPath("$.diagnostics[0].column", is(6)))
                .andExpect(jsonPath("$.diagnostics[0].message", containsString("direction")));

        mockMvc.perform(get("/api/rooms/" + room.roomId())
                        .header("X-Seat-Token", room.seatToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.phase", is("REVISION")))
                .andExpect(jsonPath("$.myPlan", is("invest 10\ndone")))
                .andExpect(jsonPath("$.players[0].budget", is(2_000)))
                .andExpect(jsonPath("$.players[1].budget", is(2_200)));
    }

    @Test
    void corsAllowsConfiguredOriginsAndRejectsUnconfiguredOriginsOnApiEndpoints() throws Exception {
        mockMvc.perform(options("/api/rooms")
                        .header("Origin", "http://localhost:3000")
                        .header("Access-Control-Request-Method", "POST"))
                .andExpect(status().isOk())
                .andExpect(header().string("Access-Control-Allow-Origin", "http://localhost:3000"));

        mockMvc.perform(options("/api/rooms")
                        .header("Origin", "https://untrusted.example.com")
                        .header("Access-Control-Request-Method", "POST"))
                .andExpect(header().string("Access-Control-Allow-Origin", nullValue()));
    }

    @Test
    void healthEndpointReturnsUpStatusWithoutAuthentication() throws Exception {
        mockMvc.perform(get("/api/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status", is("UP")))
                .andExpect(jsonPath("$.service", is("hexscript-server")));
    }

    @Test
    void roomBrowserCapacityLimitAndDeleteEndpointWorkEndToEnd() throws Exception {
        CreateRoomResponse r1 = objectMapper.readValue(
                mockMvc.perform(post("/api/rooms")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(objectMapper.writeValueAsString(new CreateRoomRequest(
                                        GameMode.ONE_PLAYER_BOT, "SoloOne", BotDifficulty.NORMAL, null, true))))
                        .andExpect(status().isCreated())
                        .andReturn().getResponse().getContentAsString(),
                CreateRoomResponse.class);

        CreateRoomResponse r2 = objectMapper.readValue(
                mockMvc.perform(post("/api/rooms")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(objectMapper.writeValueAsString(new CreateRoomRequest(
                                        GameMode.TWO_PLAYER_ONLINE, "WaitHost", null, null, true))))
                        .andExpect(status().isCreated())
                        .andReturn().getResponse().getContentAsString(),
                CreateRoomResponse.class);

        CreateRoomResponse r3 = objectMapper.readValue(
                mockMvc.perform(post("/api/rooms")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(objectMapper.writeValueAsString(new CreateRoomRequest(
                                        GameMode.TWO_PLAYER_ONLINE, "FullHost", null, null, true))))
                        .andExpect(status().isCreated())
                        .andReturn().getResponse().getContentAsString(),
                CreateRoomResponse.class);
        mockMvc.perform(post("/api/rooms/" + r3.roomId() + "/join")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new JoinRoomRequest("FullGuest"))))
                .andExpect(status().isOk());

        // 4th and 5th rooms succeed within default 5-room capacity
        mockMvc.perform(post("/api/rooms")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new CreateRoomRequest(
                                GameMode.ONE_PLAYER_BOT, "SoloTwo", BotDifficulty.NORMAL, null, true))))
                .andExpect(status().isCreated());

        mockMvc.perform(post("/api/rooms")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new CreateRoomRequest(
                                GameMode.ONE_PLAYER_BOT, "SoloThree", BotDifficulty.NORMAL, null, true))))
                .andExpect(status().isCreated());

        // 6th room hits 409 ROOM_CAPACITY_REACHED
        mockMvc.perform(post("/api/rooms")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.status", is(409)))
                .andExpect(jsonPath("$.error", is("ROOM_CAPACITY_REACHED")));

        // Public browser returns 5/5 rooms sorted with LOBBY first, zero seatTokens
        String browserBody = mockMvc.perform(get("/api/rooms"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.activeCount", is(5)))
                .andExpect(jsonPath("$.maxRooms", is(5)))
                .andExpect(jsonPath("$.rooms", hasSize(5)))
                .andExpect(jsonPath("$.rooms[0].roomId", is(r2.roomId())))
                .andExpect(jsonPath("$.rooms[0].phase", is("LOBBY")))
                .andExpect(jsonPath("$.rooms[0].joinedPlayers", is(1)))
                .andExpect(jsonPath("$.rooms[0].maxPlayers", is(2)))
                .andReturn().getResponse().getContentAsString();
        assertFalse(browserBody.contains(r1.seatToken()));
        assertFalse(browserBody.contains(r2.seatToken()));
        assertFalse(browserBody.contains(r3.seatToken()));

        // Unauthorized DELETE -> 403
        mockMvc.perform(delete("/api/rooms/" + r1.roomId())
                        .header("X-Seat-Token", r2.seatToken()))
                .andExpect(status().isForbidden());

        // Authorized DELETE -> 204 and slot opens immediately
        mockMvc.perform(delete("/api/rooms/" + r1.roomId())
                        .header("X-Seat-Token", r1.seatToken()))
                .andExpect(status().isNoContent());

        mockMvc.perform(post("/api/rooms")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isCreated());
    }

    @Test
    void botFillEndpointConvertsTwoPlayerLobbyAndRejectsUnauthorizedOrInvalidStates() throws Exception {
        CreateRoomResponse twoPlayerLobby = objectMapper.readValue(
                mockMvc.perform(post("/api/rooms")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(objectMapper.writeValueAsString(new CreateRoomRequest(
                                        GameMode.TWO_PLAYER_ONLINE, "Host", null, null, true))))
                        .andExpect(status().isCreated())
                        .andReturn().getResponse().getContentAsString(),
                CreateRoomResponse.class);

        mockMvc.perform(post("/api/rooms/" + twoPlayerLobby.roomId() + "/bot-fill")
                        .header("X-Seat-Token", "bad-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"botDifficulty\":\"EXPERT\"}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/rooms/NOPE99/bot-fill")
                        .header("X-Seat-Token", twoPlayerLobby.seatToken()))
                .andExpect(status().isNotFound());

        mockMvc.perform(post("/api/rooms/" + twoPlayerLobby.roomId() + "/bot-fill")
                        .header("X-Seat-Token", twoPlayerLobby.seatToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"botDifficulty\":\"EXPERT\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mode", is("ONE_PLAYER_BOT")))
                .andExpect(jsonPath("$.phase", is("INIT_PLANNING")))
                .andExpect(jsonPath("$.players[1].bot", is(true)))
                .andExpect(jsonPath("$.players[1].botDifficulty", is("EXPERT")))
                .andExpect(jsonPath("$.players[1].displayName", is("HexBot (Expert)")));

        // Second call while already ONE_PLAYER_BOT / INIT_PLANNING -> 409
        mockMvc.perform(post("/api/rooms/" + twoPlayerLobby.roomId() + "/bot-fill")
                        .header("X-Seat-Token", twoPlayerLobby.seatToken()))
                .andExpect(status().isConflict());
    }

    @Test
    void rematchEndpointResetsFinishedRoomAndRejectsNonGameOverOrInvalidTokens() throws Exception {
        CreateRoomResponse created = objectMapper.readValue(
                mockMvc.perform(post("/api/rooms")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(objectMapper.writeValueAsString(new CreateRoomRequest(
                                        GameMode.ONE_PLAYER_BOT, "Alice", BotDifficulty.EASY, null, true))))
                        .andExpect(status().isCreated())
                        .andReturn().getResponse().getContentAsString(),
                CreateRoomResponse.class);

        // Before GAME_OVER -> 409 Conflict
        mockMvc.perform(post("/api/rooms/" + created.roomId() + "/rematch")
                        .header("X-Seat-Token", created.seatToken()))
                .andExpect(status().isConflict());

        // Invalid token -> 403 Forbidden
        mockMvc.perform(post("/api/rooms/" + created.roomId() + "/rematch")
                        .header("X-Seat-Token", "bad-token"))
                .andExpect(status().isForbidden());

        roomManager.closeRoom(created.roomId(), created.seatToken());
        GameSession finishable = GameSession.withSpawns(
                "WIN505",
                GameMode.ONE_PLAYER_BOT,
                new GameConfig(6, 6, 30, 60, 10_000, 100, 100, 1_000_000, 5, true, 10_000),
                BotDifficulty.EASY,
                "Alice",
                "tok-win-0",
                1_000L,
                java.util.List.of(new com.hexscript.engine.HexGrid.Coord(2, 2), new com.hexscript.engine.HexGrid.Coord(1, 2))
        );
        finishable.submitPlan(0, "shoot up 100\ndone", 1_100L);
        finishable.executeTurn(0, 1_200L);
        finishable.stepExecution(1_800L);
        assertEquals(TurnPhase.GAME_OVER, finishable.phase());

        com.hexscript.room.RoomTestFixtures.registerSession(roomManager, finishable);

        mockMvc.perform(post("/api/rooms/WIN505/rematch")
                        .header("X-Seat-Token", "tok-win-0"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.phase", is("INIT_PLANNING")))
                .andExpect(jsonPath("$.players[1].bot", is(true)))
                .andExpect(jsonPath("$.players[1].submittedInitialPlan", is(true)))
                .andExpect(jsonPath("$.players[0].submittedInitialPlan", is(false)))
                .andExpect(jsonPath("$.myPlan", is("shoot up 100\ndone")))
                .andExpect(jsonPath("$.postMatchStats", is(nullValue())))
                .andExpect(jsonPath("$.revealedPlans", is(nullValue())));
    }

    @Test
    void spectateEndpointsRespectAllowSpectatorsOptInAndBlockPrivilegeEscalation() throws Exception {
        CreateRoomResponse private2p = objectMapper.readValue(
                mockMvc.perform(post("/api/rooms")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(objectMapper.writeValueAsString(new CreateRoomRequest(
                                        GameMode.TWO_PLAYER_ONLINE, "HostPrivate", null, null, true))))
                        .andExpect(status().isCreated())
                        .andReturn().getResponse().getContentAsString(),
                CreateRoomResponse.class);

        mockMvc.perform(post("/api/rooms/" + private2p.roomId() + "/spectate")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"viewerName\":\"Sneaky\"}"))
                .andExpect(status().isForbidden());

        CreateRoomResponse openBot = objectMapper.readValue(
                mockMvc.perform(post("/api/rooms")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(objectMapper.writeValueAsString(new CreateRoomRequest(
                                        GameMode.ONE_PLAYER_BOT, "HostBot", BotDifficulty.NORMAL, null, true))))
                        .andExpect(status().isCreated())
                        .andReturn().getResponse().getContentAsString(),
                CreateRoomResponse.class);

        String spectateJson = mockMvc.perform(post("/api/rooms/" + openBot.roomId() + "/spectate")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"viewerName\":\"Observer\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.seatIndex", is(-1)))
                .andReturn().getResponse().getContentAsString();
        String specToken = objectMapper.readTree(spectateJson).get("spectatorToken").asString();

        mockMvc.perform(get("/api/rooms/" + openBot.roomId())
                        .header("X-Seat-Token", specToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.viewerSeat", is(-1)))
                .andExpect(jsonPath("$.myPlan", is("")))
                .andExpect(jsonPath("$.spectatorCount", is(1)));

        mockMvc.perform(delete("/api/rooms/" + openBot.roomId())
                        .header("X-Seat-Token", specToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(delete("/api/rooms/" + openBot.roomId() + "/spectate")
                        .header("X-Seat-Token", specToken))
                .andExpect(status().isNoContent());

        // Host view reflects spectatorCount == 0 after spectator leaves
        mockMvc.perform(get("/api/rooms/" + openBot.roomId())
                        .header("X-Seat-Token", openBot.seatToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.spectatorCount", is(0)));

        mockMvc.perform(get("/api/rooms/" + openBot.roomId())
                        .header("X-Seat-Token", specToken))
                .andExpect(status().isForbidden());
    }

    @Test
    void continueBotReturnsResumedMatchAndRejectsUnauthorizedCaller() throws Exception {
        CreateRoomResponse created = objectMapper.readValue(
                mockMvc.perform(post("/api/rooms")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(objectMapper.writeValueAsString(new CreateRoomRequest(
                                        GameMode.TWO_PLAYER_ONLINE, "Alice", null, null, true))))
                        .andExpect(status().isCreated())
                        .andReturn().getResponse().getContentAsString(),
                CreateRoomResponse.class);

        JoinRoomResponse joined = objectMapper.readValue(
                mockMvc.perform(post("/api/rooms/" + created.roomId() + "/join")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"playerName\":\"Bob\"}"))
                        .andExpect(status().isOk())
                        .andReturn().getResponse().getContentAsString(),
                JoinRoomResponse.class);

        GameSession session = roomManager.findSession(created.roomId()).orElseThrow();
        session.submitPlan(0, "invest 20\ndone", System.currentTimeMillis());
        session.submitPlan(1, "invest 30\ndone", System.currentTimeMillis());

        // Non-forfeit state -> 409
        mockMvc.perform(post("/api/rooms/" + created.roomId() + "/continue-bot")
                        .header("X-Seat-Token", created.seatToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"botDifficulty\":\"EXPERT\"}"))
                .andExpect(status().isConflict());

        // Simulate disconnect + grace expiry for Seat 1
        var seat1Principal = new com.hexscript.room.SeatPrincipal(created.roomId(), 1, joined.seatToken());
        roomManager.onPrincipalDisconnected(seat1Principal, 1_000L);
        roomManager.processRoomPresence(session, 62_000L);
        assertEquals(TurnPhase.GAME_OVER, session.phase());

        // Wrong token -> 403
        mockMvc.perform(post("/api/rooms/" + created.roomId() + "/continue-bot")
                        .header("X-Seat-Token", joined.seatToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"botDifficulty\":\"EXPERT\"}"))
                .andExpect(status().isForbidden());

        // Winner continues vs Bot -> 200
        mockMvc.perform(post("/api/rooms/" + created.roomId() + "/continue-bot")
                        .header("X-Seat-Token", created.seatToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"botDifficulty\":\"EXPERT\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mode", is("ONE_PLAYER_BOT")))
                .andExpect(jsonPath("$.forfeitedByDisconnect", is(false)))
                .andExpect(jsonPath("$.canContinueVsBot", is(false)))
                .andExpect(jsonPath("$.players[1].bot", is(true)))
                .andExpect(jsonPath("$.players[1].botDifficulty", is("EXPERT")));
    }

    @Test
    void quickPlayJoinsOpenLobbyOrCreatesAndReplayAvailableOnlyAtGameOver() throws Exception {
        // First Quick Play creates a 2P room in LOBBY
        String createdJson = mockMvc.perform(post("/api/rooms/quick-play")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"playerName\":\"Alpha\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.seatIndex", is(0)))
                .andExpect(jsonPath("$.mode", is("TWO_PLAYER_ONLINE")))
                .andReturn().getResponse().getContentAsString();
        String roomId = objectMapper.readTree(createdJson).get("roomId").asString();
        String seat0Token = objectMapper.readTree(createdJson).get("seatToken").asString();

        // Replay before GAME_OVER -> 409 Conflict (with valid seat token)
        mockMvc.perform(get("/api/rooms/" + roomId + "/replay")
                        .header("X-Seat-Token", seat0Token))
                .andExpect(status().isConflict());

        // Second Quick Play joins the waiting room as Seat 1
        String joinedJson = mockMvc.perform(post("/api/rooms/quick-play")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"playerName\":\"Beta\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.roomId", is(roomId)))
                .andExpect(jsonPath("$.seatIndex", is(1)))
                .andReturn().getResponse().getContentAsString();
        assertEquals(roomId, objectMapper.readTree(joinedJson).get("roomId").asString());

        // Resign Seat 0 -> GAME_OVER -> Replay returns 200 HexScriptReplayV1
        mockMvc.perform(post("/api/rooms/" + roomId + "/resign")
                        .header("X-Seat-Token", seat0Token))
                .andExpect(status().isOk());

        // Private quick-play room (!allowSpectators): unauthenticated replay returns 403
        mockMvc.perform(get("/api/rooms/" + roomId + "/replay"))
                .andExpect(status().isForbidden());

        // Authorized replay returns 200 HexScriptReplayV1
        mockMvc.perform(get("/api/rooms/" + roomId + "/replay")
                        .header("X-Seat-Token", seat0Token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.version", is("HexScriptReplayV1")))
                .andExpect(jsonPath("$.roomId", is(roomId)))
                .andExpect(jsonPath("$.winnerSeat", is(1)))
                .andExpect(jsonPath("$.initialTiles").isArray());
    }

    @Test
    void healthReturns503ShuttingDownWhenShutdownNotifierStops() throws Exception {
        mockMvc.perform(get("/api/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status", is("UP")))
                .andExpect(jsonPath("$.activeRooms").isNumber());

        mockMvc.perform(get("/api/health/live"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status", is("UP")));

        mockMvc.perform(get("/api/health/ready"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status", is("UP")))
                .andExpect(jsonPath("$.metrics.activeRooms").isNumber());

        shutdownNotifier.stop();
        try {
            mockMvc.perform(get("/api/health"))
                    .andExpect(status().isServiceUnavailable())
                    .andExpect(jsonPath("$.status", is("SHUTTING_DOWN")));
            mockMvc.perform(get("/api/health/live"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.status", is("UP")));
            mockMvc.perform(get("/api/health/ready"))
                    .andExpect(status().isServiceUnavailable())
                    .andExpect(jsonPath("$.status", is("SHUTTING_DOWN")));
        } finally {
            shutdownNotifier.start();
        }
    }

    @Test
    void replayAllowsPublicAccessOnlyWhenSpectatorsEnabledAndNotDisconnectForfeit() throws Exception {
        String createdJson = mockMvc.perform(post("/api/rooms")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new CreateRoomRequest(
                                GameMode.ONE_PLAYER_BOT, "SpecOk", BotDifficulty.EASY, null, true))))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String roomId = objectMapper.readTree(createdJson).get("roomId").asString();
        String token = objectMapper.readTree(createdJson).get("seatToken").asString();

        mockMvc.perform(post("/api/rooms/" + roomId + "/resign")
                        .header("X-Seat-Token", token))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/rooms/" + roomId + "/replay"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.roomId", is(roomId)));
    }

    @Test
    void malformedJsonAndInvalidParamDoNotLeakInternalClassNames() throws Exception {
        String body = mockMvc.perform(post("/api/rooms")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{invalid-json"))
                .andExpect(status().isBadRequest())
                .andReturn().getResponse().getContentAsString();
        assertFalse(body.contains("com.hexscript"));
        assertFalse(body.contains("jackson"));
    }

    @Test
    void onePlayerBotFogAndExplicitFalseRejectSpectatorsAtRestBoundary() throws Exception {
        GameConfig fogConfig = new GameConfig(8, 8, 30, 60, 5000, 100, 50, 100_000, 5, true, 10_000, 2, 100, false, true, 0);
        String fogJson = mockMvc.perform(post("/api/rooms")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new CreateRoomRequest(
                                GameMode.ONE_PLAYER_BOT, "FogSolo", BotDifficulty.NORMAL, fogConfig, true, null, null))))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String fogRoomId = objectMapper.readTree(fogJson).get("roomId").asString();

        mockMvc.perform(post("/api/rooms/" + fogRoomId + "/spectate")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"viewerName\":\"Sneaky\"}"))
                .andExpect(status().isForbidden());

        String privateNonFogJson = mockMvc.perform(post("/api/rooms")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new CreateRoomRequest(
                                GameMode.ONE_PLAYER_BOT, "PrivateSolo", BotDifficulty.NORMAL, GameConfig.defaults(true), true, false, null))))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String privateRoomId = objectMapper.readTree(privateNonFogJson).get("roomId").asString();

        mockMvc.perform(post("/api/rooms/" + privateRoomId + "/spectate")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"viewerName\":\"Sneaky2\"}"))
                .andExpect(status().isForbidden());
    }

    @Test
    void getReplayReturns409ForPlayerTokenAfterFogDisconnectForfeitUntilContinuedAndFinished() throws Exception {
        GameConfig fogConfig = new GameConfig(8, 8, 30, 60, 5000, 100, 50, 100_000, 5, true, 10_000, 2, 100, false, true, 0);
        String createJson = mockMvc.perform(post("/api/rooms")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new CreateRoomRequest(
                                GameMode.TWO_PLAYER_ONLINE, "Alice", null, fogConfig, true, false, null))))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String roomId = objectMapper.readTree(createJson).get("roomId").asString();
        String seat0Token = objectMapper.readTree(createJson).get("seatToken").asString();

        String joinJson = mockMvc.perform(post("/api/rooms/" + roomId + "/join")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"playerName\":\"Bob\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        String seat1Token = objectMapper.readTree(joinJson).get("seatToken").asString();

        GameSession session = roomManager.findSession(roomId).orElseThrow();
        session.submitPlan(0, "done", 1_200L);
        session.submitPlan(1, "invest 10\ndone", 1_300L);
        session.markSeatDisconnected(1, seat1Token, 2_000L, 1_000L, 500L, 1_000L);
        session.processPresenceAndTimeouts(3_500L, 60_000L);
        assertEquals(TurnPhase.GAME_OVER, session.phase());

        mockMvc.perform(get("/api/rooms/" + roomId + "/replay")
                        .header("X-Seat-Token", seat0Token))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error", is("REPLAY_NOT_READY")));

        mockMvc.perform(post("/api/rooms/" + roomId + "/continue-bot")
                        .header("X-Seat-Token", seat0Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"botDifficulty\":\"EASY\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/rooms/" + roomId + "/resign")
                        .header("X-Seat-Token", seat0Token))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/rooms/" + roomId + "/replay")
                        .header("X-Seat-Token", seat0Token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.roomId", is(roomId)));
    }

    @Test
    void unknownRouteWrongMethodUnsupportedMediaTypeReturn404_405_415AndQuickPlayBlankNameDefaultsToQuickPlayer() throws Exception {
        mockMvc.perform(get("/api/does-not-exist"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.error", is("NOT_FOUND")));

        mockMvc.perform(delete("/api/rooms"))
                .andExpect(status().isMethodNotAllowed())
                .andExpect(jsonPath("$.error", is("METHOD_NOT_ALLOWED")));

        mockMvc.perform(post("/api/plans/validate")
                        .contentType(MediaType.TEXT_PLAIN)
                        .content("done"))
                .andExpect(status().isUnsupportedMediaType())
                .andExpect(jsonPath("$.error", is("UNSUPPORTED_MEDIA_TYPE")));

        String quickJson = mockMvc.perform(post("/api/rooms/quick-play")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"playerName\":\"   \"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.seatIndex", is(0)))
                .andReturn().getResponse().getContentAsString();
        String roomId = objectMapper.readTree(quickJson).get("roomId").asString();
        String seat0Token = objectMapper.readTree(quickJson).get("seatToken").asString();

        mockMvc.perform(get("/api/rooms/" + roomId)
                        .header("X-Seat-Token", seat0Token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.players[0].displayName", is("Quick Player")));
    }

    @Test
    void createRoomWithOutOfRangeConfigReturnsSpecificValidationMessage() throws Exception {
        mockMvc.perform(post("/api/rooms")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "mode": "ONE_PLAYER_BOT",
                                  "playerName": "Alice",
                                  "config": {
                                    "rows": 100, "cols": 8,
                                    "initPlanSeconds": 300, "planRevSeconds": 1800,
                                    "initBudget": 10000, "initCenterDeposit": 100,
                                    "revCost": 100, "maxDeposit": 1000000,
                                    "interestPct": 5, "unlimitedTimers": true,
                                    "maxStatementsPerTurn": 10000
                                  }
                                }
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error", is("BAD_REQUEST")))
                .andExpect(jsonPath("$.message", containsString("rows")));
    }
}
