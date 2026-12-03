package com.hexscript.bot;

import com.hexscript.engine.GameConfig;
import com.hexscript.engine.GameEngine;
import com.hexscript.engine.HexGrid;
import com.hexscript.lang.PlanParser;
import com.hexscript.room.GameMode;
import com.hexscript.room.GameSession;
import com.hexscript.room.TurnPhase;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class BotPlanLibraryTest {

    @Test
    void allDifficultiesParseCleanly() {
        for (BotDifficulty difficulty : BotDifficulty.values()) {
            assertDoesNotThrow(() -> PlanParser.parse(BotPlanLibrary.planSource(difficulty)));
        }
    }

    @Test
    void hardBotUsesRelocateToAdvanceOnDefault20x15Map() {
        GameConfig config = GameConfig.defaults(); // 20x15, minSpawnDistance >= 9
        GameSession session = new GameSession(
                "BOT20X15",
                GameMode.ONE_PLAYER_BOT,
                config,
                BotDifficulty.HARD,
                "PassiveHuman",
                "tok-0",
                1_000L
        );
        session.submitPlan(0, "done", 1_100L);

        int initialBotCenterRow = session.viewForSeat(0).players().get(1).cityCenterRow();
        int initialBotCenterCol = session.viewForSeat(0).players().get(1).cityCenterCol();
        boolean relocated = false;

        long now = 1_200L;
        for (int turn = 0; turn < 15 && session.phase() != TurnPhase.GAME_OVER; turn++) {
            if (session.phase() == TurnPhase.REVISION && session.activeSeatIndex() == 0) {
                session.executeTurn(0, now);
            }
            int safety = 0;
            while (session.phase() == TurnPhase.EXECUTING && safety++ < 200) {
                now += 500L;
                session.stepExecution(now);
            }
            var botView = session.viewForSeat(0).players().get(1);
            if (!Integer.valueOf(initialBotCenterRow).equals(botView.cityCenterRow())
                    || !Integer.valueOf(initialBotCenterCol).equals(botView.cityCenterCol())) {
                relocated = true;
            }
        }

        assertTrue(relocated, "Expected HARD bot to relocate its City Center forward on 20x15 map");
    }

    @Test
    void botShootDoesNotOverspendBudgetBy10xOnAdjacent100DepositTile() {
        GameConfig config = new GameConfig(6, 6, 30, 60, 5_000, 100, 100, 1_000_000, 5, true, 10_000);
        GameSession session = GameSession.withSpawns(
                "SHT01",
                GameMode.ONE_PLAYER_BOT,
                config,
                BotDifficulty.NORMAL,
                "Human",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(3, 2)),
                false
        );
        session.submitPlan(0, "done", 1_100L);
        session.executeTurn(0, 1_150L);
        // Step Seat 0 (done)
        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(1_200L);
        }
        // Now Seat 1 (NORMAL bot) executes adjacent to Seat 0's 100-deposit City Center
        long budgetBefore = session.viewForSeat(0).players().get(1).budget();
        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(1_300L);
        }
        long budgetAfter = session.viewForSeat(0).players().get(1).budget();
        long spent = budgetBefore - budgetAfter;

        // Should not burn 1,000+ budget on a single 100-deposit tile
        assertTrue(spent <= 500, "Expected bounded shoot spend <= 500, but bot spent " + spent);
        assertEquals(TurnPhase.GAME_OVER, session.phase(),
                "Events: " + session.viewForSeat(0).recentEvents());
    }

    @Test
    void allDifficultyAndPersonalityCombinationsParseCleanly() {
        for (BotDifficulty difficulty : BotDifficulty.values()) {
            for (BotPersonality personality : BotPersonality.values()) {
                assertDoesNotThrow(() -> PlanParser.parse(BotPlanLibrary.planSource(difficulty, personality)));
            }
        }
    }

    @Test
    void hardBotPaysRevCostWith3TurnCooldownOnAdaptiveSwap() {
        GameConfig config = new GameConfig(8, 8, 30, 60, 1_000, 200, 100, 1_000_000, 5, true, 10_000);
        GameSession session = GameSession.withSpawns(
                "ADAPT1",
                GameMode.ONE_PLAYER_BOT,
                config,
                BotDifficulty.HARD,
                BotPersonality.ECONOMIST,
                "Human",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(0, 0), new HexGrid.Coord(7, 7)),
                false
        );
        session.submitPlan(0, "done", 1_100L);
        session.executeTurn(0, 1_150L);
        while (session.phase() == TurnPhase.EXECUTING) {
            session.stepExecution(1_200L);
        }
        long revisedCount = session.viewForSeat(0).recentEvents().stream()
                .filter(e -> e.seatIndex() == 1 && "PLAN_REVISED".equals(e.type()))
                .count();
        assertEquals(0, revisedCount);
    }
}
