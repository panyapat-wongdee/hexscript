package com.hexscript.engine;

import com.hexscript.lang.PlanAction;
import com.hexscript.lang.PlanExecutor;
import com.hexscript.lang.PlanParser;
import com.hexscript.lang.PlanProgram;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;

class HexScriptExecutionParityTest {

    private static Path resolveRepoRoot() {
        Path cwd = Path.of("").toAbsolutePath().normalize();
        if (Files.exists(cwd.resolve("docs/parity/hexscript-exec-corpus.json"))) {
            return cwd;
        }
        Path parent = cwd.getParent();
        if (parent != null && Files.exists(parent.resolve("docs/parity/hexscript-exec-corpus.json"))) {
            return parent;
        }
        Path grandParent = parent != null ? parent.getParent() : null;
        if (grandParent != null && Files.exists(grandParent.resolve("docs/parity/hexscript-exec-corpus.json"))) {
            return grandParent;
        }
        throw new IllegalStateException("Cannot locate docs/parity/hexscript-exec-corpus.json from " + cwd);
    }

    @Test
    void javaEngineMatchesSharedExecutionParityCorpus() throws Exception {
        Path corpusPath = resolveRepoRoot().resolve("docs/parity/hexscript-exec-corpus.json");
        ObjectMapper mapper = new ObjectMapper();
        JsonNode root = mapper.readTree(Files.readString(corpusPath));

        for (JsonNode tc : root.get("cases")) {
            String id = tc.get("id").stringValue();
            int rows = tc.get("rows").asInt();
            int cols = tc.get("cols").asInt();
            int initBudget = tc.get("initBudget").asInt();
            int initCenterDeposit = tc.get("initCenterDeposit").asInt();
            int maxDeposit = tc.get("maxDeposit").asInt();
            int interestPct = tc.get("interestPct").asInt();
            int maxStatements = tc.get("maxStatementsPerTurn").asInt();
            boolean fogOfWar = tc.get("fogOfWar").asBoolean();

            GameConfig config = new GameConfig(
                    rows, cols, 300, 1800,
                    initBudget, initCenterDeposit, 50, maxDeposit, interestPct,
                    true, maxStatements, 1, 100, false, fogOfWar, 0
            );

            List<HexGrid.Coord> spawns = new ArrayList<>();
            for (JsonNode sp : tc.get("spawns")) {
                spawns.add(new HexGrid.Coord(sp.get(0).asInt(), sp.get(1).asInt()));
            }
            GameEngine engine = GameEngine.withSpawns(config, spawns);

            if (tc.has("terrains")) {
                for (JsonNode terrainSpec : tc.get("terrains")) {
                    int r = terrainSpec.get("row").asInt();
                    int c = terrainSpec.get("col").asInt();
                    Terrain t = Terrain.valueOf(terrainSpec.get("terrain").stringValue());
                    engine.territory().regionAt(r, c).setTerrain(t);
                }
            }

            engine.startTurn();
            PlanProgram program = PlanParser.parse(tc.get("script").stringValue());
            Map<String, Integer> vars = new HashMap<>();
            GameContext ctx = engine.contextForSeat(0);
            PlanExecutor executor = new PlanExecutor(program, vars, ctx, maxStatements);

            while (!executor.isFinished()) {
                var maybeAction = executor.nextAction();
                if (maybeAction.isEmpty()) {
                    break;
                }
                GameEngine.ActionOutcome outcome = engine.executeAction(maybeAction.get());
                if (outcome.turnEnded()) {
                    break;
                }
            }

            if (tc.has("expectedCrew")) {
                assertEquals(tc.get("expectedCrew").get(0).asInt(), engine.player(0).crew().row(), id + " crew row");
                assertEquals(tc.get("expectedCrew").get(1).asInt(), engine.player(0).crew().col(), id + " crew col");
            }
            if (tc.has("expectedCenter")) {
                assertEquals(tc.get("expectedCenter").get(0).asInt(), engine.player(0).centerRow(), id + " center row");
                assertEquals(tc.get("expectedCenter").get(1).asInt(), engine.player(0).centerCol(), id + " center col");
            }
            if (tc.has("expectedEndBudget")) {
                assertEquals(tc.get("expectedEndBudget").asInt(), engine.player(0).budget(), id + " budget");
            }
            if (tc.has("expectedOwnedDepositAtCrew")) {
                int cr = engine.player(0).crew().row();
                int cc = engine.player(0).crew().col();
                assertEquals(tc.get("expectedOwnedDepositAtCrew").asInt(),
                        engine.territory().regionAt(cr, cc).depositInt(), id + " crew tile deposit");
            }
            if (tc.has("expectedTargetDeposit")) {
                JsonNode td = tc.get("expectedTargetDeposit");
                assertEquals(td.get("deposit").asInt(),
                        engine.territory().regionAt(td.get("row").asInt(), td.get("col").asInt()).depositInt(),
                        id + " target deposit");
            }
            if (tc.has("expectedVariables")) {
                tc.get("expectedVariables").properties().forEach(entry ->
                        assertEquals(entry.getValue().asInt(), vars.get(entry.getKey()), id + " var " + entry.getKey()));
            }
            if (tc.has("expectedStepLimitReached")) {
                assertEquals(tc.get("expectedStepLimitReached").asBoolean(),
                        executor.isStepLimitReached(), id + " stepLimitReached");
            }
        }
    }
}
