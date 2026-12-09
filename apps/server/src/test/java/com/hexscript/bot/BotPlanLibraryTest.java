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
    void hardBotUsesSafeRelocateToAdvanceOnDefault14x14Map() {
        GameConfig config = GameConfig.defaults(); // 14x14, minSpawnDistance == 9, initBudget == 2_000, initCenterDeposit == 400
        GameSession session = GameSession.withSpawns(
                "BOT14X14",
                GameMode.ONE_PLAYER_BOT,
                config,
                BotDifficulty.HARD,
                "PassiveHuman",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(12, 12))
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
            var view = session.viewForSeat(0);
            var botView = view.players().get(1);
            if (!Integer.valueOf(initialBotCenterRow).equals(botView.cityCenterRow())
                    || !Integer.valueOf(initialBotCenterCol).equals(botView.cityCenterCol())) {
                relocated = true;
                // Safe relocate guard: relocated City Center must have deposit >= 400
                int centerRow = botView.cityCenterRow();
                int centerCol = botView.cityCenterCol();
                int centerDep = view.tiles().stream()
                        .filter(t -> t.row() == centerRow && t.col() == centerCol)
                        .findFirst()
                        .orElseThrow()
                        .deposit();
                assertTrue(centerDep >= 400, "HARD bot relocated onto weak tile with deposit " + centerDep);
            }
        }

        assertTrue(relocated, "Expected HARD bot to safely relocate its City Center forward on default 14x14 map");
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

    @Test
    void allPersonalitiesScaleWithDifficultyAndAvoidRelocateOrOverflowErrors() {
        for (BotPersonality personality : BotPersonality.values()) {
            for (BotDifficulty difficulty : BotDifficulty.values()) {
                GameConfig config = new GameConfig(10, 10, 30, 60, 10_000, 100, 100, 1_000_000, 5, true, 10_000);
                GameSession session = GameSession.withSpawns(
                        "BOT-" + personality.name().charAt(0) + "-" + difficulty.name().charAt(0),
                        GameMode.ONE_PLAYER_BOT,
                        config,
                        difficulty,
                        personality,
                        "Human",
                        "tok-0",
                        1_000L,
                        List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(8, 8)),
                        false
                );
                session.submitPlan(0, "done", 1_100L);
                long now = 1_200L;
                int botActionsInTurn1 = 0;
                for (int turn = 0; turn < 3 && session.phase() != TurnPhase.GAME_OVER; turn++) {
                    if (session.phase() == TurnPhase.REVISION && session.activeSeatIndex() == 0) {
                        session.executeTurn(0, now);
                    }
                    int safety = 0;
                    while (session.phase() == TurnPhase.EXECUTING && safety++ < 200) {
                        int prevSize = session.viewForSeat(0).recentEvents().size();
                        now += 500L;
                        session.stepExecution(now);
                        if (turn == 0 && session.viewForSeat(0).recentEvents().size() > prevSize) {
                            var last = session.viewForSeat(0).recentEvents().getLast();
                            if (last.seatIndex() == 1 && !"DONE".equals(last.type()) && !"INTEREST".equals(last.type())) {
                                botActionsInTurn1++;
                            }
                        }
                    }
                }
                long scriptErrors = session.viewForSeat(0).recentEvents().stream()
                        .filter(e -> e.seatIndex() == 1 && "SCRIPT_ERROR".equals(e.type()))
                        .count();
                assertEquals(0, scriptErrors, "Unexpected SCRIPT_ERROR for " + personality + "/" + difficulty);
                if (difficulty == BotDifficulty.HARD || difficulty == BotDifficulty.EXPERT) {
                    assertTrue(botActionsInTurn1 >= 2,
                            "Expected >= 2 actions on turn 1 for " + personality + "/" + difficulty + ", got " + botActionsInTurn1);
                }
            }
        }

        // High-deposit opponent tile (100_000 -> 6 digits, maxDeposit 10_000_000) must not overflow 10^digits
        GameConfig giantConfig = new GameConfig(6, 6, 30, 60, 50_000, 100_000, 100, 10_000_000, 5, true, 10_000);
        for (BotPersonality personality : List.of(BotPersonality.BALANCED, BotPersonality.RUSHER, BotPersonality.HUNTER)) {
            GameSession session = GameSession.withSpawns(
                    "OVF-" + personality.name(),
                    GameMode.ONE_PLAYER_BOT,
                    giantConfig,
                    BotDifficulty.EXPERT,
                    personality,
                    "Human",
                    "tok-0",
                    1_000L,
                    List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(3, 2)),
                    false
            );
            session.submitPlan(0, "done", 1_100L);
            session.executeTurn(0, 1_150L);
            int safety = 0;
            while (session.phase() == TurnPhase.EXECUTING && safety++ < 200) {
                session.stepExecution(1_200L + safety * 500L);
            }
            long scriptErrors = session.viewForSeat(0).recentEvents().stream()
                    .filter(e -> e.seatIndex() == 1 && "SCRIPT_ERROR".equals(e.type()))
                    .count();
            assertEquals(0, scriptErrors, "Integer overflow SCRIPT_ERROR for " + personality);
        }
    }

    @Test
    void allPersonalitiesIncludeCollectAndGuardRelocateOver20Turns() {
        for (BotPersonality personality : BotPersonality.values()) {
            String src = BotPlanLibrary.planSource(BotDifficulty.HARD, personality);
            assertTrue(src.contains("collect "), "Expected collect harvesting in " + personality);
            if (src.contains("relocate")) {
                assertTrue(src.contains("currow != centerrow || curcol != centercol"),
                        "Expected city-center relocate guard in " + personality);
            }
            // Start with tight initBudget (250) and higher center deposit (300) so collect must sustain economy
            GameConfig config = new GameConfig(8, 8, 30, 60, 250, 300, 100, 100_000, 15, true, 10_000, 4, 100, true, false, 0);
            GameSession session = GameSession.withSpawns(
                    "ECON-" + personality.name().charAt(0),
                    GameMode.ONE_PLAYER_BOT,
                    config,
                    BotDifficulty.HARD,
                    personality,
                    "Human",
                    "tok-0",
                    1_000L,
                    List.of(new HexGrid.Coord(1, 1), new HexGrid.Coord(6, 6)),
                    false
            );
            session.submitPlan(0, "done", 1_100L);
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
            }
            long scriptErrors = session.viewForSeat(0).recentEvents().stream()
                    .filter(e -> e.seatIndex() == 1 && "SCRIPT_ERROR".equals(e.type()))
                    .count();
            assertEquals(0, scriptErrors, "Unexpected SCRIPT_ERROR across 15 turns for " + personality);
        }
    }

    @Test
    void botsNeverSuicideRelocateWithLowDepositOrCloseEnemyAndRunCleanlyUnderDefaultBalance() {
        for (BotDifficulty difficulty : BotDifficulty.values()) {
            for (BotPersonality personality : BotPersonality.values()) {
                String src = BotPlanLibrary.planSource(difficulty, personality);
                boolean executesRelocate = src.lines()
                        .map(String::stripLeading)
                        .filter(line -> !line.startsWith("#"))
                        .anyMatch(line -> line.contains("relocate"));
                if (executesRelocate) {
                    assertTrue(src.contains("deposit >= 250") || src.contains("deposit >= 400") || src.contains("deposit >= 450"),
                            "Missing min-deposit relocate guard in " + difficulty + "/" + personality);
                    assertTrue(src.contains("centerdeposit / 2"),
                            "Missing relative centerdeposit relocate guard in " + difficulty + "/" + personality);
                    assertTrue(src.contains("opp / 10 > 2") || src.contains("opp2 / 10 > 5"),
                            "Missing enemy-proximity relocate guard in " + difficulty + "/" + personality);
                }
            }
        }

        // Run all 4 BALANCED difficulties on default 14x14 balance (2000 budget, 400 center, 10 actions/turn)
        GameConfig defaults = GameConfig.defaults();
        for (BotDifficulty difficulty : BotDifficulty.values()) {
            GameSession session = GameSession.withSpawns(
                    "BAL-" + difficulty.name().charAt(0),
                    GameMode.ONE_PLAYER_BOT,
                    defaults,
                    difficulty,
                    "PassiveHuman",
                    "tok-0",
                    1_000L,
                    List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(11, 11))
            );
            session.submitPlan(0, "done", 1_100L);
            long now = 1_200L;
            for (int turn = 0; turn < 10 && session.phase() != TurnPhase.GAME_OVER; turn++) {
                if (session.phase() == TurnPhase.REVISION && session.activeSeatIndex() == 0) {
                    session.executeTurn(0, now);
                }
                int safety = 0;
                while (session.phase() == TurnPhase.EXECUTING && safety++ < 200) {
                    now += 400L;
                    session.stepExecution(now);
                }
            }
            long scriptErrors = session.viewForSeat(0).recentEvents().stream()
                    .filter(e -> e.seatIndex() == 1 && "SCRIPT_ERROR".equals(e.type()))
                    .count();
            assertEquals(0, scriptErrors, "Unexpected SCRIPT_ERROR under default balance for " + difficulty);
        }
    }
}
