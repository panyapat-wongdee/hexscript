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
}
