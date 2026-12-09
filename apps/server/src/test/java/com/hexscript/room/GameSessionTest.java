package com.hexscript.room;

import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;
import com.hexscript.api.dto.PlayerSummaryView;
import com.hexscript.api.dto.RoomSummaryItem;
import com.hexscript.api.dto.RoomViewResponse;
import com.hexscript.api.dto.TileView;
import com.hexscript.api.dto.TurnEventView;
import com.hexscript.bot.BotDifficulty;
import com.hexscript.engine.GameConfig;
import com.hexscript.engine.HexGrid;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class GameSessionTest {

    private static final ObjectMapper MAPPER = JsonMapper.builder().build();

    private static GameConfig configWith(int rows, int cols, int budget, int revCost, boolean unlimitedTimers) {
        return new GameConfig(rows, cols, 30, 60, budget, 100, revCost, 1_000_000, 5, unlimitedTimers, 10_000);
    }

    @Test
    void onePlayerBotStartsInInitPlanningAndAdvancesThroughHumanAndBotTurns() {
        GameSession session = GameSession.withSpawns(
                "BOT101",
                GameMode.ONE_PLAYER_BOT,
                configWith(8, 8, 10_000, 100, true),
                BotDifficulty.NORMAL,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(6, 6))
        );

        assertEquals(TurnPhase.INIT_PLANNING, session.phase());
        assertTrue(session.seat(1).isBot());
        assertTrue(session.seat(1).hasSubmittedInitialPlan());
        assertFalse(session.seat(0).hasSubmittedInitialPlan());

        // Invalid syntax throws InvalidPlanException without mutating state
        InvalidPlanException invalid = assertThrows(InvalidPlanException.class,
                () -> session.submitPlan(0, "if (1) done", 1_100L));
        assertFalse(invalid.diagnostics().isEmpty());
        assertEquals(TurnPhase.INIT_PLANNING, session.phase());

        // Valid plan enters REVISION for Seat 0
        session.submitPlan(0, "invest 20\ndone", 1_200L);
        assertEquals(TurnPhase.REVISION, session.phase());
        assertEquals(1, session.realTurn());
        assertEquals(0, session.activeSeatIndex());

        // Clicking Run Turn transitions to EXECUTING with 0 extra cost
        int budgetBeforeExecute = session.engine().player(0).budget();
        session.executeTurn(0, 1_300L);
        assertEquals(TurnPhase.EXECUTING, session.phase());
        assertEquals(budgetBeforeExecute, session.engine().player(0).budget());

        // Action 1: invest 20
        assertTrue(session.stepExecution(1_900L));
        assertEquals(TurnPhase.EXECUTING, session.phase());
        assertEquals(120.0, session.engine().territory().regionAt(2, 2).deposit(), 1e-9);

        // Action 2: done -> advances to Bot Seat 1 -> immediately EXECUTING without REVISION pause!
        assertTrue(session.stepExecution(2_500L));
        assertEquals(1, session.activeSeatIndex());
        assertEquals(TurnPhase.EXECUTING, session.phase());

        // Bot runs at INSTANT or step-by-step until returning to Human Seat 0 REVISION
        int guard = 0;
        while (session.phase() == TurnPhase.EXECUTING && guard < 100) {
            session.stepExecution(3_000L + guard * 600L);
            guard++;
        }
        assertEquals(0, session.activeSeatIndex());
        assertEquals(2, session.realTurn());
        assertEquals(TurnPhase.REVISION, session.phase());
    }

    @Test
    void twoPlayerOnlineLobbyInitAndRevisionCostAndAutoPlayRules() {
        GameSession session = GameSession.withSpawns(
                "ONL202",
                GameMode.TWO_PLAYER_ONLINE,
                configWith(8, 8, 150, 100, true),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(6, 6))
        );

        assertEquals(TurnPhase.LOBBY, session.phase());
        assertThrows(IllegalRoomStateException.class, () -> session.submitPlan(0, "done", 1_100L));

        session.joinSecondPlayer("Bob", "tok-1", 1_200L);
        assertEquals(TurnPhase.INIT_PLANNING, session.phase());

        // Seat 0 submits, still waiting for Seat 1
        session.submitPlan(0, "invest 10\ndone", 1_300L);
        assertEquals(TurnPhase.INIT_PLANNING, session.phase());

        // Seat 0 may adjust initial plan in INIT_PLANNING at 0 revision cost
        session.submitPlan(0, "invest 15\ndone", 1_400L);
        assertEquals(150, session.engine().player(0).budget());

        // Seat 1 submits -> Turn 1 REVISION for Seat 0
        session.submitPlan(1, "done", 1_500L);
        assertEquals(TurnPhase.REVISION, session.phase());
        assertEquals(0, session.activeSeatIndex());
        assertEquals(1, session.realTurn());

        // Seat 1 cannot revise during Seat 0's turn
        assertThrows(IllegalRoomStateException.class, () -> session.submitPlan(1, "invest 5\ndone", 1_600L));

        // Submitting identical plan charges 0 revCost
        session.submitPlan(0, "invest 15\ndone", 1_700L);
        assertEquals(150, session.engine().player(0).budget());

        // Submitting modified plan charges revCost (100) once -> remaining budget 50
        session.submitPlan(0, "invest 5\ndone", 1_800L);
        assertEquals(50, session.engine().player(0).budget());
        assertEquals("invest 5\ndone", session.viewForSeat(0).myPlan());

        // Modifying again when budget (50) < revCost (100) is rejected cleanly without mutating plan or budget
        assertThrows(IllegalRoomStateException.class, () -> session.submitPlan(0, "done", 1_900L));
        assertEquals(50, session.engine().player(0).budget());
        assertEquals("invest 5\ndone", session.viewForSeat(0).myPlan());

        // Enable autoPlay for Seat 1 ahead of time, and enable autoPlay for Seat 0 during REVISION -> immediately EXECUTING
        session.setAutoPlay(1, true, 2_000L);
        session.setAutoPlay(0, true, 2_100L);
        assertEquals(TurnPhase.EXECUTING, session.phase());

        // Step Seat 0 (invest 5, done) -> Seat 1 auto-enters EXECUTING without REVISION
        session.stepExecution(2_700L); // invest 5
        session.stepExecution(3_300L); // done
        assertEquals(1, session.activeSeatIndex());
        assertEquals(TurnPhase.EXECUTING, session.phase());

        // Disable autoPlay on Seat 0 while Seat 1 executes -> Seat 0 Turn 2 pauses at REVISION
        session.setAutoPlay(0, false, 3_400L);
        session.stepExecution(3_900L); // Seat 1 done
        assertEquals(0, session.activeSeatIndex());
        assertEquals(2, session.realTurn());
        assertEquals(TurnPhase.REVISION, session.phase());
    }

    @Test
    void playbackSpeedRespectsIntervalsPauseAndInstantTurnCompletion() {
        GameSession session = GameSession.withSpawns(
                "SPD303",
                GameMode.ONE_PLAYER_BOT,
                configWith(8, 8, 10_000, 100, true),
                BotDifficulty.EASY,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(6, 6))
        );

        session.submitPlan(0, """
                invest 10
                invest 10
                invest 10
                done
                """, 1_100L);
        session.executeTurn(0, 1_200L); // lastTick = 1200, speed = X1 (600ms)

        // Not due before 600ms
        assertFalse(session.stepExecutionIfDue(1_500L));
        // Paused blocks tick even after interval
        session.setPlayback(0, true, PlaybackSpeed.X4, 1_500L);
        assertFalse(session.stepExecutionIfDue(2_000L));

        // Unpause at X4 (150ms): executes 1 action
        session.setPlayback(0, false, PlaybackSpeed.X4, 2_000L);
        assertTrue(session.stepExecutionIfDue(2_150L));
        assertEquals(110.0, session.engine().territory().regionAt(2, 2).deposit(), 1e-9);

        // Switch to INSTANT -> finishes all remaining actions of Turn 1 Seat 0 in a single stepExecution call
        session.setPlayback(0, false, PlaybackSpeed.INSTANT, 2_200L);
        assertTrue(session.stepExecutionIfDue(2_200L));
        assertEquals(130.0, session.engine().territory().regionAt(2, 2).deposit(), 1e-9);
        assertEquals(1, session.activeSeatIndex());
        assertEquals(TurnPhase.EXECUTING, session.phase());
    }

    @Test
    void twoPlayerOnlineEnforcesStrictPlanPrivacyAndFogOfWar() throws Exception {
        GameSession session = GameSession.withSpawns(
                "FOG404",
                GameMode.TWO_PLAYER_ONLINE,
                configWith(8, 8, 10_000, 100, true),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(6, 6))
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_100L);

        String secretPlan0 = "secretAlphaZero = 111\ninvest 10\ndone";
        String secretPlan1 = "secretBravoOne = 222\nmove up\ninvest 50\ndone";
        session.submitPlan(0, secretPlan0, 1_200L);
        session.submitPlan(1, secretPlan1, 1_300L);

        // Seat 0 executes turn (invest 10, done)
        session.executeTurn(0, 1_400L);
        session.stepExecution(2_000L);
        session.stepExecution(2_600L);

        // Seat 1 executes turn (move up to (5,6), invest 50, done) - all in Seat 0's fog!
        assertEquals(1, session.activeSeatIndex());
        session.executeTurn(1, 2_700L);
        session.stepExecution(3_300L); // move up
        session.stepExecution(3_900L); // invest 50 at (5,6)
        session.stepExecution(4_500L); // done

        RoomViewResponse view0 = RoomViewProjection.project(session, 0);
        RoomViewResponse view1 = RoomViewProjection.project(session, 1);

        // 1. Strict Plan Privacy & no seatToken exposure
        assertEquals(secretPlan0, view0.myPlan());
        assertEquals(secretPlan1, view1.myPlan());
        String json0 = MAPPER.writeValueAsString(view0);
        String json1 = MAPPER.writeValueAsString(view1);
        assertFalse(json0.contains("secretBravoOne"));
        assertFalse(json0.contains("222"));
        assertFalse(json0.contains("tok-0"));
        assertFalse(json0.contains("tok-1"));
        assertFalse(json1.contains("secretAlphaZero"));
        assertFalse(json1.contains("111"));

        // 2. Tile Visibility for Seat 0 (owns (1,1), crew at (1,1))
        Map<HexGrid.Coord, TileView> tiles0 = view0.tiles().stream()
                .collect(Collectors.toMap(t -> new HexGrid.Coord(t.row(), t.col()), Function.identity()));
        TileView ownCenter = tiles0.get(new HexGrid.Coord(1, 1));
        assertEquals("OWNED", ownCenter.visibility());
        assertEquals(0, ownCenter.ownerSeat());
        assertEquals("CITY_CENTER", ownCenter.type());
        // Turn 1 invested 10 (100 -> 110); Turn 2 start added compound interest (~7.07 -> int 117)
        assertEquals(117, ownCenter.deposit());

        // Adjacent to (1,1) is SCOUTED (e.g., (0,1) UP from (1,1))
        TileView adjacent = tiles0.get(new HexGrid.Coord(0, 1));
        assertEquals("SCOUTED", adjacent.visibility());
        assertNull(adjacent.ownerSeat());
        assertEquals("NEUTRAL", adjacent.type());
        assertEquals(0, adjacent.deposit());

        // Distant opponent center (6,6) and claimed tile (5,6) are in FOG
        TileView fogOpponentCenter = tiles0.get(new HexGrid.Coord(6, 6));
        assertEquals("FOG", fogOpponentCenter.visibility());
        assertNull(fogOpponentCenter.ownerSeat());
        assertEquals("HIDDEN", fogOpponentCenter.type());
        assertNull(fogOpponentCenter.deposit());

        TileView fogOpponentClaimed = tiles0.get(new HexGrid.Coord(5, 6));
        assertEquals("FOG", fogOpponentClaimed.visibility());
        assertNull(fogOpponentClaimed.ownerSeat());
        assertEquals("HIDDEN", fogOpponentClaimed.type());
        assertNull(fogOpponentClaimed.deposit());

        // 3. Opponent coordinates and budget masked in PlayerSummaryView when outside vision
        PlayerSummaryView opponentFrom0 = view0.players().get(1);
        assertNull(opponentFrom0.budget());
        assertNull(opponentFrom0.cityCenterRow());
        assertNull(opponentFrom0.cityCenterCol());
        assertNull(opponentFrom0.crewRow());
        assertNull(opponentFrom0.crewCol());

        // Self coordinates and budget remain visible
        PlayerSummaryView selfFrom0 = view0.players().get(0);
        assertNotNull(selfFrom0.budget());
        assertEquals(10_000 - 11, selfFrom0.budget());
        assertEquals(1, selfFrom0.cityCenterRow());
        assertEquals(1, selfFrom0.cityCenterCol());
        assertEquals(1, selfFrom0.crewRow());
        assertEquals(1, selfFrom0.crewCol());

        // Symmetric check for Seat 1's view
        assertNull(view1.players().get(0).budget());
        assertNotNull(view1.players().get(1).budget());

        // 4. Opponent position-sensitive events in fog have coordinates nulled, type set to HIDDEN, and messages redacted
        List<TurnEventView> seat1MoveInvestEvents = view0.recentEvents().stream()
                .filter(e -> e.seatIndex() == 1 && "HIDDEN".equals(e.type()))
                .toList();
        assertEquals(2, seat1MoveInvestEvents.size());
        for (TurnEventView ev : seat1MoveInvestEvents) {
            assertTrue(ev.redacted());
            assertNull(ev.row());
            assertNull(ev.col());
            assertFalse(ev.message().contains("(5, 6)"));
        }
    }

    @Test
    void scoutedVisionRevealsOpponentWhenCrewOrTerritoryIsAdjacentAndBotModeShowsFullBoard() {
        // Adjacent spawns: Seat 0 at (3,3), Seat 1 at (3,5) -> distance 2.
        // When Seat 0 moves upright to (2,4), (2,4) is neutral and adjacent to (3,5)!
        GameSession online = GameSession.withSpawns(
                "SCT505",
                GameMode.TWO_PLAYER_ONLINE,
                configWith(6, 6, 10_000, 100, true),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(3, 3), new HexGrid.Coord(3, 5))
        );
        online.joinSecondPlayer("Bob", "tok-1", 1_100L);
        online.submitPlan(0, "move upright\ndone", 1_200L);
        online.submitPlan(1, "done", 1_300L);

        // Before moving: (3,5) is in FOG for Seat 0
        RoomViewResponse beforeMove = RoomViewProjection.project(online, 0);
        TileView enemyBefore = beforeMove.tiles().stream()
                .filter(t -> t.row() == 3 && t.col() == 5)
                .findFirst().orElseThrow();
        assertEquals("FOG", enemyBefore.visibility());
        assertNull(beforeMove.players().get(1).cityCenterRow());

        // Execute Seat 0 move upright -> crew moves to (2,4), which is adjacent to (3,5)
        online.executeTurn(0, 1_400L);
        online.stepExecution(2_000L); // move upright to (2,4)

        RoomViewResponse afterMove = RoomViewProjection.project(online, 0);
        Map<HexGrid.Coord, TileView> tiles = afterMove.tiles().stream()
                .collect(Collectors.toMap(t -> new HexGrid.Coord(t.row(), t.col()), Function.identity()));

        // Crew's own standing tile (2,4) is SCOUTED (distance 0 from crew)
        assertEquals("SCOUTED", tiles.get(new HexGrid.Coord(2, 4)).visibility());
        assertEquals("NEUTRAL", tiles.get(new HexGrid.Coord(2, 4)).type());

        // Opponent center (3,5) is now adjacent to crew at (2,4) -> SCOUTED!
        TileView enemyAfter = tiles.get(new HexGrid.Coord(3, 5));
        assertEquals("SCOUTED", enemyAfter.visibility());
        assertEquals(1, enemyAfter.ownerSeat());
        assertEquals("CITY_CENTER", enemyAfter.type());
        assertEquals(100, enemyAfter.deposit());
        assertEquals(3, afterMove.players().get(1).cityCenterRow());
        assertEquals(5, afterMove.players().get(1).cityCenterCol());
        assertNull(afterMove.players().get(1).budget());
        assertNotNull(afterMove.players().get(0).budget());

        // ONE_PLAYER_BOT exposes full board inspection (OWNED, ENEMY, NEUTRAL) and Bot budget while hiding bot plan
        GameSession botSession = GameSession.withSpawns(
                "BOT506",
                GameMode.ONE_PLAYER_BOT,
                configWith(6, 6, 10_000, 100, true),
                BotDifficulty.HARD,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(0, 0), new HexGrid.Coord(5, 5))
        );
        botSession.submitPlan(0, "done", 1_100L);
        RoomViewResponse botView = RoomViewProjection.project(botSession, 0);
        assertEquals("done", botView.myPlan());
        assertEquals(10_000, botView.players().get(0).budget());
        assertEquals(10_000, botView.players().get(1).budget());
        TileView botCenter = botView.tiles().stream()
                .filter(t -> t.row() == 5 && t.col() == 5)
                .findFirst().orElseThrow();
        assertEquals("ENEMY", botCenter.visibility());
        assertEquals(1, botCenter.ownerSeat());
        assertEquals("CITY_CENTER", botCenter.type());
        assertEquals(100, botCenter.deposit());
        assertEquals(5, botView.players().get(1).cityCenterRow());
    }

    @Test
    void optionalTimersHandleUnlimitedAndDeadlineFallbacks() {
        // Unlimited timers -> deadline is null and checkDeadline does nothing
        GameSession unlimited = GameSession.withSpawns(
                "TIM601",
                GameMode.ONE_PLAYER_BOT,
                configWith(6, 6, 10_000, 100, true),
                BotDifficulty.NORMAL,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(4, 4))
        );
        assertNull(unlimited.phaseDeadlineEpochMs());
        assertFalse(unlimited.checkDeadline(999_999_999L));
        assertEquals(TurnPhase.INIT_PLANNING, unlimited.phase());

        // Finite timers -> INIT_PLANNING fallback plan and REVISION auto-execute
        GameConfig timedConfig = new GameConfig(6, 6, 10, 20, 10_000, 100, 100, 1_000_000, 5, false, 10_000);
        GameSession timed = GameSession.withSpawns(
                "TIM602",
                GameMode.TWO_PLAYER_ONLINE,
                timedConfig,
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(4, 4))
        );
        assertNull(timed.phaseDeadlineEpochMs()); // Still in LOBBY

        timed.joinSecondPlayer("Bob", "tok-1", 2_000L);
        assertEquals(TurnPhase.INIT_PLANNING, timed.phase());
        assertEquals(2_000L + 10_000L, timed.phaseDeadlineEpochMs());

        // Only Seat 0 submits before deadline
        timed.submitPlan(0, "invest 15\ndone", 5_000L);
        assertFalse(timed.checkDeadline(11_999L));
        assertEquals(TurnPhase.INIT_PLANNING, timed.phase());

        // Deadline expires at 12_000L -> Seat 1 auto-filled with valid fallback plan, enters Turn 1 REVISION for Seat 0
        assertTrue(timed.checkDeadline(12_000L));
        assertTrue(timed.seat(1).hasSubmittedInitialPlan());
        assertEquals("done", timed.viewForSeat(1).myPlan());
        assertEquals(TurnPhase.REVISION, timed.phase());
        assertEquals(0, timed.activeSeatIndex());
        assertEquals(12_000L + 20_000L, timed.phaseDeadlineEpochMs());

        // Revision deadline expires at 32_000L -> auto-enters EXECUTING with Seat 0's saved plan
        assertFalse(timed.checkDeadline(31_999L));
        assertTrue(timed.checkDeadline(32_000L));
        assertEquals(TurnPhase.EXECUTING, timed.phase());
        assertNull(timed.phaseDeadlineEpochMs());
    }

    @Test
    void fatalCombatTransitionsToGameOverWithWinner() {
        GameSession session = GameSession.withSpawns(
                "WIN707",
                GameMode.TWO_PLAYER_ONLINE,
                configWith(6, 6, 10_000, 100, true),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(1, 2)) // Seat 1 is UP from Seat 0
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_100L);
        session.submitPlan(0, "shoot up 100\ndone", 1_200L);
        session.submitPlan(1, "done", 1_300L);

        session.executeTurn(0, 1_400L);
        assertTrue(session.stepExecution(2_000L)); // shoot up 100 destroys Seat 1 City Center

        assertEquals(TurnPhase.GAME_OVER, session.phase());
        assertEquals(0, session.winnerSeat().orElseThrow());
        RoomViewResponse view0 = session.viewForSeat(0);
        assertEquals(0, view0.winnerSeat());
        assertTrue(view0.recentEvents().stream().anyMatch(e -> e.type().equals("VICTORY")));

        // No further turn execution or revision allowed after GAME_OVER
        assertFalse(session.stepExecution(2_600L));
        assertThrows(IllegalRoomStateException.class, () -> session.executeTurn(0, 2_700L));
    }

    @Test
    void runtimeScriptErrorEmitsScriptErrorEventAndAdvancesTurnCleanly() {
        GameSession session = GameSession.withSpawns(
                "ERR808",
                GameMode.ONE_PLAYER_BOT,
                configWith(6, 6, 10_000, 100, true),
                BotDifficulty.EASY,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(4, 4))
        );
        session.submitPlan(0, "bad = 10 / 0\ndone", 1_100L);
        session.executeTurn(0, 1_200L);

        assertTrue(session.stepExecution(1_800L));
        assertEquals(1, session.activeSeatIndex());
        assertEquals(TurnPhase.EXECUTING, session.phase());

        RoomViewResponse view0 = session.viewForSeat(0);
        List<String> seat0Types = view0.recentEvents().stream()
                .filter(e -> e.seatIndex() == 0)
                .map(TurnEventView::type)
                .toList();
        int errIdx = seat0Types.indexOf("SCRIPT_ERROR");
        int doneIdx = seat0Types.indexOf("DONE");
        assertTrue(errIdx >= 0, "Expected SCRIPT_ERROR event");
        assertTrue(doneIdx > errIdx, "Expected SCRIPT_ERROR before DONE event, got " + seat0Types);
    }

    @Test
    void stepLimitReachedEmitsScriptErrorBeforeDoneEvent() {
        GameConfig limitConfig = new GameConfig(6, 6, 30, 60, 10_000, 100, 100, 1_000_000, 5, true, 100);
        GameSession session = GameSession.withSpawns(
                "LIM909",
                GameMode.ONE_PLAYER_BOT,
                limitConfig,
                BotDifficulty.EASY,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(4, 4))
        );
        session.submitPlan(0, "t = 0\nwhile (1) { t = t + 1 }", 1_100L);
        session.executeTurn(0, 1_200L);

        assertTrue(session.stepExecution(1_800L));
        assertEquals(1, session.activeSeatIndex());

        List<TurnEventView> seat0Events = session.viewForSeat(0).recentEvents().stream()
                .filter(e -> e.seatIndex() == 0)
                .toList();
        int errIdx = -1;
        int doneIdx = -1;
        for (int i = 0; i < seat0Events.size(); i++) {
            if ("SCRIPT_ERROR".equals(seat0Events.get(i).type()) && seat0Events.get(i).message().contains("(100)")) {
                errIdx = i;
            } else if ("DONE".equals(seat0Events.get(i).type())) {
                doneIdx = i;
            }
        }
        assertTrue(errIdx >= 0, "Expected SCRIPT_ERROR for statement limit in " + seat0Events);
        assertTrue(doneIdx > errIdx, "Expected SCRIPT_ERROR before DONE in " + seat0Events);
    }

    @Test
    void setPlaybackEnforcesModeAndTurnPhaseAuthorization() {
        // 1. ONE_PLAYER_BOT: only Seat 0 allowed in INIT_PLANNING, REVISION, Seat 0 & Bot EXECUTING; rejected after GAME_OVER
        GameSession botSession = GameSession.withSpawns(
                "PBK101",
                GameMode.ONE_PLAYER_BOT,
                configWith(6, 6, 10_000, 100, true),
                BotDifficulty.EASY,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(1, 2))
        );
        botSession.setPlayback(0, true, PlaybackSpeed.X2, 1_050L);
        assertTrue(botSession.isPaused());
        assertEquals(PlaybackSpeed.X2, botSession.speed());
        assertThrows(IllegalRoomStateException.class,
                () -> botSession.setPlayback(1, false, PlaybackSpeed.X1, 1_060L));
        assertThrows(RoomAccessDeniedException.class,
                () -> botSession.setPlayback(2, false, PlaybackSpeed.X1, 1_070L));

        botSession.submitPlan(0, "invest 10\ndone", 1_100L);
        assertEquals(TurnPhase.REVISION, botSession.phase());
        botSession.setPlayback(0, false, PlaybackSpeed.X4, 1_200L);
        assertFalse(botSession.isPaused());
        assertEquals(PlaybackSpeed.X4, botSession.speed());

        botSession.executeTurn(0, 1_300L);
        assertEquals(TurnPhase.EXECUTING, botSession.phase());
        assertEquals(0, botSession.activeSeatIndex());
        botSession.setPlayback(0, true, PlaybackSpeed.X1, 1_400L);
        assertTrue(botSession.isPaused());
        botSession.setPlayback(0, false, PlaybackSpeed.INSTANT, 1_450L);

        // Advance Seat 0 to Bot EXECUTING turn -> Seat 0 can still control playback
        botSession.stepExecution(2_000L);
        assertEquals(1, botSession.activeSeatIndex());
        assertEquals(TurnPhase.EXECUTING, botSession.phase());
        botSession.setPlayback(0, true, PlaybackSpeed.X2, 2_100L);
        assertTrue(botSession.isPaused());
        assertEquals(PlaybackSpeed.X2, botSession.speed());

        // 2. TWO_PLAYER_ONLINE: host in LOBBY & INIT_PLANNING, active seat in REVISION & EXECUTING, none in GAME_OVER
        GameSession online = GameSession.withSpawns(
                "PBK202",
                GameMode.TWO_PLAYER_ONLINE,
                configWith(6, 6, 10_000, 100, true),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(1, 2))
        );
        // LOBBY
        online.setPlayback(0, true, PlaybackSpeed.X2, 1_100L);
        assertTrue(online.isPaused());
        assertEquals(PlaybackSpeed.X2, online.speed());
        assertThrows(IllegalRoomStateException.class,
                () -> online.setPlayback(1, false, PlaybackSpeed.X4, 1_150L));

        online.joinSecondPlayer("Bob", "tok-1", 1_200L);
        // INIT_PLANNING: Seat 0 allowed, Seat 1 rejected
        online.setPlayback(0, false, PlaybackSpeed.X1, 1_250L);
        assertFalse(online.isPaused());
        assertEquals(PlaybackSpeed.X1, online.speed());
        assertThrows(IllegalRoomStateException.class,
                () -> online.setPlayback(1, true, PlaybackSpeed.X4, 1_260L));
        assertFalse(online.isPaused());
        assertEquals(PlaybackSpeed.X1, online.speed());

        online.submitPlan(0, "invest 10\ndone", 1_300L);
        online.submitPlan(1, "done", 1_400L);
        // Seat 0 REVISION
        assertEquals(TurnPhase.REVISION, online.phase());
        assertEquals(0, online.activeSeatIndex());
        assertThrows(IllegalRoomStateException.class,
                () -> online.setPlayback(1, true, PlaybackSpeed.X4, 1_450L));
        online.setPlayback(0, false, PlaybackSpeed.X2, 1_460L);

        // Seat 0 EXECUTING
        online.executeTurn(0, 1_500L);
        assertThrows(IllegalRoomStateException.class,
                () -> online.setPlayback(1, true, PlaybackSpeed.X4, 1_550L));
        assertFalse(online.isPaused());
        assertEquals(PlaybackSpeed.X2, online.speed());
        online.setPlayback(0, true, PlaybackSpeed.X4, 1_560L);
        assertTrue(online.isPaused());
        assertEquals(PlaybackSpeed.X4, online.speed());
        online.setPlayback(0, false, PlaybackSpeed.X4, 1_570L);

        // Complete Seat 0 turn -> Seat 1 REVISION
        online.stepExecution(2_000L); // invest 10
        online.stepExecution(2_200L); // done
        assertEquals(1, online.activeSeatIndex());
        assertEquals(TurnPhase.REVISION, online.phase());
        assertThrows(IllegalRoomStateException.class,
                () -> online.setPlayback(0, true, PlaybackSpeed.X1, 2_250L));
        online.setPlayback(1, false, PlaybackSpeed.X2, 2_260L);

        // Seat 1 EXECUTING -> Seat 1 allowed, Seat 0 rejected
        online.executeTurn(1, 2_300L);
        assertThrows(IllegalRoomStateException.class,
                () -> online.setPlayback(0, true, PlaybackSpeed.X1, 2_350L));
        online.setPlayback(1, true, PlaybackSpeed.X1, 2_360L);
        assertTrue(online.isPaused());
        assertEquals(PlaybackSpeed.X1, online.speed());

        // Seat 1 finishes -> Seat 0 shoots to win -> GAME_OVER rejects playback for all seats
        online.setPlayback(1, false, PlaybackSpeed.INSTANT, 2_370L);
        online.stepExecution(2_400L); // Seat 1 done
        online.submitPlan(0, "shoot up 100\ndone", 2_500L);
        online.executeTurn(0, 2_600L);
        online.stepExecution(2_650L);
        assertEquals(TurnPhase.GAME_OVER, online.phase());
        assertThrows(IllegalRoomStateException.class,
                () -> online.setPlayback(0, true, PlaybackSpeed.X2, 2_700L));
        assertThrows(IllegalRoomStateException.class,
                () -> online.setPlayback(1, true, PlaybackSpeed.X2, 2_700L));
    }

    @Test
    void rejectedSubmitPlanDoesNotRefreshLastActivityEpochMs() {
        GameSession session = GameSession.withSpawns(
                "ACT303",
                GameMode.TWO_PLAYER_ONLINE,
                configWith(6, 6, 150, 100, true),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(1, 2))
        );
        assertEquals(1_000L, session.lastActivityEpochMs());

        // Rejected in LOBBY
        assertThrows(IllegalRoomStateException.class, () -> session.submitPlan(0, "done", 2_000L));
        assertEquals(1_000L, session.lastActivityEpochMs());

        session.joinSecondPlayer("Bob", "tok-1", 3_000L);
        assertEquals(3_000L, session.lastActivityEpochMs());

        // Rejected syntax error in INIT_PLANNING
        assertThrows(InvalidPlanException.class, () -> session.submitPlan(0, "move north", 4_000L));
        assertEquals(3_000L, session.lastActivityEpochMs());

        // Valid submissions advance to REVISION at 5_000L
        session.submitPlan(0, "invest 10\ndone", 4_500L);
        session.submitPlan(1, "shoot down 120\ndone", 5_000L);
        assertEquals(TurnPhase.REVISION, session.phase());
        assertEquals(5_000L, session.lastActivityEpochMs());

        // Rejected non-active seat in REVISION
        assertThrows(IllegalRoomStateException.class, () -> session.submitPlan(1, "invest 5\ndone", 6_000L));
        assertEquals(5_000L, session.lastActivityEpochMs());

        // First revision succeeds (budget 150 -> 50)
        session.submitPlan(0, "invest 5\ndone", 6_500L);
        assertEquals(6_500L, session.lastActivityEpochMs());

        // Rejected insufficient revision budget (50 < 100)
        assertThrows(IllegalRoomStateException.class, () -> session.submitPlan(0, "done", 7_000L));
        assertEquals(6_500L, session.lastActivityEpochMs());

        // Rejected during EXECUTING
        session.executeTurn(0, 8_000L);
        assertEquals(8_000L, session.lastActivityEpochMs());
        assertThrows(IllegalRoomStateException.class, () -> session.submitPlan(0, "done", 9_000L));
        assertEquals(8_000L, session.lastActivityEpochMs());

        // Advance to GAME_OVER (Seat 1 shoots Seat 0 City Center) and verify rejected submitPlan leaves timestamp unchanged
        session.stepExecution(8_600L); // invest 5
        session.stepExecution(9_200L); // done -> Seat 1 REVISION
        session.executeTurn(1, 9_300L);
        session.stepExecution(9_900L); // Seat 1 shoot down 100 -> GAME_OVER
        assertEquals(TurnPhase.GAME_OVER, session.phase());
        long gameOverActivity = session.lastActivityEpochMs();
        assertThrows(IllegalRoomStateException.class, () -> session.submitPlan(0, "done", 99_000L));
        assertEquals(gameOverActivity, session.lastActivityEpochMs());
    }

    @Test
    void summaryViewExposesPublicMetadataAndIsEvictableTracks1mGameOverAnd10mIdle() {
        GameSession lobbySession = GameSession.withSpawns(
                "PUB101",
                GameMode.TWO_PLAYER_ONLINE,
                configWith(8, 10, 150, 100, true),
                null,
                "Alice",
                "secret-tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(1, 2))
        );
        lobbySession.markSeatConnected(0, "secret-tok-0", 1_100L);

        assertNull(lobbySession.finishedEpochMs());
        RoomSummaryItem lobbySummary = lobbySession.summaryView();
        assertEquals("PUB101", lobbySummary.roomId());
        assertEquals(GameMode.TWO_PLAYER_ONLINE, lobbySummary.mode());
        assertEquals(TurnPhase.LOBBY, lobbySummary.phase());
        assertEquals("Alice", lobbySummary.hostName());
        assertNull(lobbySummary.guestName());
        assertNull(lobbySummary.botDifficulty());
        assertEquals(1, lobbySummary.joinedPlayers());
        assertEquals(2, lobbySummary.maxPlayers());
        assertEquals(8, lobbySummary.rows());
        assertEquals(10, lobbySummary.cols());
        assertEquals(0, lobbySummary.realTurn());
        assertEquals(1_000L, lobbySummary.lastActivityEpochMs());
        assertNull(lobbySummary.finishedEpochMs());

        // Not evictable before 10m idle (600_000 ms)
        assertFalse(lobbySession.isEvictable(600_999L, 600_000L, 60_000L));
        // Evictable at exact 10m idle cutoff
        assertTrue(lobbySession.isEvictable(601_000L, 600_000L, 60_000L));

        // Join, play to GAME_OVER -> finishedEpochMs recorded once, evictable after 1m (60_000 ms)
        lobbySession.joinSecondPlayer("Bob", "secret-tok-1", 2_000L);
        lobbySession.submitPlan(0, "shoot up 120\ndone", 3_000L);
        lobbySession.submitPlan(1, "done", 4_000L);
        lobbySession.executeTurn(0, 5_000L);
        lobbySession.stepExecution(6_000L);

        assertEquals(TurnPhase.GAME_OVER, lobbySession.phase());
        assertEquals(6_000L, lobbySession.finishedEpochMs());
        RoomSummaryItem finishedSummary = lobbySession.summaryView();
        assertEquals("Bob", finishedSummary.guestName());
        assertEquals(2, finishedSummary.joinedPlayers());
        assertEquals(6_000L, finishedSummary.finishedEpochMs());

        // Before 1m finished TTL -> keep; at/after 1m -> evictable even well under 10m idle
        assertFalse(lobbySession.isEvictable(65_999L, 600_000L, 60_000L));
        assertTrue(lobbySession.isEvictable(66_000L, 600_000L, 60_000L));
    }

    @Test
    void viewProjectsPrivateVariablesAndExecutingLineOnlyForActiveViewer() {
        GameSession session = GameSession.withSpawns(
                "DBG202",
                GameMode.TWO_PLAYER_ONLINE,
                configWith(8, 8, 10_000, 100, true),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(0, 0), new HexGrid.Coord(5, 5))
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_100L);
        session.submitPlan(0, """
                alpha = 7
                beta = 3
                invest 10
                done
                """, 1_200L);
        session.submitPlan(1, "secret = 99\ndone", 1_300L);

        assertNull(session.viewForSeat(0).currentExecutingLine());
        assertEquals(java.util.Map.of(), session.viewForSeat(0).myVariables());

        session.executeTurn(0, 1_400L);
        assertTrue(session.stepExecution(2_000L)); // executes alpha=7, beta=3, invest 10 (line 3)

        RoomViewResponse activeView = session.viewForSeat(0);
        RoomViewResponse opponentView = session.viewForSeat(1);

        assertEquals(3, activeView.currentExecutingLine());
        assertEquals(java.util.Map.of("alpha", 7, "beta", 3), activeView.myVariables());
        assertNull(opponentView.currentExecutingLine());
        assertEquals(java.util.Map.of(), opponentView.myVariables());

        assertTrue(session.stepExecution(2_600L)); // executes done -> advances to Seat 1 REVISION
        assertEquals(TurnPhase.REVISION, session.phase());
        assertNull(session.viewForSeat(0).currentExecutingLine());
        assertNull(session.viewForSeat(1).currentExecutingLine());
    }

    @Test
    void convertToBotTransitionsTwoPlayerLobbyAndEnforcesStateGuards() {
        GameSession timedLobby = GameSession.withSpawns(
                "FILL01",
                GameMode.TWO_PLAYER_ONLINE,
                new GameConfig(8, 8, 25, 60, 10_000, 100, 100, 1_000_000, 5, false, 10_000),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(0, 0), new HexGrid.Coord(5, 5))
        );

        assertThrows(RoomAccessDeniedException.class,
                () -> timedLobby.convertToBot(1, BotDifficulty.HARD, 1_500L));
        assertEquals(GameMode.TWO_PLAYER_ONLINE, timedLobby.mode());
        assertEquals(TurnPhase.LOBBY, timedLobby.phase());

        timedLobby.convertToBot(0, BotDifficulty.HARD, 2_000L);
        assertEquals(GameMode.ONE_PLAYER_BOT, timedLobby.mode());
        assertEquals(TurnPhase.INIT_PLANNING, timedLobby.phase());
        assertEquals(2_000L + 25_000L, timedLobby.phaseDeadlineEpochMs());
        assertTrue(timedLobby.seat(1).isBot());
        assertEquals("HexBot (Hard)", timedLobby.seat(1).displayName());
        assertEquals(BotDifficulty.HARD, timedLobby.seat(1).botDifficulty());

        // Cannot convert again once already ONE_PLAYER_BOT / INIT_PLANNING
        assertThrows(IllegalRoomStateException.class,
                () -> timedLobby.convertToBot(0, BotDifficulty.EASY, 2_500L));
    }

    @Test
    void postMatchStatsAndRevealedPlansStayNullUntilGameOverThenRematchResetsRoomCleanly() {
        GameSession session = GameSession.withSpawns(
                "REM101",
                GameMode.TWO_PLAYER_ONLINE,
                configWith(6, 6, 10_000, 100, true),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(1, 2))
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_100L);
        String seat0Plan = "invest 40\ncollect 10\nshoot up 100\ndone";
        String seat1Plan = "invest 20\ndone";
        session.submitPlan(0, seat0Plan, 1_200L);
        session.submitPlan(1, seat1Plan, 1_300L);

        assertNull(session.viewForSeat(0).postMatchStats());
        assertNull(session.viewForSeat(0).revealedPlans());
        assertNull(session.viewForSeat(1).postMatchStats());
        assertNull(session.viewForSeat(1).revealedPlans());
        assertThrows(IllegalRoomStateException.class, () -> session.rematch(0, 1_350L));

        session.executeTurn(0, 1_400L);
        session.setPlayback(0, false, PlaybackSpeed.X4, 1_450L);
        assertTrue(session.stepExecution(2_000L)); // invest 40
        assertNull(session.viewForSeat(0).postMatchStats());
        assertNull(session.viewForSeat(0).revealedPlans());

        assertTrue(session.stepExecution(2_600L)); // collect 10
        assertTrue(session.stepExecution(3_200L)); // shoot up 100 -> defeats Seat 1 City Center

        assertEquals(TurnPhase.GAME_OVER, session.phase());
        assertNotNull(session.finishedEpochMs());

        RoomViewResponse finalView = session.viewForSeat(0);
        assertEquals("SNAPSHOT", finalView.kind());
        assertNotNull(finalView.postMatchStats());
        assertEquals(2, finalView.postMatchStats().players().size());
        var seat0Stats = finalView.postMatchStats().players().get(0);
        assertEquals(1, seat0Stats.shotsFired());
        assertEquals(100L, seat0Stats.totalDamageDealt());
        assertEquals(40L, seat0Stats.totalInvested());
        assertEquals(10L, seat0Stats.totalCollected());
        assertTrue(seat0Stats.peakOwnedRegions() >= 1);
        assertTrue(seat0Stats.peakBudget() >= 10_000);

        assertNotNull(finalView.revealedPlans());
        assertEquals(seat0Plan, finalView.revealedPlans().get(0));
        assertEquals(seat1Plan, finalView.revealedPlans().get(1));

        // Near eviction window: rematch cancels eviction timer, preserves human drafts, resets speed, stats & privacy
        session.rematch(1, 60_000L);
        session.rematch(0, 60_000L);
        assertEquals(TurnPhase.INIT_PLANNING, session.phase());
        assertEquals(PlaybackSpeed.X1, session.speed());
        assertNull(session.finishedEpochMs());
        assertFalse(session.isEvictable(65_000L, 600_000L, 60_000L));

        RoomViewResponse rematchView0 = session.viewForSeat(0);
        RoomViewResponse rematchView1 = session.viewForSeat(1);
        assertEquals(seat0Plan, rematchView0.myPlan());
        assertEquals(seat1Plan, rematchView1.myPlan());
        assertFalse(session.seat(0).hasSubmittedInitialPlan());
        assertFalse(session.seat(1).hasSubmittedInitialPlan());
        assertNull(rematchView0.postMatchStats());
        assertNull(rematchView0.revealedPlans());
        assertEquals(0, rematchView0.realTurn());
        assertNull(rematchView0.winnerSeat());
    }

    @Test
    void stateSeqAndEventSeqAdvanceMonotonicallyIncludingRepeatedIdenticalMessages() {
        GameSession session = GameSession.withSpawns(
                "SEQ303",
                GameMode.ONE_PLAYER_BOT,
                configWith(6, 6, 10_000, 100, true),
                BotDifficulty.EASY,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(0, 0), new HexGrid.Coord(5, 5))
        );
        long s0 = session.viewForSeat(0).stateSeq();

        session.submitPlan(0, "done", 1_100L);
        long s1 = session.viewForSeat(0).stateSeq();
        assertTrue(s1 > s0);

        session.executeTurn(0, 1_200L);
        long s2 = session.viewForSeat(0).stateSeq();
        assertTrue(s2 > s1);

        // Seat 0 emits "Seat 0 finished construction plan" and Seat 1 bot executes turn 1
        assertTrue(session.stepExecution(1_800L));
        long s3 = session.viewForSeat(0).stateSeq();
        assertTrue(s3 > s2);

        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(10_000L);
        }
        // Turn 2: Seat 0 again executes "done" -> identical message must still receive a higher seq
        session.executeTurn(0, 20_000L);
        assertTrue(session.stepExecution(20_600L));

        List<TurnEventView> doneEvents = session.viewForSeat(0).recentEvents().stream()
                .filter(e -> e.seatIndex() == 0 && e.type().equals("DONE"))
                .toList();
        assertEquals(2, doneEvents.size());
        assertEquals(doneEvents.get(0).message(), doneEvents.get(1).message());
        assertTrue(doneEvents.get(1).seq() > doneEvents.get(0).seq());
    }

    @Test
    void playerDisconnectTriggersForfeitVictoryAndRevokesTokenAfterGrace() {
        GameSession session = GameSession.withSpawns(
                "DSC101",
                GameMode.TWO_PLAYER_ONLINE,
                configWith(8, 8, 10_000, 100, true),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(6, 6))
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_050L);
        session.submitPlan(0, "invest 20\ndone", 1_100L);
        session.submitPlan(1, "invest 30\ndone", 1_150L);
        assertEquals(TurnPhase.REVISION, session.phase());

        assertTrue(session.markSeatDisconnected(1, "tok-1", 2_000L, 60_000L, 10_000L, 60_000L));
        assertFalse(session.seat(1).isConnected());
        assertEquals(62_000L, session.seat(1).disconnectDeadlineEpochMs());

        // Before 60s grace expires, still REVISION
        var before = session.processPresenceAndTimeouts(61_999L, 60_000L);
        assertFalse(before.stateChanged());
        assertEquals(TurnPhase.REVISION, session.phase());

        // At 62_000ms, Seat 1 forfeits -> Seat 0 wins
        var after = session.processPresenceAndTimeouts(62_000L, 60_000L);
        assertTrue(after.stateChanged());
        assertEquals(List.of("tok-1"), after.revokedTokens());
        assertEquals(TurnPhase.GAME_OVER, session.phase());
        assertEquals(0, session.winnerSeat().orElseThrow());

        RoomViewResponse seat0View = session.viewForSeat(0);
        assertTrue(seat0View.forfeitedByDisconnect());
        assertTrue(seat0View.canContinueVsBot());
        assertEquals(0, seat0View.winnerSeat());

        RoomViewResponse specView = session.viewForSeat(SeatPrincipal.SPECTATOR_SEAT);
        assertTrue(specView.forfeitedByDisconnect());
        assertFalse(specView.canContinueVsBot());
    }

    @Test
    void playerReconnectBeforeGraceCancelsForfeitAndAbandonedDeadlines() {
        GameSession session = GameSession.withSpawns(
                "REC102",
                GameMode.TWO_PLAYER_ONLINE,
                configWith(8, 8, 10_000, 100, true),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(6, 6))
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_050L);
        session.submitPlan(0, "done", 1_100L);
        session.submitPlan(1, "done", 1_150L);

        assertTrue(session.markSeatDisconnected(1, "tok-1", 2_000L, 60_000L, 10_000L, 60_000L));
        assertTrue(session.markSeatConnected(1, "tok-1", 30_000L));
        assertTrue(session.seat(1).isConnected());
        assertNull(session.seat(1).disconnectDeadlineEpochMs());

        var outcome = session.processPresenceAndTimeouts(70_000L, 60_000L);
        assertFalse(outcome.stateChanged());
        assertEquals(TurnPhase.REVISION, session.phase());
    }

    @Test
    void continueVsBotResumesFromPreForfeitPhaseWithFreshBotScript() {
        GameSession session = GameSession.withSpawns(
                "BOT202",
                GameMode.TWO_PLAYER_ONLINE,
                configWith(8, 8, 10_000, 100, true),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(6, 6))
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_050L);
        session.submitPlan(0, "invest 20\ndone", 1_100L);
        String humanOpponentPlan = "invest 40\ndone";
        session.submitPlan(1, humanOpponentPlan, 1_150L);

        int seat0BudgetBefore = session.engine().player(0).budget();
        session.markSeatDisconnected(1, "tok-1", 2_000L, 60_000L, 10_000L, 60_000L);
        session.processPresenceAndTimeouts(62_000L, 60_000L);
        assertEquals(TurnPhase.GAME_OVER, session.phase());

        session.continueVsBot(0, BotDifficulty.HARD, 65_000L);

        assertEquals(GameMode.ONE_PLAYER_BOT, session.mode());
        assertEquals(TurnPhase.REVISION, session.phase());
        assertTrue(session.seat(1).isBot());
        assertEquals(com.hexscript.bot.BotPlanLibrary.planSource(BotDifficulty.HARD), session.seat(1).planSource());
        assertFalse(humanOpponentPlan.equals(session.seat(1).planSource()));
        assertNull(session.finishedEpochMs());
        assertEquals(seat0BudgetBefore, session.engine().player(0).budget());

        RoomViewResponse resumedView = session.viewForSeat(0);
        assertFalse(resumedView.forfeitedByDisconnect());
        assertFalse(resumedView.canContinueVsBot());
        assertNull(resumedView.revealedPlans());
        assertNull(resumedView.winnerSeat());
    }

    @Test
    void seat1ContinueVsBotAllowsPlaybackUpdatesOwnerActivityAndEnablesSpectators() {
        GameSession session = GameSession.withSpawns(
                "S1BOT",
                GameMode.TWO_PLAYER_ONLINE,
                configWith(8, 8, 10_000, 100, true),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(6, 6))
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_050L);
        session.submitPlan(0, "invest 20\ndone", 1_100L);
        session.submitPlan(1, "invest 30\ndone", 1_150L);

        // Seat 0 forfeits -> Seat 1 wins & continues vs Bot
        session.markSeatDisconnected(0, "tok-0", 2_000L, 60_000L, 10_000L, 60_000L);
        session.processPresenceAndTimeouts(62_000L, 60_000L);
        assertEquals(1, session.winnerSeat().orElseThrow());

        session.continueVsBot(1, BotDifficulty.NORMAL, 65_000L);
        assertTrue(session.summaryView().allowSpectators());
        assertEquals(BotDifficulty.NORMAL, session.summaryView().botDifficulty());

        // Seat 1 can control playback during bot EXECUTING and refreshes ownerLastActivityEpochMs
        session.setPlayback(1, true, PlaybackSpeed.X2, 75_000L);
        assertEquals(75_000L, session.ownerLastActivityEpochMs());
    }

    @Test
    void continueVsBotFromSubmittedInitPlanningStartsTurnAndMidExecutingPreservesCursorAndClearsAbandoned() {
        // Case A: INIT_PLANNING where Seat 0 already submitted before Seat 1 forfeited
        GameSession initSession = GameSession.withSpawns(
                "INI01",
                GameMode.TWO_PLAYER_ONLINE,
                configWith(8, 8, 10_000, 100, true),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(6, 6))
        );
        initSession.joinSecondPlayer("Bob", "tok-1", 1_050L);
        initSession.submitPlan(0, "invest 20\ndone", 1_100L);

        initSession.markSeatDisconnected(1, "tok-1", 2_000L, 60_000L, 10_000L, 60_000L);
        initSession.markSeatDisconnected(0, "tok-0", 2_500L, 60_000L, 10_000L, 60_000L);
        initSession.processPresenceAndTimeouts(62_000L, 60_000L);
        assertEquals(TurnPhase.GAME_OVER, initSession.phase());

        initSession.continueVsBot(0, BotDifficulty.EASY, 63_000L);
        assertEquals(TurnPhase.REVISION, initSession.phase());
        assertNull(initSession.evictionDeadlineEpochMs(600_000L, 60_000L));

        // Case B: Mid-EXECUTING keeps EXECUTING phase instead of reverting to REVISION
        GameSession execSession = GameSession.withSpawns(
                "EXE01",
                GameMode.TWO_PLAYER_ONLINE,
                configWith(8, 8, 10_000, 100, true),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(6, 6))
        );
        execSession.joinSecondPlayer("Bob", "tok-1", 1_050L);
        execSession.submitPlan(0, "invest 20\ninvest 20\ndone", 1_100L);
        execSession.submitPlan(1, "done", 1_150L);
        execSession.executeTurn(0, 1_200L);
        execSession.stepExecution(1_800L); // still EXECUTING on Seat 0

        execSession.markSeatDisconnected(1, "tok-1", 2_000L, 60_000L, 10_000L, 60_000L);
        execSession.processPresenceAndTimeouts(62_000L, 60_000L);
        assertEquals(TurnPhase.GAME_OVER, execSession.phase());

        execSession.continueVsBot(0, BotDifficulty.EASY, 63_000L);
        assertEquals(TurnPhase.EXECUTING, execSession.phase());
        assertEquals(0, execSession.activeSeatIndex());
    }

    @Test
    void matchTransitionsToGameOverAtMaxTurnsWithPostMatchStatsAndDrawSupport() {
        GameConfig limit1 = new GameConfig(
                8, 8, 30, 60, 10_000, 100, 100, 1_000_000, 0, true, 10_000, 3, 1);
        GameSession drawSession = GameSession.withSpawns(
                "DRAW01",
                GameMode.TWO_PLAYER_ONLINE,
                limit1,
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(0, 0), new HexGrid.Coord(5, 5))
        );
        drawSession.joinSecondPlayer("Bob", "tok-1", 1_050L);
        drawSession.submitPlan(0, "done", 1_100L);
        drawSession.submitPlan(1, "done", 1_150L);

        // Seat 0 Turn 1
        drawSession.executeTurn(0, 1_200L);
        drawSession.stepExecution(1_800L);
        assertEquals(TurnPhase.REVISION, drawSession.phase());
        assertEquals(1, drawSession.activeSeatIndex());

        // Seat 1 Turn 1 -> wrapping past maxTurns=1 should end match in Draw
        drawSession.executeTurn(1, 1_900L);
        drawSession.stepExecution(2_500L);
        assertEquals(TurnPhase.GAME_OVER, drawSession.phase());
        RoomViewResponse view = drawSession.viewForSeat(0);
        assertNull(view.winnerSeat());
        assertNotNull(view.postMatchStats());
        assertNotNull(view.revealedPlans());
    }

    @Test
    void stepSinglePlaybackAdvancesOneActionWhenPausedEvenInInstantAndRejectsInvalidStates() {
        GameSession session = GameSession.withSpawns(
                "STP01",
                GameMode.TWO_PLAYER_ONLINE,
                configWith(8, 8, 10_000, 100, true),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(0, 0), new HexGrid.Coord(5, 5))
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_050L);
        session.submitPlan(0, "invest 10\ninvest 10\ndone", 1_100L);
        session.submitPlan(1, "done", 1_150L);

        // Cannot step outside EXECUTING
        assertThrows(IllegalRoomStateException.class, () -> session.stepSinglePlayback(0, 1_200L));

        session.executeTurn(0, 1_200L);
        // Cannot step when not paused
        assertThrows(IllegalRoomStateException.class, () -> session.stepSinglePlayback(0, 1_250L));

        // Pause and set speed to INSTANT; step must still execute only 1 action
        session.setPlayback(0, true, PlaybackSpeed.INSTANT, 1_300L);
        // Non-active seat rejected in 2P Online
        assertThrows(IllegalRoomStateException.class, () -> session.stepSinglePlayback(1, 1_320L));

        session.stepSinglePlayback(0, 1_350L);
        assertEquals(TurnPhase.EXECUTING, session.phase());
        assertEquals(10_000 - 11, session.engine().player(0).budget());

        session.stepSinglePlayback(0, 1_400L);
        assertEquals(TurnPhase.EXECUTING, session.phase());
        assertEquals(10_000 - 22, session.engine().player(0).budget());

        session.stepSinglePlayback(0, 1_450L);
        assertEquals(TurnPhase.REVISION, session.phase());
        assertEquals(1, session.activeSeatIndex());
    }

    @Test
    void resignEndsMatchImmediatelyWithOpponentAsWinner() {
        GameSession session = GameSession.withSpawns(
                "RSG01",
                GameMode.TWO_PLAYER_ONLINE,
                configWith(8, 8, 10_000, 100, true),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(0, 0), new HexGrid.Coord(5, 5))
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_050L);
        session.submitPlan(0, "done", 1_100L);
        session.submitPlan(1, "done", 1_150L);

        session.resign(1, 1_200L);

        assertEquals(TurnPhase.GAME_OVER, session.phase());
        RoomViewResponse view = session.viewForSeat(0);
        assertEquals(0, view.winnerSeat());
        assertTrue(view.recentEvents().stream()
                .anyMatch(e -> "DEFEAT".equals(e.type()) && e.message().contains("Resigned")));
    }

    @Test
    void twoPlayerRematchRequiresBothSeatsReadyAndRejectsDisconnectedOpponent() {
        GameSession session = GameSession.withSpawns(
                "RM2P1",
                GameMode.TWO_PLAYER_ONLINE,
                configWith(8, 8, 10_000, 100, true),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(0, 0), new HexGrid.Coord(5, 5))
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_050L);
        session.submitPlan(0, "done", 1_100L);
        session.submitPlan(1, "done", 1_150L);
        session.resign(1, 1_200L);

        // Seat 0 requests rematch -> waits for Seat 1
        session.rematch(0, 1_300L);
        assertEquals(TurnPhase.GAME_OVER, session.phase());
        assertEquals(List.of(true, false), session.viewForSeat(0).rematchReady());

        // If Seat 1 disconnects during GAME_OVER, Seat 1 rematch or Seat 0 retry is rejected
        session.markSeatDisconnected(1, "tok-1", 1_400L, 60_000L, 10_000L, 60_000L);
        IllegalRoomStateException ex = assertThrows(IllegalRoomStateException.class, () -> session.rematch(0, 1_500L));
        assertEquals("OPPONENT_DISCONNECTED", ex.errorCode());
        IllegalRoomStateException callerEx = assertThrows(IllegalRoomStateException.class, () -> session.rematch(1, 1_550L));
        assertEquals("CALLER_DISCONNECTED", callerEx.errorCode());
        assertNotNull(session.seat(1).disconnectDeadlineEpochMs());

        // Seat 1 reconnects and accepts rematch -> resets cleanly & clears disconnect deadlines
        session.markSeatConnected(1, "tok-1", 1_600L);
        session.rematch(1, 1_700L);
        assertEquals(TurnPhase.INIT_PLANNING, session.phase());
        assertEquals(List.of(false, false), session.viewForSeat(0).rematchReady());
        assertNull(session.seat(1).disconnectDeadlineEpochMs());
    }

    @Test
    void twoConsecutiveRevisionTimeoutsEnableAutoPlay() {
        GameConfig timed = new GameConfig(8, 8, 10, 10, 10_000, 100, 100, 1_000_000, 5, false, 10_000);
        GameSession session = GameSession.withSpawns(
                "AFK01",
                GameMode.TWO_PLAYER_ONLINE,
                timed,
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(0, 0), new HexGrid.Coord(5, 5))
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_050L);
        session.submitPlan(0, "done", 1_100L);
        session.submitPlan(1, "done", 1_150L);
        // Now in REVISION for Seat 0
        assertEquals(TurnPhase.REVISION, session.phase());
        assertEquals(0, session.activeSeatIndex());

        // 1st revision timeout -> executes Seat 0, Seat 0 still manual
        long deadline1 = session.phaseDeadlineEpochMs();
        session.checkDeadline(deadline1);
        assertFalse(session.seat(0).isAutoPlay());

        // Finish Seat 0 execution -> Seat 1 revision
        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(deadline1 + 100L);
        }
        session.executeTurn(1, deadline1 + 200L);
        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(deadline1 + 300L);
        }

        // Now Seat 0's 2nd REVISION -> let it timeout again
        assertEquals(TurnPhase.REVISION, session.phase());
        assertEquals(0, session.activeSeatIndex());
        long deadline2 = session.phaseDeadlineEpochMs();
        session.checkDeadline(deadline2);
        assertTrue(session.seat(0).isAutoPlay());
    }

    @Test
    void zombieSpectatorWithoutWebSocketIsEvictedAfterGracePeriod() {
        GameSession session = GameSession.withSpawns(
                "ZMB01",
                GameMode.ONE_PLAYER_BOT,
                configWith(8, 8, 10_000, 100, true),
                BotDifficulty.EASY,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(0, 0), new HexGrid.Coord(5, 5)),
                true
        );
        session.addSpectator("spec-zombie", "Lurker", 1_500L);
        assertEquals(1, session.spectatorCount());

        // Before 10s grace expires, still present
        session.processPresenceAndTimeouts(11_499L, 60_000L, 10_000L);
        assertEquals(1, session.spectatorCount());

        // At 10s grace without WS connection, zombie spectator is evicted
        var outcome = session.processPresenceAndTimeouts(11_500L, 60_000L, 10_000L);
        assertEquals(0, session.spectatorCount());
        assertTrue(outcome.revokedTokens().contains("spec-zombie"));
    }

    @Test
    void zombieHumanSeatWithoutWebSocketTriggersForfeitAfterJoinGracePeriod() {
        GameSession session = GameSession.withSpawns(
                "ZMB02",
                GameMode.TWO_PLAYER_ONLINE,
                configWith(8, 8, 10_000, 100, true),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(0, 0), new HexGrid.Coord(5, 5)),
                true
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_050L);
        session.markSeatConnected(0, "tok-0", 1_100L);
        // Bob (seat 1) never connects via WS
        session.submitPlan(0, "done", 1_200L);
        session.submitPlan(1, "done", 1_300L);
        assertEquals(TurnPhase.REVISION, session.phase());

        // Before 90s join-WS grace expires, still REVISION
        var before = session.processPresenceAndTimeouts(91_049L, 60_000L);
        assertFalse(before.stateChanged());
        assertEquals(TurnPhase.REVISION, session.phase());

        // At 90s after join, Bob forfeits for never opening WebSocket
        var after = session.processPresenceAndTimeouts(91_050L, 60_000L);
        assertTrue(after.stateChanged());
        assertEquals(TurnPhase.GAME_OVER, session.phase());
        assertEquals(0, session.winnerSeat().orElseThrow());
        assertTrue(after.revokedTokens().contains("tok-1"));
    }

    @Test
    void replayAtGameOverRecordsPostActionTileAndCrewDeltas() {
        GameSession session = GameSession.withSpawns(
                "RPLY1",
                GameMode.ONE_PLAYER_BOT,
                configWith(6, 6, 10_000, 100, true),
                BotDifficulty.EASY,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(4, 4)),
                false
        );
        session.submitPlan(0, "move up\ninvest 40\ndone", 1_100L);
        session.executeTurn(0, 1_200L);
        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(1_300L);
        }
        if (session.phase() != TurnPhase.GAME_OVER) {
            session.resign(0, 1_400L);
        }

        var replay = session.replayAtGameOver(1_500L);
        var investEv = replay.events().stream()
                .filter(e -> e.seatIndex() == 0 && "INVEST".equals(e.type()))
                .findFirst()
                .orElseThrow();
        assertEquals(40, investEv.tileDepositAfter());
        assertEquals(0, investEv.tileOwnerAfter());
        assertEquals("TERRITORY", investEv.tileTypeAfter());
        assertEquals(1, investEv.crewRowAfter());
        assertEquals(2, investEv.crewColAfter());
    }

    @Test
    void unconnectedRoomIsEvictableAfterNinetySecondsAndGuestJoinClearsHostAbandonment() {
        GameSession botSession = GameSession.withSpawns(
                "ZMB101",
                GameMode.ONE_PLAYER_BOT,
                configWith(6, 6, 10_000, 100, true),
                BotDifficulty.EASY,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(4, 4)),
                false
        );
        assertNull(botSession.evictionReason(600_000L, 60_000L));
        assertFalse(botSession.isEvictable(90_999L, 600_000L, 60_000L));
        assertTrue(botSession.isEvictable(91_000L, 600_000L, 60_000L));

        GameSession lobby = GameSession.withSpawns(
                "ZMB102",
                GameMode.TWO_PLAYER_ONLINE,
                configWith(6, 6, 10_000, 100, true),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(4, 4)),
                false
        );
        lobby.markSeatConnected(0, "tok-0", 1_500L);
        lobby.markSeatDisconnected(0, "tok-0", 2_000L, 60_000L, 10_000L, 120_000L);
        assertEquals("ABANDONED", lobby.evictionReason(600_000L, 60_000L));

        lobby.joinSecondPlayer("Bob", "tok-1", 3_000L);
        assertNull(lobby.evictionReason(600_000L, 60_000L));
        assertFalse(lobby.isEvictable(125_000L, 600_000L, 60_000L));
    }

    @Test
    void replayAtGameOverSetsRuinClaimedWhenBountyCollected() {
        GameConfig terrainCfg = new GameConfig(6, 6, 30, 60, 10_000, 100, 100, 1_000_000, 5, true, 10_000, 1, 100, true, false, 0);
        GameSession session = GameSession.withSpawns(
                "RUIN01",
                GameMode.ONE_PLAYER_BOT,
                terrainCfg,
                BotDifficulty.EASY,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(5, 5)),
                false
        );
        var upCoord = HexGrid.step(6, 6, 2, 2, com.hexscript.lang.Direction.UP).orElseThrow();
        session.engine().territory().regionAt(upCoord.row(), upCoord.col()).setTerrain(com.hexscript.engine.Terrain.RUIN);
        session.submitPlan(0, "move up\ndone", 1_100L);
        session.executeTurn(0, 1_200L);
        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(1_300L);
        }
        if (session.phase() != TurnPhase.GAME_OVER) {
            session.resign(0, 1_400L);
        }
        var replay = session.replayAtGameOver(1_500L);
        assertTrue(replay.events().stream().anyMatch(e -> "MOVE".equals(e.type()) && Boolean.TRUE.equals(e.ruinClaimed())));
    }

    @Test
    void onePlayerFogMatchDefaultsAllowSpectatorsFalse() {
        GameConfig fogCfg = new GameConfig(8, 8, 30, 60, 5000, 100, 50, 100_000, 5, true, 10_000, 2, 100, false, true, 0);
        GameSession fogSession = GameSession.withSpawns(
                "1PFOG1", GameMode.ONE_PLAYER_BOT, fogCfg, BotDifficulty.NORMAL,
                "Alice", "tok-0", 1_000L, List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(6, 6))
        );
        assertFalse(fogSession.summaryView().allowSpectators());

        GameConfig clearCfg = new GameConfig(8, 8, 30, 60, 5000, 100, 50, 100_000, 5, true, 10_000, 2, 100, false, false, 0);
        GameSession clearDefaultSession = GameSession.withSpawns(
                "1PCLR1", GameMode.ONE_PLAYER_BOT, clearCfg, BotDifficulty.NORMAL,
                "Alice", "tok-0", 1_000L, List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(6, 6))
        );
        assertTrue(clearDefaultSession.summaryView().allowSpectators());

        GameSession clearExplicitFalse = GameSession.withSpawns(
                "1PCLR2", GameMode.ONE_PLAYER_BOT, clearCfg, BotDifficulty.NORMAL,
                "Alice", "tok-0", 1_000L, List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(6, 6)), false
        );
        assertFalse(clearExplicitFalse.summaryView().allowSpectators());
    }

    @Test
    void convertToBotContinueVsBotAndDisconnectForfeitPreserveFogOfWar() {
        GameConfig fogCfg = new GameConfig(8, 8, 30, 60, 5000, 100, 50, 100_000, 5, true, 10_000, 4, 100, false, true, 0);
        // 1. convertToBot in Fog preserves allowSpectators == false
        GameSession lobbySession = GameSession.withSpawns(
                "CVBFOG", GameMode.TWO_PLAYER_ONLINE, fogCfg, null,
                "Alice", "tok-0", 1_000L, List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(6, 6)), false
        );
        lobbySession.convertToBot(0, BotDifficulty.NORMAL, 1_100L);
        assertFalse(lobbySession.summaryView().allowSpectators());

        // 2. Disconnect forfeit in Fog keeps board & plans masked while continueVsBot is available
        GameSession duelSession = GameSession.withSpawns(
                "FORFFOG", GameMode.TWO_PLAYER_ONLINE, fogCfg, null,
                "Alice", "tok-0", 1_000L, List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(6, 6)), false
        );
        duelSession.joinSecondPlayer("Bob", "tok-1", 1_100L);
        duelSession.submitPlan(0, "done", 1_200L);
        duelSession.submitPlan(1, "invest 10\ndone", 1_300L);
        duelSession.markSeatDisconnected(1, "tok-1", 2_000L, 60_000L, 10_000L, 60_000L);
        duelSession.processPresenceAndTimeouts(62_000L, 60_000L);
        assertEquals(TurnPhase.GAME_OVER, duelSession.phase());

        RoomViewResponse forfeitView = duelSession.viewForSeat(0);
        assertNull(forfeitView.revealedPlans());
        assertNull(forfeitView.postMatchStats());
        assertThrows(IllegalStateException.class, () -> duelSession.replayAtGameOver(62_500L));
        var bobCenterTile = forfeitView.tiles().stream()
                .filter(t -> t.row() == 6 && t.col() == 6)
                .findFirst().orElseThrow();
        assertEquals("FOG", bobCenterTile.visibility());

        // 3. continueVsBot preserves allowSpectators == false in Fog
        duelSession.continueVsBot(0, BotDifficulty.EASY, 63_000L);
        assertFalse(duelSession.summaryView().allowSpectators());

        // 4. Natural resign marks caller defeated and reveals plans
        duelSession.resign(0, 64_000L);
        RoomViewResponse resignView = duelSession.viewForSeat(0);
        assertTrue(resignView.players().get(0).defeated());
        assertNotNull(resignView.revealedPlans());
    }

    @Test
    void unattendedAutoPlayMaxTurnsZeroAndSeat1AutoPlayDoNotPinOwnerActivityForever() {
        GameConfig unlimitedTurnsCfg = new GameConfig(6, 6, 30, 60, 5000, 100, 50, 100_000, 5, true, 10_000, 2, 0, false, false, 0);
        GameSession stalemateSession = GameSession.withSpawns(
                "AUTOCAP", GameMode.TWO_PLAYER_ONLINE, unlimitedTurnsCfg, null,
                "Alice", "tok-0", 1_000L, List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(4, 4)), false
        );
        stalemateSession.joinSecondPlayer("Bob", "tok-1", 1_100L);
        stalemateSession.submitPlan(0, "done", 1_200L);
        stalemateSession.submitPlan(1, "done", 1_300L);
        stalemateSession.setAutoPlay(1, true, 1_350L);
        stalemateSession.setAutoPlay(0, true, 1_400L);

        long t = 2_000L;
        for (int i = 0; i < 65 && stalemateSession.phase() != TurnPhase.GAME_OVER; i++) {
            t += 1_000L;
            if (stalemateSession.phase() == TurnPhase.EXECUTING) {
                stalemateSession.stepExecution(t);
            }
        }
        long activityAfterCap = stalemateSession.ownerLastActivityEpochMs();
        // Further ticks far in the future should NOT refresh ownerLastActivityEpochMs beyond the unattended cap
        t += 700_000L;
        if (stalemateSession.phase() == TurnPhase.EXECUTING) {
            stalemateSession.stepExecution(t);
        }
        assertEquals(activityAfterCap, stalemateSession.ownerLastActivityEpochMs());
        assertTrue(stalemateSession.isEvictable(t, 600_000L, 60_000L));

        // 2P: Seat 1 Auto-Play must not refresh Seat 0 ownerLastActivityEpochMs
        GameSession twoPlayer = GameSession.withSpawns(
                "AUTO2P", GameMode.TWO_PLAYER_ONLINE, configWith(6, 6, 5000, 100, true), null,
                "Alice", "tok-0", 1_000L, List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(4, 4)), false
        );
        twoPlayer.joinSecondPlayer("Bob", "tok-1", 1_100L);
        twoPlayer.submitPlan(0, "done", 1_200L);
        twoPlayer.submitPlan(1, "done", 1_300L);
        twoPlayer.setAutoPlay(1, true, 1_400L);
        long ownerBefore = twoPlayer.ownerLastActivityEpochMs();
        twoPlayer.executeTurn(0, 1_500L);
        long ownerAfterTurn0 = twoPlayer.ownerLastActivityEpochMs();
        assertTrue(ownerAfterTurn0 >= ownerBefore);
        while (twoPlayer.phase() == TurnPhase.EXECUTING) {
            twoPlayer.stepExecution(500_000L);
        }
        assertEquals(ownerAfterTurn0, twoPlayer.ownerLastActivityEpochMs());
    }

    @Test
    void continueVsBotAfterSeat0DisconnectDoesNotRefreshIdleActivityFromBotAutoPlay() {
        GameSession session = GameSession.withSpawns(
                "CVBIDL",
                GameMode.TWO_PLAYER_ONLINE,
                configWith(6, 6, 10_000, 100, true),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(4, 4))
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_100L);
        session.submitPlan(0, "done", 1_200L);
        session.submitPlan(1, "done", 1_300L);
        session.markSeatDisconnected(0, "tok-0", 2_000L, 60_000L, 10_000L, 60_000L);
        session.processPresenceAndTimeouts(62_000L, 60_000L);
        session.continueVsBot(1, BotDifficulty.EASY, 63_000L);

        // Seat 0 is now a bot (autoPlay == true), Seat 1 is human (autoPlay == false).
        // Bot executing turns at t=700_000L must NOT keep ownerLastActivityEpochMs refreshed forever.
        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(700_000L);
        }
        assertTrue(session.isEvictable(700_000L, 600_000L, 60_000L));
    }

    @Test
    void instantPlaybackCapsActionsPerSchedulerTick() {
        GameConfig heavyConfig = new GameConfig(8, 8, 30, 60, 10_000, 100, 50, 100_000, 5, true, 5_000, 1, 100, false, false, 0);
        GameSession session = GameSession.withSpawns(
                "INSTCAP",
                GameMode.ONE_PLAYER_BOT,
                heavyConfig,
                BotDifficulty.EASY,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(6, 6))
        );
        session.setPlayback(0, null, com.hexscript.room.PlaybackSpeed.INSTANT, 1_050L);
        session.submitPlan(0, "i = 0\nwhile (i < 1200) {\n invest 0\n i = i + 1\n}\ndone", 1_100L);
        session.executeTurn(0, 1_200L);

        assertTrue(session.stepExecutionIfDue(1_300L));
        assertEquals(TurnPhase.EXECUTING, session.phase());
        assertEquals(0, session.engine().activeSeatIndex());

        assertTrue(session.stepExecutionIfDue(1_400L));
        assertEquals(1, session.engine().activeSeatIndex());

        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(1_500L);
        }
        assertEquals(TurnPhase.REVISION, session.phase());
    }

    @Test
    void defaultTwoPlayerOnlineDisconnectForfeitSuppressesPlansStatsAndReplay() {
        GameConfig clearCfg = new GameConfig(8, 8, 30, 60, 5000, 100, 50, 100_000, 5, true, 10_000, 4, 100, false, false, 0);
        GameSession duel = GameSession.withSpawns(
                "FORFCLR", GameMode.TWO_PLAYER_ONLINE, clearCfg, null,
                "Alice", "tok-0", 1_000L, List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(6, 6)), true
        );
        duel.joinSecondPlayer("Bob", "tok-1", 1_100L);
        duel.submitPlan(0, "done", 1_200L);
        duel.submitPlan(1, "invest 15\ndone", 1_300L);
        duel.markSeatDisconnected(1, "tok-1", 2_000L, 60_000L, 10_000L, 60_000L);
        duel.processPresenceAndTimeouts(62_000L, 60_000L);

        assertEquals(TurnPhase.GAME_OVER, duel.phase());
        RoomViewResponse forfeitView = duel.viewForSeat(0);
        assertNull(forfeitView.revealedPlans());
        assertNull(forfeitView.postMatchStats());
        assertThrows(IllegalStateException.class, () -> duel.replayAtGameOver(62_500L));
    }

    @Test
    void rematchClearsStaleAbandonedDeadlineAndInstantCapturesIntraTurnPeak() {
        GameConfig cfg = new GameConfig(6, 6, 30, 60, 1_000, 1_000, 50, 100_000, 5, true, 10_000, 2, 100, false, false, 0);
        GameSession session = GameSession.withSpawns(
                "REMAT1", GameMode.ONE_PLAYER_BOT, cfg, BotDifficulty.EASY,
                "Alice", "tok-0", 1_000L, List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(4, 4))
        );
        session.setPlayback(0, null, com.hexscript.room.PlaybackSpeed.INSTANT, 1_050L);
        session.submitPlan(0, "collect 500\ninvest 400\ndone", 1_100L);
        session.executeTurn(0, 1_200L);
        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(1_300L);
        }
        session.resign(0, 1_400L);
        assertEquals(TurnPhase.GAME_OVER, session.phase());
        RoomViewResponse endView = session.viewForSeat(0);
        assertTrue(endView.postMatchStats().players().get(0).peakBudget() >= 1_400);

        // Simulate WS disconnect while on GAME_OVER, setting abandonedDeadlineEpochMs, then REST rematch
        session.markSeatDisconnected(0, "tok-0", 1_500L, 60_000L, 10_000L, 60_000L);
        session.rematch(0, 1_600L);
        assertEquals(TurnPhase.INIT_PLANNING, session.phase());
        // Must NOT be evicted when 60s abandoned deadline passes (abandonedDeadlineEpochMs was cleared)
        assertFalse(session.isEvictable(70_000L, 600_000L, 60_000L));
    }

    @Test
    void botDoesNotTriviallyAdaptToHunterWhenInitBudgetIsZero() {
        GameConfig zeroBudgetCfg = new GameConfig(8, 8, 30, 60, 0, 100, 0, 100_000, 5, true, 10_000, 2, 100, false, false, 0);
        GameSession session = GameSession.withSpawns(
                "BOTZ0", GameMode.ONE_PLAYER_BOT, zeroBudgetCfg, BotDifficulty.HARD, com.hexscript.bot.BotPersonality.BALANCED,
                "Alice", "tok-0", 1_000L, List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(6, 6)), true
        );
        session.submitPlan(0, "done", 1_100L);
        session.executeTurn(0, 1_200L);
        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(1_300L);
        }
        assertFalse(session.viewForSeat(0).recentEvents().stream()
                .anyMatch(e -> e.message().contains("Bot adapted to HUNTER")));
    }

    @Test
    void hardBotAdaptsToHunterAtUpdatedThreshold() {
        // With initBudget = 2_000, threshold is Math.max(initBudget * 2, 3_000) = 4_000.
        GameConfig cfg = new GameConfig(8, 8, 180, 60, 2_000, 400, 80, 25_000, 3, true, 10_000, 2, 45, false, false, 0, 10, 0);
        GameSession session = GameSession.withSpawns(
                "HUNTR1", GameMode.ONE_PLAYER_BOT, cfg, BotDifficulty.HARD, com.hexscript.bot.BotPersonality.ECONOMIST,
                "Alice", "tok-0", 1_000L, List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(6, 6)), true
        );
        // Grant bot +2_000 so budget reaches 4_000 (meets threshold of 4_000, well below legacy 3x = 6_000)
        session.engine().player(1).receive(2_000);
        session.submitPlan(0, "done", 1_100L);
        session.executeTurn(0, 1_200L);
        int safety = 0;
        while (session.phase() == TurnPhase.EXECUTING && safety++ < 200) {
            session.stepExecution(1_300L + safety * 400L);
        }
        assertTrue(session.viewForSeat(0).recentEvents().stream()
                .anyMatch(e -> e.seatIndex() == 1 && "PLAN_REVISED".equals(e.type())
                        && e.message().contains("Bot adapted to HUNTER")));
    }

    @Test
    void timedTwoPlayerOnlineRejectsPauseAndStepButAllowsSpeedChange() {
        GameSession timedOnline = GameSession.withSpawns(
                "TIMEDP",
                GameMode.TWO_PLAYER_ONLINE,
                configWith(6, 6, 10_000, 100, false),
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(1, 2))
        );
        assertThrows(IllegalRoomStateException.class,
                () -> timedOnline.setPlayback(0, true, PlaybackSpeed.X2, 1_100L));
        assertFalse(timedOnline.isPaused());

        timedOnline.joinSecondPlayer("Bob", "tok-1", 1_200L);
        timedOnline.submitPlan(0, "invest 1\ndone", 1_300L);
        timedOnline.submitPlan(1, "done", 1_400L);
        timedOnline.executeTurn(0, 1_500L);

        assertThrows(IllegalRoomStateException.class,
                () -> timedOnline.setPlayback(0, true, null, 1_550L));
        assertThrows(IllegalRoomStateException.class,
                () -> timedOnline.stepSinglePlayback(0, 1_560L));
        timedOnline.setPlayback(0, false, PlaybackSpeed.INSTANT, 1_570L);
        assertEquals(PlaybackSpeed.INSTANT, timedOnline.speed());
        assertFalse(timedOnline.isPaused());
    }

    @Test
    void markSeatDisconnectedClearsRematchReady() {
        GameSession session = GameSession.withSpawns(
                "RMTCH1",
                GameMode.TWO_PLAYER_ONLINE,
                configWith(6, 6, 10_000, 100, true),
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
        session.stepExecution(1_800L);
        assertEquals(TurnPhase.GAME_OVER, session.phase());

        session.rematch(0, 2_000L);
        assertTrue(session.viewForSeat(1).rematchReady().get(0));

        session.markSeatDisconnected(0, "tok-0", 2_500L, 60_000L, 10_000L, 60_000L);
        assertFalse(session.viewForSeat(1).rematchReady().get(0));
    }

    @Test
    void gameOverEvictionDeadlineUsesEarliestOfFinishedAndIdle() {
        GameSession session = GameSession.withSpawns(
                "EVICT1",
                GameMode.ONE_PLAYER_BOT,
                configWith(6, 6, 10_000, 100, true),
                BotDifficulty.EASY,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(1, 2))
        );
        session.submitPlan(0, "shoot up 100\ndone", 1_100L);
        session.executeTurn(0, 1_200L);
        session.stepExecution(1_500L);
        assertEquals(TurnPhase.GAME_OVER, session.phase());

        // ownerLastActivityEpochMs was 1_200 (executeTurn); finishedEpochMs was 1_500.
        // With idleTtlMs=5_000 (deadline 6_200) and finishedTtlMs=60_000 (deadline 61_500),
        // earliest deadline is 6_200 with reason IDLE.
        assertEquals(6_200L, session.evictionDeadlineEpochMs(5_000L, 60_000L, 2_000L));
        assertEquals("IDLE", session.evictionReason(5_000L, 60_000L, 2_000L));

        // Even if host disconnects later (abandonedDeadline = 62_000), earliest of GAME_OVER (11_500) / IDLE (6_200) wins.
        session.markSeatDisconnected(0, "tok-0", 2_000L, 60_000L, 10_000L, 60_000L);
        assertEquals(11_500L, session.evictionDeadlineEpochMs(100_000L, 10_000L, 2_500L));
        assertEquals("GAME_OVER", session.evictionReason(100_000L, 10_000L, 2_500L));
    }

    @Test
    void replayUsesStableFinishedTimestampAndReportsTruncation() {
        GameSession session = GameSession.withSpawns(
                "RPLY01",
                GameMode.ONE_PLAYER_BOT,
                configWith(6, 6, 10_000, 100, true),
                BotDifficulty.EASY,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(1, 2))
        );
        session.submitPlan(0, "shoot up 100\ndone", 1_100L);
        session.executeTurn(0, 1_200L);
        session.stepExecution(1_500L);
        assertEquals(TurnPhase.GAME_OVER, session.phase());
        assertEquals(1_500L, session.finishedEpochMs());

        var replay1 = session.replayAtGameOver(2_000L);
        var replay2 = session.replayAtGameOver(9_999L);
        assertEquals(1_500L, replay1.recordedAtEpochMs());
        assertEquals(replay1.recordedAtEpochMs(), replay2.recordedAtEpochMs());
        assertFalse(replay1.truncated());

        // Long match exceeding MAX_REPLAY_EVENTS (2,000) sets truncated=true and resets on rematch.
        GameSession longSession = GameSession.withSpawns(
                "RPLY02",
                GameMode.ONE_PLAYER_BOT,
                configWith(6, 6, 100_000, 100, true),
                BotDifficulty.EASY,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(1, 2))
        );
        // 2,050 actions in one turn (invest 1 repeats 2,050 times, then destroys enemy center)
        longSession.submitPlan(0, "i = 0\nwhile (i < 2050) {\n  invest 1\n  i = i + 1\n}\nshoot up 100\ndone", 1_100L);
        longSession.setPlayback(0, false, PlaybackSpeed.INSTANT, 1_150L);
        longSession.executeTurn(0, 1_200L);
        int guard = 0;
        while (longSession.phase() != TurnPhase.GAME_OVER && guard++ < 50) {
            longSession.stepExecution(1_500L + guard * 10L);
        }
        assertEquals(TurnPhase.GAME_OVER, longSession.phase());
        var truncatedReplay = longSession.replayAtGameOver(50_000L);
        assertTrue(truncatedReplay.truncated());
        assertEquals(2_000, truncatedReplay.events().size());
        assertEquals(longSession.finishedEpochMs(), truncatedReplay.recordedAtEpochMs());

        longSession.rematch(0, 60_000L);
        longSession.submitPlan(0, "shoot up 100\ndone", 61_000L);
        longSession.resign(0, 62_000L);
        var afterRematch = longSession.replayAtGameOver(65_000L);
        assertFalse(afterRematch.truncated());
        assertEquals(62_000L, afterRematch.recordedAtEpochMs());
    }
}
