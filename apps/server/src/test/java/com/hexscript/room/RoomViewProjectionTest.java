package com.hexscript.room;

import com.hexscript.api.dto.RoomViewResponse;
import com.hexscript.bot.BotDifficulty;
import com.hexscript.engine.GameConfig;
import com.hexscript.engine.HexGrid;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RoomViewProjectionTest {

    @Test
    void spectatorProjectionShowsOpenObserverBoardWhileHidingPlansAndExecutingLineUntilGameOver() {
        GameConfig config = new GameConfig(6, 6, 30, 60, 10_000, 100, 100, 1_000_000, 5, true, 10_000);
        GameSession session = GameSession.withSpawns(
                "SPC101",
                GameMode.TWO_PLAYER_ONLINE,
                config,
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(1, 2)),
                true
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_100L);
        session.submitPlan(0, "secret = 42\nshoot up 100\ndone", 1_200L);
        session.submitPlan(1, "guard = 7\ndone", 1_300L);
        session.executeTurn(0, 1_400L);

        RoomViewResponse liveSpectatorView = session.viewForSeat(SeatPrincipal.SPECTATOR_SEAT);
        assertEquals(SeatPrincipal.SPECTATOR_SEAT, liveSpectatorView.viewerSeat());
        assertTrue(liveSpectatorView.allowSpectators());
        assertEquals("", liveSpectatorView.myPlan());
        assertEquals(Map.of(), liveSpectatorView.myVariables());
        assertNull(liveSpectatorView.currentExecutingLine());
        assertNull(liveSpectatorView.revealedPlans());
        assertNull(liveSpectatorView.postMatchStats());
        assertTrue(liveSpectatorView.tiles().stream().noneMatch(t -> "FOG".equals(t.visibility())));
        assertNotNull(liveSpectatorView.players().get(0).budget());
        assertNotNull(liveSpectatorView.players().get(1).budget());

        assertTrue(session.stepExecution(2_000L)); // shoot up 100 destroys Seat 1 City Center -> GAME_OVER
        assertEquals(TurnPhase.GAME_OVER, session.phase());

        RoomViewResponse finalSpectatorView = session.viewForSeat(SeatPrincipal.SPECTATOR_SEAT);
        assertNotNull(finalSpectatorView.postMatchStats());
        assertNotNull(finalSpectatorView.revealedPlans());
        assertEquals("secret = 42\nshoot up 100\ndone", finalSpectatorView.revealedPlans().get(0));
        assertEquals("guard = 7\ndone", finalSpectatorView.revealedPlans().get(1));
    }

    @Test
    void botMatchDefaultsToAllowSpectatorsOpen() {
        GameSession session = GameSession.withSpawns(
                "BOT202",
                GameMode.ONE_PLAYER_BOT,
                GameConfig.defaults(true),
                BotDifficulty.NORMAL,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(10, 10))
        );
        assertTrue(session.viewForSeat(0).allowSpectators());
    }

    @Test
    void onePlayerBotWithFogOfWarMasksUnseenTilesEventsAndStatsWhilePreservingStaticTerrain() {
        GameConfig config = new GameConfig(
                6, 6, 30, 60, 10_000, 100, 100, 1_000_000, 5, true, 10_000,
                null, null, false, true
        );
        GameSession session = GameSession.withSpawns(
                "FOG101",
                GameMode.ONE_PLAYER_BOT,
                config,
                BotDifficulty.NORMAL,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(0, 0), new HexGrid.Coord(5, 5)),
                true
        );
        session.engine().territory().regionAt(3, 3).setTerrain(com.hexscript.engine.Terrain.GOLD_VEIN);
        session.engine().territory().regionAt(4, 4).setTerrain(com.hexscript.engine.Terrain.OBSTACLE);

        RoomViewResponse playerView = session.viewForSeat(0);
        var enemyCenterTile = playerView.tiles().stream()
                .filter(t -> t.row() == 5 && t.col() == 5)
                .findFirst().orElseThrow();
        assertEquals("FOG", enemyCenterTile.visibility());
        assertEquals("HIDDEN", enemyCenterTile.type());
        assertNull(enemyCenterTile.ownerSeat());
        assertNull(enemyCenterTile.deposit());
        assertEquals("NORMAL", enemyCenterTile.terrain());

        var goldTile = playerView.tiles().stream()
                .filter(t -> t.row() == 3 && t.col() == 3)
                .findFirst().orElseThrow();
        assertEquals("FOG", goldTile.visibility());
        assertEquals("HIDDEN", goldTile.type());
        assertEquals("GOLD_VEIN", goldTile.terrain());

        var obstacleTile = playerView.tiles().stream()
                .filter(t -> t.row() == 4 && t.col() == 4)
                .findFirst().orElseThrow();
        assertEquals("FOG", obstacleTile.visibility());
        assertEquals("OBSTACLE", obstacleTile.terrain());

        assertNull(playerView.players().get(1).budget());
        assertNull(playerView.players().get(1).cityCenterRow());
        assertNull(playerView.players().get(1).crewRow());

        // Spectator retains open-observer visibility
        RoomViewResponse spectatorView = session.viewForSeat(SeatPrincipal.SPECTATOR_SEAT);
        assertTrue(spectatorView.tiles().stream().noneMatch(t -> "FOG".equals(t.visibility())));
        assertNotNull(spectatorView.players().get(1).budget());
    }

    @Test
    void defeatedPlayerSeesUnmaskedFinalBoardAndUnredactedDefeatEventAtGameOver() {
        GameConfig config = new GameConfig(6, 6, 30, 60, 10_000, 100, 100, 1_000_000, 5, true, 10_000);
        GameSession session = GameSession.withSpawns(
                "DEF202",
                GameMode.TWO_PLAYER_ONLINE,
                config,
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(1, 2)),
                false
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_100L);
        session.submitPlan(0, "shoot up 100\ndone", 1_200L);
        session.submitPlan(1, "done", 1_300L);
        session.executeTurn(0, 1_400L);

        // Before execution resolves, Seat 1 still sees FOG on distant tiles
        RoomViewResponse liveSeat1 = session.viewForSeat(1);
        assertTrue(liveSeat1.tiles().stream().anyMatch(t -> "FOG".equals(t.visibility())));

        // Seat 0 shoots Seat 1 City Center -> GAME_OVER
        assertTrue(session.stepExecution(2_000L));
        assertEquals(TurnPhase.GAME_OVER, session.phase());

        RoomViewResponse finalSeat1 = session.viewForSeat(1);
        assertTrue(finalSeat1.tiles().stream().noneMatch(t -> "FOG".equals(t.visibility())));
        var defeatEvent = finalSeat1.recentEvents().stream()
                .filter(e -> "DEFEAT".equals(e.type()))
                .findFirst().orElseThrow();
        assertEquals(false, defeatEvent.redacted());
        assertNotNull(defeatEvent.row());
        assertNotNull(defeatEvent.col());
    }

    @Test
    void projectionIncludesServerNowEpochMsMatchingClock() {
        GameConfig config = new GameConfig(6, 6, 30, 60, 10_000, 100, 100, 1_000_000, 5, true, 10_000);
        GameSession session = GameSession.withSpawns(
                "CLK101",
                GameMode.TWO_PLAYER_ONLINE,
                config,
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(1, 2)),
                false
        );

        RoomViewResponse view = session.viewForSeat(0, 600_000L, 60_000L, 12_345L);
        assertEquals(12_345L, view.serverNowEpochMs());
    }

    @Test
    void twoPlayerFogSpectatorWithOptInSeesOpenObserverBoardWhilePlayersRemainFogged() {
        GameConfig fogConfig = new GameConfig(6, 6, 30, 60, 10_000, 100, 100, 1_000_000, 5, true, 10_000, 1, 100, false, true);
        GameSession session = GameSession.withSpawns(
                "FOGSP",
                GameMode.TWO_PLAYER_ONLINE,
                fogConfig,
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(1, 2)),
                true
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_100L);
        session.submitPlan(0, "shoot up 100\ndone", 1_200L);
        session.submitPlan(1, "done", 1_300L);
        session.executeTurn(0, 1_400L);

        RoomViewResponse liveSeat0 = session.viewForSeat(0);
        assertTrue(liveSeat0.tiles().stream().anyMatch(t -> "FOG".equals(t.visibility())));

        RoomViewResponse liveSpec = session.viewForSeat(SeatPrincipal.SPECTATOR_SEAT);
        assertTrue(liveSpec.tiles().stream().noneMatch(t -> "FOG".equals(t.visibility())));
        assertNotNull(liveSpec.players().get(0).budget());
        assertNotNull(liveSpec.players().get(1).budget());
        assertNotNull(liveSpec.players().get(0).crewRow());
        assertNotNull(liveSpec.players().get(1).crewRow());
        assertNull(liveSpec.revealedPlans());

        assertTrue(session.stepExecution(2_000L)); // shoot up 100 -> GAME_OVER
        assertEquals(TurnPhase.GAME_OVER, session.phase());

        RoomViewResponse finalSpec = session.viewForSeat(SeatPrincipal.SPECTATOR_SEAT);
        assertNotNull(finalSpec.revealedPlans());
        assertNotNull(finalSpec.players().get(0).budget());
    }

    @Test
    void redactsOpponentLogEventsAndCapsAtTenPerTurn() {
        GameConfig config = new GameConfig(6, 6, 30, 60, 10_000, 100, 100, 1_000_000, 5, true, 10_000);
        GameSession session = GameSession.withSpawns(
                "LOG01",
                GameMode.TWO_PLAYER_ONLINE,
                config,
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(5, 5)),
                false
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_100L);
        session.submitPlan(0, "i = 0\nwhile (i < 12) {\n log i\n i = i + 1\n}\ndone", 1_200L);
        session.submitPlan(1, "done", 1_300L);
        session.executeTurn(0, 1_400L);
        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(1_500L);
        }

        RoomViewResponse seat0View = session.viewForSeat(0);
        RoomViewResponse seat1View = session.viewForSeat(1);
        long seat0Logs = seat0View.recentEvents().stream().filter(e -> "LOG".equals(e.type())).count();
        long seat1Logs = seat1View.recentEvents().stream().filter(e -> "LOG".equals(e.type())).count();
        assertEquals(10, seat0Logs);
        assertEquals(0, seat1Logs);
    }

    @Test
    void fogRedactsOpponentEventTypesToHiddenAndHidesOwnedRegionCountUntilGameOver() {
        GameConfig fogConfig = new GameConfig(10, 10, 30, 60, 10_000, 100, 100, 1_000_000, 5, true, 10_000, 6, 100, false, true, 0);
        GameSession session = GameSession.withSpawns(
                "FOGLK1",
                GameMode.TWO_PLAYER_ONLINE,
                fogConfig,
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(8, 8)),
                true
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_100L);
        session.submitPlan(0, "done", 1_200L);
        session.submitPlan(1, "invest 50\ndone", 1_300L);

        session.executeTurn(0, 1_400L);
        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(1_500L);
        }
        session.executeTurn(1, 1_600L);
        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(1_700L);
        }

        // Seat 0 must not see Bob's exact action type or ownedRegionCount under Fog
        RoomViewResponse seat0View = session.viewForSeat(0);
        assertTrue(seat0View.recentEvents().stream().anyMatch(e -> e.redacted() && "HIDDEN".equals(e.type())));
        assertNotNull(seat0View.players().get(0).ownedRegionCount());
        assertNull(seat0View.players().get(1).ownedRegionCount());

        // Opted-in spectator in 2P Fog match sees open-observer telemetry
        RoomViewResponse specView = session.viewForSeat(SeatPrincipal.SPECTATOR_SEAT);
        assertNotNull(specView.players().get(0).ownedRegionCount());
        assertNotNull(specView.players().get(1).ownedRegionCount());
        assertTrue(specView.recentEvents().stream().noneMatch(e -> e.redacted() || "HIDDEN".equals(e.type())));

        // On GAME_OVER, ownedRegionCount is revealed
        session.resign(1, 1_800L);
        RoomViewResponse finalSpec = session.viewForSeat(SeatPrincipal.SPECTATOR_SEAT);
        assertNotNull(finalSpec.players().get(0).ownedRegionCount());
        assertNotNull(finalSpec.players().get(1).ownedRegionCount());
    }

    @Test
    void foggedRuinTileDoesNotLeakClaimedNormalTerrain() {
        GameConfig fogConfig = new GameConfig(10, 10, 30, 60, 10_000, 100, 100, 1_000_000, 5, true, 10_000, 6, 100, true, true, 0);
        GameSession session = GameSession.withSpawns(
                "FOGTER",
                GameMode.TWO_PLAYER_ONLINE,
                fogConfig,
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(8, 8)),
                false
        );
        var ruinCoord = HexGrid.step(10, 10, 8, 8, com.hexscript.lang.Direction.UP).orElseThrow();
        session.engine().territory().regionAt(ruinCoord.row(), ruinCoord.col())
                .setInitialTerrain(com.hexscript.engine.Terrain.RUIN);
        session.joinSecondPlayer("Bob", "tok-1", 1_100L);
        session.submitPlan(0, "done", 1_200L);
        session.submitPlan(1, "move up\ndone", 1_300L);
        session.executeTurn(0, 1_400L);
        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(1_500L);
        }
        session.executeTurn(1, 1_600L);
        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(1_700L);
        }

        // Bob claimed the Ruin at ruinCoord, so live terrain is NORMAL, but Alice's fogged tile still reports RUIN
        assertEquals(com.hexscript.engine.Terrain.NORMAL,
                session.engine().territory().regionAt(ruinCoord.row(), ruinCoord.col()).terrain());
        RoomViewResponse aliceView = session.viewForSeat(0);
        var foggedRuin = aliceView.tiles().stream()
                .filter(t -> t.row() == ruinCoord.row() && t.col() == ruinCoord.col())
                .findFirst()
                .orElseThrow();
        assertEquals("FOG", foggedRuin.visibility());
        assertEquals("RUIN", foggedRuin.terrain());
    }

    @Test
    void fogHidesOpponentPrivateFailuresScriptErrorsAndInsufficientFee() {
        GameConfig fogConfig = new GameConfig(6, 6, 30, 60, 2, 100, 100, 1_000_000, 5, true, 10_000, 1, 100, false, true, 0);
        GameSession session = GameSession.withSpawns(
                "FOGPRV",
                GameMode.TWO_PLAYER_ONLINE,
                fogConfig,
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(2, 3)),
                false
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_100L);
        session.submitPlan(0, "done", 1_200L);
        // Bob fails invest (need 500, have 1), fails relocate (need 10, have 1), and triggers script error on next turn
        session.submitPlan(1, "invest 500\nx = 1 / 0\ndone", 1_300L);
        session.executeTurn(0, 1_400L);
        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(1_500L);
        }
        session.executeTurn(1, 1_600L);
        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(1_700L);
        }

        RoomViewResponse aliceView = session.viewForSeat(0);
        assertTrue(aliceView.recentEvents().stream()
                .filter(e -> e.seatIndex() == 1)
                .noneMatch(e -> e.message().contains("have ") || e.message().contains("need ") || "SCRIPT_ERROR".equals(e.type())));

        RoomViewResponse bobView = session.viewForSeat(1);
        assertTrue(bobView.recentEvents().stream()
                .anyMatch(e -> e.seatIndex() == 1 && "SCRIPT_ERROR".equals(e.type())));
    }

    @Test
    void historicalFogEventStaysRedactedAfterTileIsLaterScoutedAndSkippedCollectIsPrivate() {
        GameConfig fogConfig = new GameConfig(10, 10, 30, 60, 10_000, 100, 100, 1_000_000, 5, true, 10_000, 5, 100, false, true, 0);
        GameSession session = GameSession.withSpawns(
                "FOGHIST",
                GameMode.TWO_PLAYER_ONLINE,
                fogConfig,
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(6, 2)),
                false
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_100L);
        // Turn 1: Alice does nothing, Bob invests at (6, 2) (out of Alice's vision) and attempts invalid collect 9999
        session.submitPlan(0, "move down\nmove down\nmove down\ndone", 1_200L);
        session.submitPlan(1, "invest 50\ncollect 9999\ndone", 1_300L);

        // Execute Alice Turn 1 (moves down 3 times: (2,2)->(3,2)->(4,2)->(5,2), now adjacent to (6,2))
        // Wait: to test scouting AFTER Bob acted, let Alice stay put Turn 1 and move down Turn 2!
        session.submitPlan(0, "done", 1_250L);
        session.executeTurn(0, 1_400L);
        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(1_500L);
        }
        // Bob acts at (6, 2) while Alice is still at (2, 2) (distance 4 > vision 2)
        session.executeTurn(1, 1_600L);
        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(1_700L);
        }
        // Turn 2: Alice moves down into vision of (6, 2)
        session.submitPlan(0, "move down\nmove down\nmove down\ndone", 1_800L);
        session.executeTurn(0, 1_900L);
        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(2_000L);
        }

        RoomViewResponse aliceView = session.viewForSeat(0);
        // Bob's Turn 1 invest at (6,2) must STILL be redacted even though Alice now scouts (6,2)
        assertTrue(aliceView.recentEvents().stream()
                .filter(e -> e.seatIndex() == 1 && e.turn() == 1)
                .noneMatch(e -> "INVEST".equals(e.type())));
        assertTrue(aliceView.recentEvents().stream()
                .anyMatch(e -> e.seatIndex() == 1 && e.turn() == 1 && e.redacted() && "HIDDEN".equals(e.type())));
        // Bob's skipped collect must be ownerOnly (never shown to Alice)
        assertTrue(aliceView.recentEvents().stream()
                .filter(e -> e.seatIndex() == 1)
                .noneMatch(e -> e.message().contains("Collect 9999 skipped")));
    }

    @Test
    void defaultTwoPlayerOnlineHistoricalEventsStayRedactedAfterLaterScouting() {
        GameConfig defaultOnlineConfig = new GameConfig(10, 10, 30, 60, 10_000, 100, 100, 1_000_000, 5, true, 10_000, 5, 100, false, false, 0);
        GameSession session = GameSession.withSpawns(
                "DEF2P",
                GameMode.TWO_PLAYER_ONLINE,
                defaultOnlineConfig,
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(6, 2)),
                false
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_100L);
        session.submitPlan(0, "done", 1_200L);
        session.submitPlan(1, "invest 50\ndone", 1_300L);
        session.executeTurn(0, 1_400L);
        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(1_500L);
        }
        session.executeTurn(1, 1_600L);
        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(1_700L);
        }

        session.submitPlan(0, "move down\nmove down\nmove down\ndone", 1_800L);
        session.executeTurn(0, 1_900L);
        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(2_000L);
        }

        RoomViewResponse aliceView = session.viewForSeat(0);
        assertTrue(aliceView.recentEvents().stream()
                .filter(e -> e.seatIndex() == 1 && e.turn() == 1)
                .noneMatch(e -> "INVEST".equals(e.type())));
        assertTrue(aliceView.recentEvents().stream()
                .anyMatch(e -> e.seatIndex() == 1 && e.turn() == 1 && e.redacted() && "HIDDEN".equals(e.type())));
    }

    @Test
    void destroyingIsolatedOpponentTileInFogStillShowsShootEventToVictim() {
        GameConfig fogConfig = new GameConfig(8, 8, 30, 60, 10_000, 100, 100, 1_000_000, 5, true, 10_000, 5, 100, false, true, 0);
        GameSession session = GameSession.withSpawns(
                "FOGKILL",
                GameMode.TWO_PLAYER_ONLINE,
                fogConfig,
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(6, 6)),
                false
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_100L);
        // Bob owns an isolated outpost at (3,2) adjacent to Alice's City Center (2,2)
        session.engine().territory().regionAt(3, 2).claimOrAddDeposit(1, 5);

        session.submitPlan(0, "shoot down 50\ndone", 1_200L);
        session.submitPlan(1, "done", 1_300L);
        session.executeTurn(0, 1_400L);

        // Execute shoot down 50 -> destroys Bob's isolated tile at (3,2)
        assertTrue(session.stepExecution(1_800L));

        RoomViewResponse bobView = session.viewForSeat(1);
        assertTrue(bobView.recentEvents().stream()
                .anyMatch(e -> "SHOOT".equals(e.type())
                        && !e.redacted()
                        && Integer.valueOf(3).equals(e.row())
                        && Integer.valueOf(2).equals(e.col())));
    }
}
