package com.hexscript.lang;

import com.hexscript.engine.GameContext;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PlanExecutorTest {

    private static class StubGameContext implements GameContext {
        int rows = 20;
        int cols = 15;
        int curRow = 3;
        int curCol = 4;
        int budget = 10_000;
        int deposit = 200;
        int interest = 5;
        int maxDeposit = 1_000_000;
        int random = 4;
        int opponent = 0;
        int turn = 1;
        int centerRow = 3;
        int centerCol = 4;
        final Map<Direction, Integer> nearbyByDir = new HashMap<>();

        @Override public int rows() { return rows; }
        @Override public int cols() { return cols; }
        @Override public int curRow() { return curRow; }
        @Override public int curCol() { return curCol; }
        @Override public int budget() { return budget; }
        @Override public int deposit() { return deposit; }
        @Override public int interest() { return interest; }
        @Override public int maxDeposit() { return maxDeposit; }
        @Override public int random() { return random; }
        @Override public int opponent() { return opponent; }
        @Override public int nearby(Direction direction) { return nearbyByDir.getOrDefault(direction, 0); }
        @Override public int turn() { return turn; }
        @Override public int centerRow() { return centerRow; }
        @Override public int centerCol() { return centerCol; }
        @Override public int canMove(Direction direction) { return nearbyByDir.containsKey(direction) ? 0 : 1; }
    }

    private static Path resolveRepoPath(String serverRelative) {
        Path direct = Path.of(serverRelative);
        if (Files.exists(direct)) {
            return direct;
        }
        return Path.of("apps/server").resolve(serverRelative);
    }

    private static List<PlanAction> drain(PlanExecutor executor) {
        List<PlanAction> actions = new ArrayList<>();
        while (true) {
            Optional<PlanAction> next = executor.nextAction();
            if (next.isEmpty()) {
                break;
            }
            actions.add(next.get());
        }
        return actions;
    }

    @Test
    void executesAllActionTypesAndStopsAfterDoneOrProgramEnd() throws SyntaxError {
        PlanProgram withDone = PlanParser.parse("""
                move upright
                invest 50
                collect 25
                shoot downleft 100
                relocate
                done
                invest 999
                """);
        PlanExecutor exec = withDone.newExecutor(new HashMap<>(), new StubGameContext());

        assertEquals(Optional.of(PlanAction.move(Direction.UP_RIGHT)), exec.nextAction());
        assertEquals(Optional.of(PlanAction.invest(50)), exec.nextAction());
        assertEquals(Optional.of(PlanAction.collect(25)), exec.nextAction());
        assertEquals(Optional.of(PlanAction.shoot(Direction.DOWN_LEFT, 100)), exec.nextAction());
        assertEquals(Optional.of(PlanAction.relocate()), exec.nextAction());
        assertEquals(Optional.of(PlanAction.done()), exec.nextAction());
        assertEquals(Optional.empty(), exec.nextAction());
        assertEquals(Optional.empty(), exec.nextAction());
        assertFalse(exec.isStepLimitReached());
        assertTrue(exec.runtimeError().isEmpty());

        PlanProgram withoutDone = PlanParser.parse("move up\ninvest 1");
        List<PlanAction> actions = drain(withoutDone.newExecutor(new HashMap<>(), new StubGameContext()));
        assertEquals(List.of(PlanAction.move(Direction.UP), PlanAction.invest(1)), actions);
    }

    @Test
    void respectsTruthinessAndSpecialReadOnlyVariablesVsCaseSensitiveUserVariables() throws SyntaxError {
        StubGameContext ctx = new StubGameContext();
        ctx.rows = 12;
        ctx.cols = 9;
        ctx.curRow = 2;
        ctx.curCol = 6;
        ctx.budget = 777;
        ctx.deposit = 400;
        ctx.interest = 8;
        ctx.maxDeposit = 50_000;
        ctx.random = 17;
        ctx.opponent = 12;
        ctx.nearbyByDir.put(Direction.UP, 203);

        PlanProgram program = PlanParser.parse("""
                rows = 1
                cols = 2
                currow = 3
                curcol = 4
                budget = 5
                deposit = 6
                int = 7
                maxdeposit = 8
                random = 9
                Budget = 99
                Deposit = 88
                if (0 - 5) then invest 1 else collect (deposit / 4)
                invest (rows + cols + currow + curcol + budget + int + maxdeposit + random)
                invest (Budget + Deposit)
                shoot up (nearby up + opponent)
                """);

        Map<String, Integer> vars = new HashMap<>();
        List<PlanAction> actions = drain(program.newExecutor(vars, ctx));

        assertEquals(List.of(
                PlanAction.collect(100),
                PlanAction.invest(12 + 9 + 2 + 6 + 777 + 8 + 50_000 + 17),
                PlanAction.invest(99 + 88),
                PlanAction.shoot(Direction.UP, 203 + 12)
        ), actions);

        assertEquals(Map.of("Budget", 99, "Deposit", 88), vars);
    }

    @Test
    void keepsAstStatelessAcrossConcurrentOrRepeatedExecutors() throws SyntaxError {
        PlanProgram program = PlanParser.parse("""
                i = 3
                while (i) {
                  invest i
                  i = i - 1
                }
                done
                """);

        Map<String, Integer> varsA = new HashMap<>();
        Map<String, Integer> varsB = new HashMap<>();
        PlanExecutor execA = program.newExecutor(varsA, new StubGameContext());
        PlanExecutor execB = program.newExecutor(varsB, new StubGameContext());

        assertEquals(Optional.of(PlanAction.invest(3)), execA.nextAction());
        assertEquals(Optional.of(PlanAction.invest(3)), execB.nextAction());
        assertEquals(Optional.of(PlanAction.invest(2)), execA.nextAction());
        assertEquals(Optional.of(PlanAction.invest(2)), execB.nextAction());
        assertEquals(Optional.of(PlanAction.invest(1)), execA.nextAction());
        assertEquals(Optional.of(PlanAction.done()), execA.nextAction());
        assertEquals(Optional.of(PlanAction.invest(1)), execB.nextAction());
        assertEquals(Optional.of(PlanAction.done()), execB.nextAction());

        assertEquals(0, varsA.get("i"));
        assertEquals(0, varsB.get("i"));
    }

    @Test
    void capsWhileLoopAt10000IterationsAndContinuesToSubsequentStatements() throws SyntaxError {
        PlanProgram program = PlanParser.parse("""
                i = 20000
                counter = 0
                while (i) {
                  collect i
                  i = i - 1
                  counter = counter + 1
                }
                invest counter
                done
                """);

        Map<String, Integer> vars = new HashMap<>();
        PlanExecutor executor = program.newExecutor(vars, new StubGameContext());
        List<PlanAction> actions = drain(executor);

        assertEquals(10_002, actions.size());
        assertEquals(PlanAction.collect(20_000), actions.get(0));
        assertEquals(PlanAction.collect(10_001), actions.get(9_999));
        assertEquals(PlanAction.invest(10_000), actions.get(10_000));
        assertEquals(PlanAction.done(), actions.get(10_001));
        assertFalse(executor.isStepLimitReached());
        assertTrue(executor.runtimeError().isEmpty());
    }

    @Test
    void nestedWhileLoopsExecuteAccuratelyWithinDefaultStepBudget() throws IOException, SyntaxError {
        String source = Files.readString(resolveRepoPath("src/test/AllPlanTestFiles/WhileTestFiles/whilePlan4.txt"));
        PlanProgram program = PlanParser.parse(source);
        Map<String, Integer> vars = new HashMap<>();
        PlanExecutor executor = program.newExecutor(vars, new StubGameContext());

        List<PlanAction> actions = drain(executor);
        assertEquals(List.of(PlanAction.invest(7500)), actions);
        assertFalse(executor.isStepLimitReached());
    }

    @Test
    void stopsInfiniteArithmeticLoopAtMaxStepsPerTurnWithoutCorruptingSubsequentTurns() throws SyntaxError {
        PlanProgram infinite = PlanParser.parse("""
                x = 0
                while (1) {
                  x = x + 1
                }
                """);

        PlanExecutor defaultBounded = infinite.newExecutor(new HashMap<>(), new StubGameContext());
        assertEquals(Optional.of(PlanAction.done()), defaultBounded.nextAction());
        assertTrue(defaultBounded.isStepLimitReached());
        assertEquals(Optional.empty(), defaultBounded.nextAction());

        Map<String, Integer> vars = new HashMap<>();
        PlanExecutor customBounded = infinite.newExecutor(vars, new StubGameContext(), 50);
        assertEquals(Optional.of(PlanAction.done()), customBounded.nextAction());
        assertTrue(customBounded.isStepLimitReached());
        assertEquals(Optional.empty(), customBounded.nextAction());

        // Subsequent turn using the same compiled PlanProgram works cleanly
        PlanProgram healthy = PlanParser.parse("t = t + 1\ninvest t");
        Map<String, Integer> healthyVars = new HashMap<>();
        assertEquals(List.of(PlanAction.invest(1)), drain(healthy.newExecutor(healthyVars, new StubGameContext())));
        assertEquals(List.of(PlanAction.invest(2)), drain(healthy.newExecutor(healthyVars, new StubGameContext())));
    }

    @Test
    void capturesDivisionByZeroInRuntimeErrorAndFinishesCleanly() throws SyntaxError {
        PlanProgram program = PlanParser.parse("""
                move up
                x = 10 / 0
                invest 50
                """);

        PlanExecutor executor = program.newExecutor(new HashMap<>(), new StubGameContext());
        assertEquals(Optional.of(PlanAction.move(Direction.UP)), executor.nextAction());
        assertEquals(Optional.empty(), executor.nextAction());
        assertTrue(executor.runtimeError().isPresent());
        assertTrue(executor.runtimeError().get().contains("/ by zero"));
        assertEquals(Optional.empty(), executor.nextAction());
    }

    @Test
    void replaysConstructionPlanAcrossRealisticContextStates() throws IOException, SyntaxError {
        String source = Files.readString(resolveRepoPath("src/ConstructionPlan.txt"));
        PlanProgram program = PlanParser.parse(source);

        StubGameContext ctx = new StubGameContext();
        ctx.budget = 10_000;
        ctx.deposit = 200;
        ctx.opponent = 15; // adjacent downleft (code 5)
        ctx.nearbyByDir.put(Direction.DOWN_LEFT, 101); // cost = 10 ^ (101 % 100 + 1) = 100

        Map<String, Integer> vars = new HashMap<>();
        PlanExecutor executor = program.newExecutor(vars, ctx);

        // First iteration: deposit=200 > 100 -> collect(50), then shoot downleft 100
        assertEquals(Optional.of(PlanAction.collect(50)), executor.nextAction());
        assertEquals(Optional.of(PlanAction.shoot(Direction.DOWN_LEFT, 100)), executor.nextAction());

        // Simulate deposit dropping to 0 and budget remaining -> exits while, invests 1
        ctx.deposit = 0;
        assertEquals(Optional.of(PlanAction.invest(1)), executor.nextAction());
        assertEquals(Optional.empty(), executor.nextAction());
        assertEquals(1, vars.get("t"));
        assertEquals(0, vars.get("m"));
    }

    @Test
    void tracksCurrentLineAcrossStatementsAndResetsOnFinish() throws SyntaxError {
        PlanProgram program = PlanParser.parse("""
                x = 1
                if (x) then {
                  y = 2
                  invest 10
                } else done
                done
                """);
        PlanExecutor executor = program.newExecutor(new HashMap<>(), new StubGameContext());
        assertEquals(0, executor.currentLine());

        assertEquals(Optional.of(PlanAction.invest(10)), executor.nextAction());
        assertEquals(4, executor.currentLine());

        assertEquals(Optional.of(PlanAction.done()), executor.nextAction());
        assertEquals(6, executor.currentLine());

        assertEquals(Optional.empty(), executor.nextAction());
        assertEquals(0, executor.currentLine());
    }

    @Test
    void capturesOverflowAndNegativeExponentWithLineNumberInRuntimeError() throws SyntaxError {
        PlanProgram powOverflow = PlanParser.parse("""
                move up
                x = 10 ^ 20
                done
                """);
        PlanExecutor exec1 = powOverflow.newExecutor(new HashMap<>(), new StubGameContext());
        assertEquals(Optional.of(PlanAction.move(Direction.UP)), exec1.nextAction());
        assertEquals(Optional.empty(), exec1.nextAction());
        assertTrue(exec1.runtimeError().isPresent());
        assertTrue(exec1.runtimeError().get().contains("Line 2:"));

        PlanProgram addOverflow = PlanParser.parse("""
                x = 2000000000 + 2000000000
                done
                """);
        PlanExecutor exec2 = addOverflow.newExecutor(new HashMap<>(), new StubGameContext());
        assertEquals(Optional.empty(), exec2.nextAction());
        assertTrue(exec2.runtimeError().isPresent());
        assertTrue(exec2.runtimeError().get().contains("Line 1:"));

        PlanProgram negPow = PlanParser.parse("""
                x = 2 ^ (0 - 1)
                done
                """);
        PlanExecutor exec3 = negPow.newExecutor(new HashMap<>(), new StubGameContext());
        assertEquals(Optional.empty(), exec3.nextAction());
        assertTrue(exec3.runtimeError().isPresent());
        assertTrue(exec3.runtimeError().get().contains("Line 1:"));

        PlanProgram minDiv = PlanParser.parse("""
                x = (0 - 2147483647 - 1) / (0 - 1)
                done
                """);
        PlanExecutor exec4 = minDiv.newExecutor(new HashMap<>(), new StubGameContext());
        assertEquals(Optional.empty(), exec4.nextAction());
        assertTrue(exec4.runtimeError().isPresent());
        assertTrue(exec4.runtimeError().get().contains("Line 1:"));
    }

    @Test
    void shortCircuitsLogicalOperatorsAndGuardsAbsMinValueOverflow() throws SyntaxError {
        PlanProgram shortCircuitAnd = PlanParser.parse("""
                x = 0
                if (x != 0 && 10 / x > 1) then invest 1 else done
                """);
        PlanExecutor andExec = shortCircuitAnd.newExecutor(new HashMap<>(), new StubGameContext());
        assertEquals(Optional.of(PlanAction.done()), andExec.nextAction());
        assertTrue(andExec.runtimeError().isEmpty());

        PlanProgram shortCircuitOr = PlanParser.parse("""
                x = 0
                if (1 || (10 / x) > 0) then invest 5 else done
                """);
        PlanExecutor orExec = shortCircuitOr.newExecutor(new HashMap<>(), new StubGameContext());
        assertEquals(Optional.of(PlanAction.invest(5)), orExec.nextAction());
        assertTrue(orExec.runtimeError().isEmpty());

        PlanProgram absOverflow = PlanParser.parse("""
                x = abs(0 - 2147483647 - 1)
                done
                """);
        PlanExecutor absExec = absOverflow.newExecutor(new HashMap<>(), new StubGameContext());
        assertEquals(Optional.empty(), absExec.nextAction());
        assertTrue(absExec.runtimeError().isPresent());
        assertTrue(absExec.runtimeError().get().toLowerCase().contains("overflow"));
    }

    @Test
    void enforcesTotalPerTurnStatementCeilingAcrossRepeatedActionSegments() throws SyntaxError {
        PlanProgram heavyLoop = PlanParser.parse("""
                i = 0
                while (i < 1000) {
                  a = a + 1
                  b = b + 1
                  c = c + 1
                  d = d + 1
                  invest 1
                  i = i + 1
                }
                """);
        PlanExecutor exec = heavyLoop.newExecutor(new HashMap<>(), new StubGameContext(), 20);
        List<PlanAction> actions = drain(exec);
        assertTrue(exec.isStepLimitReached());
        assertFalse(actions.isEmpty());
        assertEquals(PlanAction.done(), actions.get(actions.size() - 1));
    }

    @Test
    void supportsOptionalElseAndUnaryMinusInV2() throws SyntaxError {
        PlanProgram program = PlanParser.parse("""
                x = -5
                if (x < 0) then { x = -x }
                invest x
                done
                """);
        Map<String, Integer> vars = new HashMap<>();
        PlanExecutor exec = program.newExecutor(vars, new StubGameContext());
        List<PlanAction> actions = drain(exec);
        assertEquals(5, vars.get("x"));
        assertEquals(List.of(PlanAction.invest(5), PlanAction.done()), actions);
    }

    @Test
    void supportsDynamicDirectionsAndSafeOutOfRangeNoOps() throws SyntaxError {
        PlanProgram program = PlanParser.parse("""
                d = 1
                if (canmove(d)) then move(d)
                a = nearby(0)
                b = nearby(7)
                move(0)
                shoot(-1, 50)
                done
                """);
        Map<String, Integer> vars = new HashMap<>();
        PlanExecutor exec = program.newExecutor(vars, new StubGameContext());
        List<PlanAction> actions = drain(exec);
        assertEquals(0, vars.get("a"));
        assertEquals(0, vars.get("b"));
        assertEquals(List.of(PlanAction.move(Direction.UP), PlanAction.done()), actions);
        assertTrue(exec.runtimeError().isEmpty());
    }

    @Test
    void readsV2TerrainOwnerCenterDepositOwnedCountAndLogsMaxTenPerTurn() throws SyntaxError {
        PlanProgram program = PlanParser.parse("""
                t = terrain
                o = owner
                cd = centerdeposit
                oc = ownedcount
                i = 0
                while (i < 15) {
                  log i
                  i = i + 1
                }
                done
                """);
        Map<String, Integer> vars = new HashMap<>();
        List<String> logged = new java.util.ArrayList<>();
        GameContext ctx = new StubGameContext() {
            @Override public int terrainCode() { return 1; }
            @Override public int ownerCode() { return 1; }
            @Override public int centerDeposit() { return 250; }
            @Override public int ownedCount() { return 4; }
            @Override public void log(int value, int line) { logged.add(line + ":" + value); }
        };
        PlanExecutor exec = program.newExecutor(vars, ctx);
        List<PlanAction> actions = drain(exec);
        assertEquals(1, vars.get("t"));
        assertEquals(1, vars.get("o"));
        assertEquals(250, vars.get("cd"));
        assertEquals(4, vars.get("oc"));
        assertEquals(15, logged.size()); // Context receives calls; GameEngine caps recorded LOG events at 10/turn
        assertEquals(List.of(PlanAction.done()), actions);
    }

    @Test
    void capsUserVariablesAt128PerSeatWithRuntimeError() throws SyntaxError {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 129; i++) {
            sb.append("v").append(i).append(" = ").append(i).append('\n');
        }
        PlanProgram program = PlanParser.parse(sb.toString());
        Map<String, Integer> vars = new HashMap<>();
        PlanExecutor exec = program.newExecutor(vars, new StubGameContext());
        List<PlanAction> actions = drain(exec);
        assertEquals(List.of(), actions);
        assertTrue(exec.runtimeError().isPresent());
        assertTrue(exec.runtimeError().get().contains("Variable limit exceeded"));
        assertEquals(128, vars.size());
    }

    @Test
    void capsExcessiveSensorEvaluationsPerActionWithRuntimeError() throws SyntaxError {
        StringBuilder expr = new StringBuilder("opponent");
        for (int i = 0; i < 60; i++) {
            expr.append(" + opponent");
        }
        String script = "i = 0\nwhile (i < 1000) {\n x = " + expr + "\n i = i + 1\n}\ndone";
        PlanProgram program = PlanParser.parse(script);
        PlanExecutor exec = program.newExecutor(new HashMap<>(), new StubGameContext());
        List<PlanAction> actions = drain(exec);
        assertEquals(List.of(), actions);
        assertTrue(exec.runtimeError().isPresent());
        assertTrue(exec.runtimeError().get().contains("Sensor evaluation limit exceeded"));
    }

    @Test
    void ownedCountIsMeteredBySensorBudget() throws SyntaxError {
        StringBuilder expr = new StringBuilder("ownedcount");
        for (int i = 0; i < 60; i++) {
            expr.append(" + ownedcount");
        }
        String script = "i = 0\nwhile (i < 1000) {\n x = " + expr + "\n i = i + 1\n}\ndone";
        PlanProgram program = PlanParser.parse(script);
        PlanExecutor exec = program.newExecutor(new HashMap<>(), new StubGameContext());
        List<PlanAction> actions = drain(exec);
        assertEquals(List.of(), actions);
        assertTrue(exec.runtimeError().isPresent());
        assertTrue(exec.runtimeError().get().contains("50000"));
    }

    @Test
    void totalTurnSensorLimitReports250000AcrossActions() throws SyntaxError {
        StringBuilder expr = new StringBuilder("opponent");
        for (int i = 0; i < 99; i++) {
            expr.append(" + opponent");
        }
        // 100 sensor evals per iteration * 500 = 50,000 per action; 6 actions = 300,000 > 250,000
        StringBuilder script = new StringBuilder();
        for (int a = 0; a < 6; a++) {
            script.append("i = 0\nwhile (i < 490) {\n x = ").append(expr).append("\n i = i + 1\n}\ninvest 1\n");
        }
        script.append("done");
        PlanProgram program = PlanParser.parse(script.toString());
        PlanExecutor exec = program.newExecutor(new HashMap<>(), new StubGameContext());
        List<PlanAction> actions = drain(exec);
        assertTrue(actions.size() < 7);
        assertTrue(exec.runtimeError().isPresent());
        assertTrue(exec.runtimeError().get().contains("250000"));
    }

    @Test
    void deepNestedExpressionsTripExpressionEvalLimit() throws SyntaxError {
        StringBuilder expr = new StringBuilder("1");
        for (int i = 0; i < 100; i++) {
            expr.append(" + 1");
        }
        String script = "i = 0\nwhile (i < 6000) {\n x = " + expr + "\n i = i + 1\n}\ndone";
        PlanProgram program = PlanParser.parse(script);
        PlanExecutor exec = program.newExecutor(new HashMap<>(), new StubGameContext(), 20_000);
        List<PlanAction> actions = drain(exec);
        assertEquals(List.of(), actions);
        assertTrue(exec.runtimeError().isPresent());
        assertTrue(exec.runtimeError().get().contains("Expression evaluation limit exceeded"));
    }

    @Test
    void shootEvaluatesDirectionBeforeAmount() throws SyntaxError {
        PlanProgram invalidDirZeroDiv = PlanParser.parse("shoot(0, 1 / 0)\ndone");
        PlanExecutor exec = invalidDirZeroDiv.newExecutor(new HashMap<>(), new StubGameContext());
        List<PlanAction> actions = drain(exec);
        assertTrue(exec.runtimeError().isEmpty());
        assertEquals(List.of(PlanAction.done()), actions);
    }

    @Test
    void nestedParenthesizedBinaryChainsEvaluateWithoutStackOverflowOnTightStack() throws Exception {
        // 25 nested parens x 100-term additive chains = 2,500 binary ops; would overflow -Xss256k if left-recursive
        StringBuilder expr = new StringBuilder();
        for (int p = 0; p < 25; p++) {
            expr.append('(');
        }
        expr.append('0');
        for (int p = 0; p < 25; p++) {
            for (int c = 0; c < 100; c++) {
                expr.append("+1");
            }
            expr.append(')');
        }
        PlanProgram program = PlanParser.parse("x = " + expr + "\ndone");
        Map<String, Integer> vars = new HashMap<>();
        java.util.concurrent.atomic.AtomicReference<Throwable> failure = new java.util.concurrent.atomic.AtomicReference<>();
        Thread tight = new Thread(null, () -> {
            try {
                PlanExecutor exec = program.newExecutor(vars, new StubGameContext());
                List<PlanAction> actions = drain(exec);
                assertEquals(List.of(PlanAction.done()), actions);
                assertTrue(exec.runtimeError().isEmpty(), () -> "Unexpected runtime error: " + exec.runtimeError());
            } catch (Throwable t) {
                failure.set(t);
            }
        }, "tight-stack-256k", 256 * 1024);
        tight.start();
        tight.join(5_000);
        if (failure.get() != null) {
            throw new AssertionError("Evaluation failed on 256 KB stack", failure.get());
        }
        assertEquals(2_500, vars.get("x"));
    }

    @Test
    void emptyBlocksAreMeteredAgainstStatementLimit() throws SyntaxError {
        StringBuilder body = new StringBuilder();
        for (int i = 0; i < 300; i++) {
            body.append("{} ");
        }
        PlanProgram program = PlanParser.parse("while (1) { " + body + "}\ndone");
        PlanExecutor exec = program.newExecutor(new HashMap<>(), new StubGameContext(), 100);
        List<PlanAction> actions = drain(exec);
        assertTrue(exec.isStepLimitReached());
        assertEquals(List.of(PlanAction.done()), actions);
    }
}
