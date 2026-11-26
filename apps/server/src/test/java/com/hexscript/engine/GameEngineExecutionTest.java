package com.hexscript.engine;

import com.hexscript.lang.PlanAction;
import com.hexscript.lang.PlanExecutor;
import com.hexscript.lang.PlanParser;
import com.hexscript.lang.PlanProgram;
import com.hexscript.lang.SyntaxError;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Random;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class GameEngineExecutionTest {

    private static Path resolveRepoPath(String serverRelative) {
        Path direct = Path.of(serverRelative);
        if (Files.exists(direct)) {
            return direct;
        }
        return Path.of("apps/server").resolve(serverRelative);
    }

    private static GameConfig callVariableConfig() {
        return new GameConfig(5, 10, 300, 1800, 10_000, 500, 100, 1_000_000, 5, true, 10_000);
    }

    private static void runSingleTurn(GameEngine engine, PlanProgram program, Map<String, Integer> vars) {
        int seat = engine.activeSeatIndex();
        PlanExecutor executor = program.newExecutor(vars, engine.contextForSeat(seat), engine.config().maxStatementsPerTurn());
        while (!engine.isGameOver()) {
            Optional<PlanAction> next = executor.nextAction();
            if (next.isEmpty()) {
                break;
            }
            GameEngine.ActionOutcome outcome = engine.executeAction(next.get());
            if (outcome.turnEnded()) {
                break;
            }
        }
        assertTrue(executor.runtimeError().isEmpty(), () -> "Unexpected runtime error: " + executor.runtimeError());
    }

    @Test
    void executesCallVariableFixtureScriptsReadOnlyWithoutErrors() throws IOException, SyntaxError {
        List<String> fixtures = List.of(
                "src/test/AllPlanTestFiles/callVariableTestFiles/variable1.txt",
                "src/test/AllPlanTestFiles/callVariableTestFiles/variable2.txt",
                "src/test/AllPlanTestFiles/callVariableTestFiles/variable3.txt",
                "src/test/AllPlanTestFiles/callVariableTestFiles/variable4.txt",
                "src/test/AllPlanTestFiles/callVariableTestFiles/variable5.txt",
                "src/test/AllPlanTestFiles/callVariableTestFiles/variable6.txt",
                "src/test/AllPlanTestFiles/callVariableTestFiles/variable7.txt",
                "src/test/AllPlanTestFiles/callVariableTestFiles/runningPlans/plan1.txt"
        );

        for (String relativePath : fixtures) {
            String source = Files.readString(resolveRepoPath(relativePath));
            PlanProgram program = PlanParser.parse(source);
            GameEngine engine = new GameEngine(callVariableConfig(), 2, new Random(1234L));
            engine.startTurn();
            Map<String, Integer> vars = new HashMap<>();
            runSingleTurn(engine, program, vars);
            assertFalse(engine.player(0).isDefeated(), "Unexpected self-defeat on " + relativePath);
        }
    }

    @Test
    void variable3AndVariable5AndVariable7VerifySpecialVariablesAndBudgetEconomy() throws IOException, SyntaxError {
        // variable3: case-sensitive Cols/Rows vs special cols/rows
        PlanProgram var3 = PlanParser.parse(Files.readString(
                resolveRepoPath("src/test/AllPlanTestFiles/callVariableTestFiles/variable3.txt")));
        GameEngine engine3 = GameEngine.withSpawns(callVariableConfig(), List.of(
                new HexGrid.Coord(2, 2), new HexGrid.Coord(4, 9)));
        engine3.startTurn();
        Map<String, Integer> vars3 = new HashMap<>();
        runSingleTurn(engine3, var3, vars3);
        // Initial center deposit=500 + Cols(999) - Rows(555) + cols(10) - rows(5) = 949
        assertEquals(949.0, engine3.territory().regionAt(2, 2).deposit(), 1e-9);
        assertEquals(999, vars3.get("Cols"));
        assertEquals(555, vars3.get("Rows"));

        // variable5: invest 5000, move up, invest budget (rejected), invest budget (rejected), collect maxdeposit (rejected)
        PlanProgram var5 = PlanParser.parse(Files.readString(
                resolveRepoPath("src/test/AllPlanTestFiles/callVariableTestFiles/variable5.txt")));
        GameEngine engine5 = GameEngine.withSpawns(callVariableConfig(), List.of(
                new HexGrid.Coord(2, 2), new HexGrid.Coord(4, 9)));
        engine5.startTurn();
        runSingleTurn(engine5, var5, new HashMap<>());
        // 10000 - (1+5000) - 1(move) - 1(invest) - 1(invest) - 1(collect) = 4995
        assertEquals(4995, engine5.player(0).budget());
        assertEquals(5500.0, engine5.territory().regionAt(2, 2).deposit(), 1e-9);

        // variable7: invest 0 does not claim neutral tile; collect 0 still costs 1 fee
        PlanProgram var7 = PlanParser.parse(Files.readString(
                resolveRepoPath("src/test/AllPlanTestFiles/callVariableTestFiles/variable7.txt")));
        GameEngine engine7 = GameEngine.withSpawns(callVariableConfig(), List.of(
                new HexGrid.Coord(3, 3), new HexGrid.Coord(0, 9)));
        engine7.startTurn();
        runSingleTurn(engine7, var7, new HashMap<>());
        assertEquals(0, engine7.territory().regionAt(2, 3).ownerSeat());
        assertEquals(500.0, engine7.territory().regionAt(2, 3).deposit(), 1e-9);
        assertEquals(-1, engine7.territory().regionAt(1, 2).ownerSeat()); // invest deposit when deposit==0 leaves (1,2) neutral
    }

    @Test
    void infiniteCollectZeroLoopExhaustsBudgetAndTerminatesCleanly() throws SyntaxError {
        PlanProgram loop = PlanParser.parse("while (1) { collect 0 }");
        GameConfig smallBudget = new GameConfig(6, 6, 300, 1800, 15, 100, 100, 1_000_000, 5, true, 10_000);
        GameEngine engine = GameEngine.withSpawns(smallBudget, List.of(
                new HexGrid.Coord(2, 2), new HexGrid.Coord(5, 5)));
        engine.startTurn();

        runSingleTurn(engine, loop, new HashMap<>());
        assertEquals(0, engine.player(0).budget());
    }

    @Test
    void constructionPlanExecutesAcrossMultipleTurnsInTwoPlayerMatch() throws IOException, SyntaxError {
        String source = Files.readString(resolveRepoPath("src/ConstructionPlan.txt"));
        PlanProgram plan = PlanParser.parse(source);

        GameEngine engine = new GameEngine(GameConfig.defaults(), 2, new Random(77L));
        Map<String, Integer> vars0 = new HashMap<>();
        Map<String, Integer> vars1 = new HashMap<>();

        for (int turn = 0; turn < 10 && !engine.isGameOver(); turn++) {
            engine.startTurn();
            Map<String, Integer> vars = engine.activeSeatIndex() == 0 ? vars0 : vars1;
            runSingleTurn(engine, plan, vars);
        }

        assertTrue(engine.totalTurn() >= 1);
        assertTrue(vars0.getOrDefault("t", 0) >= 1);
    }
}
