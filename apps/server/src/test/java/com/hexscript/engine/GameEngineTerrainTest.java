package com.hexscript.engine;

import com.hexscript.lang.Direction;
import com.hexscript.lang.PlanAction;
import org.junit.jupiter.api.Test;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import java.util.Random;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class GameEngineTerrainTest {

    @Test
    void symmetricTerrainAcrossFiftySeedsPreservesSymmetrySpawnSafetyAndConnectivity() {
        for (int seed = 1; seed <= 50; seed++) {
            int rows = (seed % 2 == 0) ? 20 : 10;
            int cols = (seed % 2 == 0) ? 15 : 10;
            GameConfig config = new GameConfig(
                    rows, cols, 300, 1800, 10_000, 100, 100, 1_000_000, 5, true, 10_000,
                    null, null, true, false
            );
            GameEngine engine = new GameEngine(config, 2, new Random(seed * 997L));
            Territory territory = engine.territory();

            assertTrue(territory.countTerrain(Terrain.GOLD_VEIN) > 0, "Expected gold veins on seed " + seed);
            assertTrue(territory.countTerrain(Terrain.OBSTACLE) > 0, "Expected obstacles on seed " + seed);

            // 180-degree rotational symmetry
            for (int r = 0; r < rows; r++) {
                for (int c = 0; c < cols; c++) {
                    assertEquals(
                            territory.regionAt(r, c).terrain(),
                            territory.regionAt(rows - 1 - r, cols - 1 - c).terrain(),
                            "Symmetry mismatch at (" + r + "," + c + ") seed=" + seed
                    );
                }
            }

            // Spawn & adjacency safety
            for (PlayerState player : engine.players()) {
                HexGrid.Coord spawn = player.centerCoord();
                assertEquals(Terrain.NORMAL, territory.regionAt(spawn.row(), spawn.col()).terrain());
                for (HexGrid.Coord neighbor : HexGrid.neighbors(rows, cols, spawn.row(), spawn.col())) {
                    assertFalse(
                            territory.regionAt(neighbor.row(), neighbor.col()).terrain() == Terrain.OBSTACLE,
                            "Obstacle adjacent to spawn on seed " + seed
                    );
                }
            }

            // BFS connectivity over all non-OBSTACLE tiles
            HexGrid.Coord start = engine.player(0).centerCoord();
            HexGrid.Coord opponent = engine.player(1).centerCoord();
            boolean[][] visited = new boolean[rows][cols];
            Deque<HexGrid.Coord> queue = new ArrayDeque<>();
            visited[start.row()][start.col()] = true;
            queue.addLast(start);
            int reachable = 0;
            while (!queue.isEmpty()) {
                HexGrid.Coord cur = queue.removeFirst();
                reachable++;
                for (HexGrid.Coord next : HexGrid.neighbors(rows, cols, cur.row(), cur.col())) {
                    if (!visited[next.row()][next.col()]
                            && territory.regionAt(next.row(), next.col()).terrain() != Terrain.OBSTACLE) {
                        visited[next.row()][next.col()] = true;
                        queue.addLast(next);
                    }
                }
            }
            assertTrue(visited[opponent.row()][opponent.col()], "Opponent unreachable on seed " + seed);
            assertEquals(rows * cols - territory.countTerrain(Terrain.OBSTACLE), reachable,
                    "Disconnected non-obstacle component on seed " + seed);
        }
    }

    @Test
    void smallBoardsNeverPlaceObstaclesAndKeepSpawnsSafe() {
        for (int[] dims : new int[][]{{4, 4}, {5, 10}, {6, 5}}) {
            GameConfig config = new GameConfig(
                    dims[0], dims[1], 300, 1800, 5_000, 100, 100, 1_000_000, 5, true, 10_000,
                    null, null, true, false
            );
            GameEngine engine = new GameEngine(config, 2, new Random(42L));
            assertEquals(0, engine.territory().countTerrain(Terrain.OBSTACLE));
            for (PlayerState player : engine.players()) {
                HexGrid.Coord spawn = player.centerCoord();
                assertEquals(Terrain.NORMAL, engine.territory().regionAt(spawn.row(), spawn.col()).terrain());
            }
        }
    }

    @Test
    void obstacleBlocksMoveAndCanMoveWastesShootAndAllowsRadar() {
        GameConfig config = new GameConfig(6, 6, 300, 1800, 1_000, 100, 100, 1_000_000, 5, true, 10_000);
        GameEngine engine = GameEngine.withSpawns(config, List.of(
                new HexGrid.Coord(2, 2),
                new HexGrid.Coord(0, 2)
        ));
        engine.territory().regionAt(1, 2).setTerrain(Terrain.OBSTACLE);
        engine.startTurn();

        GameContext ctx = engine.contextForSeat(0);
        assertEquals(0, ctx.canMove(Direction.UP));
        assertEquals(1, ctx.canMove(Direction.DOWN));
        // Radar penetrates obstacle: Seat 1 at (0, 2) is distance 2 UP from (2, 2) -> code 21
        assertEquals(21, ctx.opponent());
        assertEquals(202, ctx.nearby(Direction.UP)); // dist 2, floor(log10(100)) == 2 -> 100 * 2 + 2

        int beforeBudget = engine.player(0).budget();
        GameEngine.ActionOutcome moveOutcome = engine.executeAction(PlanAction.move(Direction.UP));
        assertFalse(moveOutcome.turnEnded());
        assertTrue(moveOutcome.event().message().contains("blocked by obstacle at (1, 2)"));
        assertEquals(2, engine.player(0).crew().row());
        assertEquals(2, engine.player(0).crew().col());
        assertEquals(beforeBudget - 1, engine.player(0).budget());

        GameEngine.ActionOutcome shootOutcome = engine.executeAction(PlanAction.shoot(Direction.UP, 40));
        assertFalse(shootOutcome.turnEnded());
        assertTrue(shootOutcome.event().message().contains("Shot obstacle at (1, 2)"));
        assertEquals(1, shootOutcome.metrics().shotsFiredDelta());
        assertEquals(0L, shootOutcome.metrics().damageDealtDelta());
        assertEquals(beforeBudget - 1 - 41, engine.player(0).budget());
    }

    @Test
    void fortressHalvesIncomingShootDamage() {
        GameConfig config = new GameConfig(6, 6, 300, 1800, 1_000, 100, 100, 1_000_000, 5, true, 10_000);
        GameEngine engine = GameEngine.withSpawns(config, List.of(
                new HexGrid.Coord(2, 2),
                new HexGrid.Coord(1, 2)
        ));
        Region target = engine.territory().regionAt(1, 2);
        target.setTerrain(Terrain.FORTRESS);
        target.claimOrAddDeposit(1, 100); // deposit 200
        engine.startTurn();

        engine.executeAction(PlanAction.shoot(Direction.UP, 100));
        assertEquals(150, target.depositInt());
    }

    @Test
    void ruinGrantsOneTime500BudgetBountyAndBecomesNormal() {
        GameConfig config = new GameConfig(6, 6, 300, 1800, 1_000, 100, 100, 1_000_000, 5, true, 10_000);
        GameEngine engine = GameEngine.withSpawns(config, List.of(
                new HexGrid.Coord(2, 2),
                new HexGrid.Coord(5, 5)
        ));
        engine.territory().regionAt(1, 2).setTerrain(Terrain.RUIN);
        engine.startTurn();

        int before = engine.player(0).budget();
        engine.executeAction(PlanAction.move(Direction.UP));
        assertEquals(before - 1 + 500, engine.player(0).budget());
        assertEquals(Terrain.NORMAL, engine.territory().regionAt(1, 2).terrain());

        engine.executeAction(PlanAction.move(Direction.DOWN));
        int beforeSecond = engine.player(0).budget();
        engine.executeAction(PlanAction.move(Direction.UP));
        assertEquals(beforeSecond - 1, engine.player(0).budget());
    }

    @Test
    void watchtowerExpandsFogVisionAndFogBlocksRadarRays() {
        GameConfig fogConfig = new GameConfig(
                8, 8, 300, 1800, 1_000, 100, 100, 1_000_000, 5, true, 10_000,
                null, null, false, true, 0
        );
        GameEngine engine = GameEngine.withSpawns(fogConfig, List.of(
                new HexGrid.Coord(4, 4),
                new HexGrid.Coord(1, 4)
        ));
        engine.startTurn();
        GameContext ctx = engine.contextForSeat(0);
        // Distance 3 away in fog without watchtower -> hidden from radar
        assertEquals(0, ctx.opponent());
        assertEquals(0, ctx.nearby(Direction.UP));

        // Claim a WATCHTOWER at (3, 4) (distance 2 from (1, 4)) -> reveals enemy at (1, 4)
        Region watchtower = engine.territory().regionAt(3, 4);
        watchtower.setTerrain(Terrain.WATCHTOWER);
        watchtower.claimOrAddDeposit(0, 10);
        engine.invalidateVisionCache();
        assertEquals(31, ctx.opponent());

        // Obstacle at (2, 4) blocks radar ray in fogOfWar even if in range
        engine.territory().regionAt(2, 4).setTerrain(Terrain.OBSTACLE);
        engine.invalidateVisionCache();
        assertEquals(0, ctx.nearby(Direction.UP));
    }

    @Test
    void territoryControlVictoryTriggersAfterTwoConsecutiveFullRoundsFromTurn6() {
        GameConfig config = new GameConfig(
                4, 4, 300, 1800, 10_000, 100, 100, 1_000_000, 5, true, 10_000,
                null, 50, false, false, 60
        );
        GameEngine engine = GameEngine.withSpawns(config, List.of(
                new HexGrid.Coord(0, 0),
                new HexGrid.Coord(3, 3)
        ));
        // Give Seat 0 10 of 16 tiles (>= 60%)
        int claimed = 1;
        for (int r = 0; r < 4 && claimed < 10; r++) {
            for (int c = 0; c < 4 && claimed < 10; c++) {
                if ((r == 0 && c == 0) || (r == 3 && c == 3)) continue;
                engine.territory().regionAt(r, c).claimOrAddDeposit(0, 10);
                claimed++;
            }
        }

        // Advance through Turns 1..5
        for (int t = 1; t <= 5; t++) {
            engine.startTurn(); // Seat 0
            engine.executeAction(PlanAction.done());
            engine.startTurn(); // Seat 1
            engine.executeAction(PlanAction.done());
        }
        assertFalse(engine.isGameOver());
        assertEquals(0, engine.territoryControlStreak(0));

        // Turn 6 full round
        engine.startTurn();
        engine.executeAction(PlanAction.done());
        engine.startTurn();
        engine.executeAction(PlanAction.done());
        // Turn 7 start evaluates end of Turn 6? Or Turn 6 end of Seat 1! Let's check when Turn 7 starts:
        engine.startTurn();
        assertFalse(engine.isGameOver());
        assertEquals(1, engine.territoryControlStreak(0));
        engine.executeAction(PlanAction.done());
        engine.startTurn(); // Seat 1 Turn 7
        engine.executeAction(PlanAction.done());
        engine.startTurn(); // End of Turn 7 -> streak 2 -> Seat 0 wins!
        assertTrue(engine.isGameOver());
        assertEquals(0, engine.winnerSeat().orElseThrow());
        assertEquals("TERRITORY_CONTROL", engine.winReason());
    }

    @Test
    void territoryControlDoesNotPickAWinnerWhenBothSeatsTieAt50Percent() {
        GameConfig config = new GameConfig(
                4, 4, 300, 1800, 10_000, 100, 100, 1_000_000, 5, true, 10_000,
                null, 50, false, false, 50
        );
        GameEngine engine = GameEngine.withSpawns(config, List.of(
                new HexGrid.Coord(0, 0),
                new HexGrid.Coord(3, 3)
        ));
        // Give Seat 0 top two rows (8 tiles = 50%), Seat 1 bottom two rows (8 tiles = 50%)
        for (int r = 0; r < 2; r++) {
            for (int c = 0; c < 4; c++) {
                if (r == 0 && c == 0) continue;
                engine.territory().regionAt(r, c).claimOrAddDeposit(0, 10);
            }
        }
        for (int r = 2; r < 4; r++) {
            for (int c = 0; c < 4; c++) {
                if (r == 3 && c == 3) continue;
                engine.territory().regionAt(r, c).claimOrAddDeposit(1, 10);
            }
        }

        for (int t = 1; t <= 7; t++) {
            engine.startTurn();
            engine.executeAction(PlanAction.done());
            engine.startTurn();
            engine.executeAction(PlanAction.done());
        }
        engine.startTurn();
        assertFalse(engine.isGameOver());
        assertEquals(2, engine.territoryControlStreak(0));
        assertEquals(2, engine.territoryControlStreak(1));
    }

    @Test
    void thirtyByThirtySymmetricTerrainKeepsSpawnsAndNeighborsPassable() {
        GameConfig config = new GameConfig(
                30, 30, 300, 1800, 10_000, 100, 100, 1_000_000, 5, true, 10_000,
                null, 50, true, false, 0
        );
        GameEngine engine = GameEngine.withSpawns(
                config,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(27, 27)),
                new java.util.Random(42)
        );
        Territory territory = engine.territory();
        for (int seat = 0; seat < 2; seat++) {
            HexGrid.Coord spawn = engine.player(seat).centerCoord();
            assertEquals(com.hexscript.engine.Terrain.NORMAL, territory.regionAt(spawn.row(), spawn.col()).terrain());
            for (HexGrid.Coord neighbor : HexGrid.neighbors(30, 30, spawn.row(), spawn.col())) {
                assertFalse(
                        territory.regionAt(neighbor.row(), neighbor.col()).terrain() == com.hexscript.engine.Terrain.OBSTACLE);
            }
        }
    }
}
