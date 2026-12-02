package com.hexscript.bot;

import com.hexscript.engine.GameConfig;
import com.hexscript.engine.GameEngine;
import com.hexscript.engine.HexGrid;
import com.hexscript.lang.PlanAction;
import com.hexscript.lang.PlanExecutor;
import com.hexscript.lang.PlanParser;
import com.hexscript.lang.PlanProgram;
import com.hexscript.lang.SyntaxDiagnostic;
import com.hexscript.lang.SyntaxError;
import org.junit.jupiter.api.Test;

import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class BotPlanLibraryTest {

    @Test
    void everyDifficultyProvidesDistinctValidCompiledPlan() throws SyntaxError {
        Set<String> sources = new HashSet<>();
        for (BotDifficulty difficulty : BotDifficulty.values()) {
            String source = BotPlanLibrary.planSource(difficulty);
            assertNotNull(source, "Source missing for " + difficulty);
            assertFalse(source.isBlank(), "Source blank for " + difficulty);

            List<SyntaxDiagnostic> diagnostics = PlanParser.validate(source);
            assertTrue(diagnostics.isEmpty(), () -> "Unexpected diagnostics for " + difficulty + ": " + diagnostics);

            PlanProgram compiled = BotPlanLibrary.planProgram(difficulty);
            assertNotNull(compiled);
            assertEquals(PlanParser.parse(source), compiled);
            sources.add(source);
        }
        assertEquals(BotDifficulty.values().length, sources.size(), "Each difficulty should have a distinct strategy");
    }

    @Test
    void everyDifficultyExecutesValidBoundedTurnsAgainstGameEngine() {
        for (BotDifficulty difficulty : BotDifficulty.values()) {
            GameEngine engine = GameEngine.withSpawns(
                    GameConfig.defaults(),
                    List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(16, 12))
            );
            PlanProgram program = BotPlanLibrary.planProgram(difficulty);
            Map<String, Integer> vars0 = new HashMap<>();
            Map<String, Integer> vars1 = new HashMap<>();

            for (int turn = 0; turn < 6 && !engine.isGameOver(); turn++) {
                engine.startTurn();
                int activeSeat = engine.activeSeatIndex();
                Map<String, Integer> vars = activeSeat == 0 ? vars0 : vars1;
                PlanExecutor executor = program.newExecutor(
                        vars,
                        engine.contextForSeat(activeSeat),
                        engine.config().maxStatementsPerTurn()
                );

                int actionsThisTurn = 0;
                while (!engine.isGameOver() && actionsThisTurn < 200) {
                    Optional<PlanAction> next = executor.nextAction();
                    if (next.isEmpty()) {
                        break;
                    }
                    actionsThisTurn++;
                    GameEngine.ActionOutcome outcome = engine.executeAction(next.get());
                    if (outcome.turnEnded()) {
                        break;
                    }
                }
                assertTrue(executor.runtimeError().isEmpty(),
                        () -> "Runtime error for " + difficulty + ": " + executor.runtimeError());
                assertFalse(executor.isStepLimitReached(),
                        () -> "Step limit reached for " + difficulty);
                assertFalse(engine.player(activeSeat).isDefeated(),
                        () -> "Bot defeated itself on difficulty " + difficulty);
            }
            assertTrue(engine.totalTurn() >= 2);
        }
    }

    @Test
    void botDifficultyExposesInternationalTiersAndDisplayLabels() {
        assertEquals(
                List.of(BotDifficulty.EASY, BotDifficulty.NORMAL, BotDifficulty.HARD, BotDifficulty.EXPERT),
                List.of(BotDifficulty.values())
        );
        assertEquals("Easy", BotDifficulty.EASY.displayLabel());
        assertEquals("Normal", BotDifficulty.NORMAL.displayLabel());
        assertEquals("Hard", BotDifficulty.HARD.displayLabel());
        assertEquals("Expert", BotDifficulty.EXPERT.displayLabel());
    }

    @Test
    void normalHardAndExpertBotsEngageAndDefeatNearbyOpponent() {
        for (BotDifficulty difficulty : List.of(BotDifficulty.NORMAL, BotDifficulty.HARD, BotDifficulty.EXPERT)) {
            GameEngine engine = GameEngine.withSpawns(
                    GameConfig.defaults(),
                    List.of(new HexGrid.Coord(4, 4), new HexGrid.Coord(2, 4))
            );
            PlanProgram program = BotPlanLibrary.planProgram(difficulty);
            engine.startTurn();
            PlanExecutor executor = program.newExecutor(
                    new HashMap<>(),
                    engine.contextForSeat(0),
                    engine.config().maxStatementsPerTurn()
            );

            while (!engine.isGameOver()) {
                Optional<PlanAction> next = executor.nextAction();
                if (next.isEmpty() || engine.executeAction(next.get()).turnEnded()) {
                    break;
                }
            }
            assertTrue(engine.isGameOver(), () -> difficulty + " should defeat adjacent/2-hex opponent");
            assertEquals(Optional.of(0), engine.winnerSeat());
        }
    }

    @Test
    void fallbackPlanCompilesAndEndsTurnCleanly() {
        String fallback = BotPlanLibrary.fallbackPlanSource();
        assertTrue(PlanParser.validate(fallback).isEmpty());

        GameEngine engine = GameEngine.withSpawns(
                GameConfig.defaults(),
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(8, 8))
        );
        engine.startTurn();
        PlanExecutor executor = BotPlanLibrary.fallbackPlanProgram().newExecutor(
                new HashMap<>(),
                engine.contextForSeat(0),
                engine.config().maxStatementsPerTurn()
        );
        Optional<PlanAction> action = executor.nextAction();
        assertEquals(Optional.of(PlanAction.done()), action);
        assertTrue(engine.executeAction(action.get()).turnEnded());
    }

    @Test
    void easyAndNormalBotsFireAffordableFallbackShotWhenNearbyEstimateExceedsBudget() {
        for (BotDifficulty difficulty : List.of(BotDifficulty.EASY, BotDifficulty.NORMAL)) {
            GameConfig lowBudget = new GameConfig(
                    8, 8, 300, 1800, 150, 200, 100, 1_000_000, 0, true, 10_000);
            GameEngine engine = GameEngine.withSpawns(
                    lowBudget,
                    List.of(new HexGrid.Coord(4, 4), new HexGrid.Coord(3, 4))
            );
            engine.startTurn();
            PlanExecutor executor = BotPlanLibrary.planProgram(difficulty).newExecutor(
                    new HashMap<>(),
                    engine.contextForSeat(0),
                    engine.config().maxStatementsPerTurn()
            );

            boolean shotFired = false;
            for (int step = 0; step < 12; step++) {
                Optional<PlanAction> next = executor.nextAction();
                if (next.isEmpty()) {
                    break;
                }
                if (next.get().type() == PlanAction.Type.SHOOT) {
                    shotFired = true;
                    break;
                }
                if (engine.executeAction(next.get()).turnEnded()) {
                    break;
                }
            }
            assertTrue(shotFired, () -> difficulty + " should fire affordable fallback shot instead of done");
        }
    }

    @Test
    void botsNavigateAroundInterveningObstacleWithoutSlammingMountain() {
        GameConfig config = new GameConfig(8, 8, 300, 1800, 5_000, 100, 100, 1_000_000, 5, true, 10_000);
        GameEngine engine = GameEngine.withSpawns(config, List.of(
                new HexGrid.Coord(4, 4),
                new HexGrid.Coord(1, 4)
        ));
        engine.territory().regionAt(3, 4).setTerrain(com.hexscript.engine.Terrain.OBSTACLE);
        engine.startTurn();

        PlanExecutor executor = BotPlanLibrary.planProgram(BotDifficulty.NORMAL).newExecutor(
                new HashMap<>(),
                engine.contextForSeat(0),
                engine.config().maxStatementsPerTurn()
        );
        for (int step = 0; step < 30; step++) {
            Optional<PlanAction> next = executor.nextAction();
            if (next.isEmpty()) {
                break;
            }
            GameEngine.ActionOutcome outcome = engine.executeAction(next.get());
            assertFalse(outcome.event().message().contains("blocked by obstacle"),
                    () -> "Bot slammed into obstacle: " + outcome.event().message());
            if (outcome.turnEnded()) {
                break;
            }
        }
        assertTrue(executor.runtimeError().isEmpty());
        assertFalse(executor.isStepLimitReached());
        assertTrue(engine.player(0).crew().row() != 4 || engine.player(0).crew().col() != 4,
                "Bot should route around obstacle instead of staying stationary");
    }

    @Test
    void botsTerminateCleanlyWhenCompletelyBoxedInByObstacles() {
        for (BotDifficulty difficulty : BotDifficulty.values()) {
            GameConfig config = new GameConfig(6, 6, 300, 1800, 5_000, 100, 100, 1_000_000, 5, true, 10_000);
            GameEngine engine = GameEngine.withSpawns(config, List.of(
                    new HexGrid.Coord(2, 2),
                    new HexGrid.Coord(5, 5)
            ));
            for (HexGrid.Coord neighbor : HexGrid.neighbors(6, 6, 2, 2)) {
                engine.territory().regionAt(neighbor.row(), neighbor.col()).setTerrain(com.hexscript.engine.Terrain.OBSTACLE);
            }
            engine.startTurn();
            PlanExecutor executor = BotPlanLibrary.planProgram(difficulty).newExecutor(
                    new HashMap<>(),
                    engine.contextForSeat(0),
                    engine.config().maxStatementsPerTurn()
            );
            for (int step = 0; step < 30; step++) {
                Optional<PlanAction> next = executor.nextAction();
                if (next.isEmpty() || engine.executeAction(next.get()).turnEnded()) {
                    break;
                }
            }
            assertTrue(executor.runtimeError().isEmpty(), () -> "Runtime error for " + difficulty);
            assertFalse(executor.isStepLimitReached(), () -> "Step limit reached for " + difficulty);
        }
    }
}
