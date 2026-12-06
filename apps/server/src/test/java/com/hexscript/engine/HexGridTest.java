package com.hexscript.engine;

import com.hexscript.lang.Direction;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class HexGridTest {

    private static Direction opposite(Direction dir) {
        return switch (dir) {
            case UP -> Direction.DOWN;
            case DOWN -> Direction.UP;
            case UP_RIGHT -> Direction.DOWN_LEFT;
            case DOWN_LEFT -> Direction.UP_RIGHT;
            case DOWN_RIGHT -> Direction.UP_LEFT;
            case UP_LEFT -> Direction.DOWN_RIGHT;
        };
    }

    @Test
    void stepFollowsEvenOddColumnParityAndMaintainsSymmetry() {
        int rows = 6;
        int cols = 7;

        // Explicit parity checks for even column (col = 2)
        assertEquals(Optional.of(new HexGrid.Coord(1, 2)), HexGrid.step(rows, cols, 2, 2, Direction.UP));
        assertEquals(Optional.of(new HexGrid.Coord(2, 3)), HexGrid.step(rows, cols, 2, 2, Direction.UP_RIGHT));
        assertEquals(Optional.of(new HexGrid.Coord(3, 3)), HexGrid.step(rows, cols, 2, 2, Direction.DOWN_RIGHT));
        assertEquals(Optional.of(new HexGrid.Coord(3, 2)), HexGrid.step(rows, cols, 2, 2, Direction.DOWN));
        assertEquals(Optional.of(new HexGrid.Coord(3, 1)), HexGrid.step(rows, cols, 2, 2, Direction.DOWN_LEFT));
        assertEquals(Optional.of(new HexGrid.Coord(2, 1)), HexGrid.step(rows, cols, 2, 2, Direction.UP_LEFT));

        // Explicit parity checks for odd column (col = 3)
        assertEquals(Optional.of(new HexGrid.Coord(1, 3)), HexGrid.step(rows, cols, 2, 3, Direction.UP));
        assertEquals(Optional.of(new HexGrid.Coord(1, 4)), HexGrid.step(rows, cols, 2, 3, Direction.UP_RIGHT));
        assertEquals(Optional.of(new HexGrid.Coord(2, 4)), HexGrid.step(rows, cols, 2, 3, Direction.DOWN_RIGHT));
        assertEquals(Optional.of(new HexGrid.Coord(3, 3)), HexGrid.step(rows, cols, 2, 3, Direction.DOWN));
        assertEquals(Optional.of(new HexGrid.Coord(2, 2)), HexGrid.step(rows, cols, 2, 3, Direction.DOWN_LEFT));
        assertEquals(Optional.of(new HexGrid.Coord(1, 2)), HexGrid.step(rows, cols, 2, 3, Direction.UP_LEFT));

        // Universal symmetry invariant across every cell on the board
        for (int r = 0; r < rows; r++) {
            for (int c = 0; c < cols; c++) {
                final int row = r;
                final int col = c;
                for (Direction dir : Direction.values()) {
                    Optional<HexGrid.Coord> next = HexGrid.step(rows, cols, row, col, dir);
                    if (next.isPresent()) {
                        HexGrid.Coord target = next.get();
                        Optional<HexGrid.Coord> back = HexGrid.step(
                                rows, cols, target.row(), target.col(), opposite(dir));
                        assertEquals(Optional.of(new HexGrid.Coord(row, col)), back,
                                () -> "Symmetry failed at (" + row + "," + col + ") dir " + dir);
                    }
                }
            }
        }
    }

    @Test
    void outOfBoundsStepsAndNeighborsReturnEmpty() {
        int rows = 4;
        int cols = 5;

        // Top-left corner (0, 0) - even col
        assertTrue(HexGrid.step(rows, cols, 0, 0, Direction.UP).isEmpty());
        assertTrue(HexGrid.step(rows, cols, 0, 0, Direction.UP_LEFT).isEmpty());
        assertTrue(HexGrid.step(rows, cols, 0, 0, Direction.DOWN_LEFT).isEmpty());
        assertEquals(Optional.of(new HexGrid.Coord(0, 1)), HexGrid.step(rows, cols, 0, 0, Direction.UP_RIGHT));
        assertEquals(Optional.of(new HexGrid.Coord(1, 1)), HexGrid.step(rows, cols, 0, 0, Direction.DOWN_RIGHT));
        assertEquals(Optional.of(new HexGrid.Coord(1, 0)), HexGrid.step(rows, cols, 0, 0, Direction.DOWN));

        // Top-odd cell (0, 1) cannot go UP_LEFT or UP_RIGHT
        assertTrue(HexGrid.step(rows, cols, 0, 1, Direction.UP).isEmpty());
        assertTrue(HexGrid.step(rows, cols, 0, 1, Direction.UP_LEFT).isEmpty());
        assertTrue(HexGrid.step(rows, cols, 0, 1, Direction.UP_RIGHT).isEmpty());

        // Bottom-even cell (3, 2) cannot go DOWN, DOWN_LEFT, DOWN_RIGHT
        assertTrue(HexGrid.step(rows, cols, 3, 2, Direction.DOWN).isEmpty());
        assertTrue(HexGrid.step(rows, cols, 3, 2, Direction.DOWN_LEFT).isEmpty());
        assertTrue(HexGrid.step(rows, cols, 3, 2, Direction.DOWN_RIGHT).isEmpty());

        // Out-of-bounds start
        assertTrue(HexGrid.step(rows, cols, -1, 0, Direction.DOWN).isEmpty());
        assertTrue(HexGrid.step(rows, cols, 4, 0, Direction.UP).isEmpty());
        assertEquals(List.of(), HexGrid.neighbors(rows, cols, -1, 0));
        assertEquals(6, HexGrid.neighbors(rows, cols, 2, 2).size());
        assertEquals(3, HexGrid.neighbors(rows, cols, 0, 0).size());
    }

    @Test
    void shortestDistanceComputesExactHexPathsAndIsThreadSafe() throws InterruptedException, ExecutionException {
        int rows = 10;
        int cols = 10;

        assertEquals(0, HexGrid.shortestDistance(rows, cols, 4, 4, 4, 4));
        for (HexGrid.Coord neighbor : HexGrid.neighbors(rows, cols, 4, 4)) {
            assertEquals(1, HexGrid.shortestDistance(rows, cols, 4, 4, neighbor.row(), neighbor.col()));
        }

        // (0,0) -> DOWN_RIGHT -> (1,1) -> DOWN_RIGHT -> (1,2) => distance 2
        assertEquals(2, HexGrid.shortestDistance(rows, cols, 0, 0, 1, 2));
        // Straight vertical distance
        assertEquals(5, HexGrid.shortestDistance(rows, cols, 1, 3, 6, 3));

        assertThrows(IllegalArgumentException.class,
                () -> HexGrid.shortestDistance(rows, cols, -1, 0, 2, 2));
        assertThrows(IllegalArgumentException.class,
                () -> HexGrid.shortestDistance(rows, cols, 0, 0, 10, 0));

        // Concurrent BFS calls across threads without shared mutable state
        ExecutorService pool = Executors.newFixedThreadPool(8);
        try {
            List<Callable<Boolean>> tasks = new ArrayList<>();
            for (int i = 0; i < 64; i++) {
                final int sRow = i % rows;
                final int sCol = (i * 3) % cols;
                final int eRow = (i * 7 + 1) % rows;
                final int eCol = (i * 5 + 2) % cols;
                tasks.add(() -> {
                    int d1 = HexGrid.shortestDistance(rows, cols, sRow, sCol, eRow, eCol);
                    int d2 = HexGrid.shortestDistance(rows, cols, eRow, eCol, sRow, sCol);
                    return d1 == d2 && d1 >= 0;
                });
            }
            for (Future<Boolean> future : pool.invokeAll(tasks)) {
                assertTrue(future.get());
            }
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void shortestDistanceMatchesReferenceBfsForEveryPairOnRectangularGrid() {
        int rows = 9;
        int cols = 8;
        for (int sr = 0; sr < rows; sr++) {
            for (int sc = 0; sc < cols; sc++) {
                int[][] bfsDist = new int[rows][cols];
                for (int[] row : bfsDist) {
                    java.util.Arrays.fill(row, -1);
                }
                java.util.Deque<HexGrid.Coord> queue = new java.util.ArrayDeque<>();
                bfsDist[sr][sc] = 0;
                queue.add(new HexGrid.Coord(sr, sc));
                while (!queue.isEmpty()) {
                    HexGrid.Coord cur = queue.removeFirst();
                    for (HexGrid.Coord next : HexGrid.neighbors(rows, cols, cur.row(), cur.col())) {
                        if (bfsDist[next.row()][next.col()] < 0) {
                            bfsDist[next.row()][next.col()] = bfsDist[cur.row()][cur.col()] + 1;
                            queue.add(next);
                        }
                    }
                }
                for (int er = 0; er < rows; er++) {
                    for (int ec = 0; ec < cols; ec++) {
                        assertEquals(bfsDist[er][ec], HexGrid.shortestDistance(rows, cols, sr, sc, er, ec),
                                "Mismatch for (" + sr + "," + sc + ") -> (" + er + "," + ec + ")");
                    }
                }
            }
        }
    }
}
