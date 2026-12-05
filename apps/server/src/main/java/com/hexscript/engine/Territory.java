package com.hexscript.engine;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Random;
import java.util.Set;

/**
 * Instance-scoped 2D grid of {@link Region} tiles for a single match.
 */
public final class Territory {

    private final int rows;
    private final int cols;
    private final Region[][] grid;
    private int[] ownedCounts = new int[4];

    public Territory(GameConfig config) {
        Objects.requireNonNull(config, "config must not be null");
        this.rows = config.rows();
        this.cols = config.cols();
        this.grid = new Region[rows][cols];
        for (int r = 0; r < rows; r++) {
            for (int c = 0; c < cols; c++) {
                Region region = new Region(r, c, config.maxDeposit(), config.interestPct());
                region.setOwnerChangeListener(this::onRegionOwnerChanged);
                this.grid[r][c] = region;
            }
        }
    }

    private void onRegionOwnerChanged(int prevSeat, int nextSeat) {
        if (prevSeat >= 0 && prevSeat < ownedCounts.length && ownedCounts[prevSeat] > 0) {
            ownedCounts[prevSeat]--;
        }
        if (nextSeat >= 0) {
            if (nextSeat >= ownedCounts.length) {
                ownedCounts = java.util.Arrays.copyOf(ownedCounts, Math.max(nextSeat + 1, ownedCounts.length * 2));
            }
            ownedCounts[nextSeat]++;
        }
    }

    public int countOwned(int seatIndex) {
        if (seatIndex < 0 || seatIndex >= ownedCounts.length) {
            return 0;
        }
        return ownedCounts[seatIndex];
    }

    public int rows() {
        return rows;
    }

    public int cols() {
        return cols;
    }

    public boolean isInBounds(int row, int col) {
        return HexGrid.isInBounds(rows, cols, row, col);
    }

    public Region regionAt(int row, int col) {
        if (!isInBounds(row, col)) {
            throw new IllegalArgumentException("Out-of-bounds region coordinate (" + row + ", " + col + ")");
        }
        return grid[row][col];
    }

    public void applyInterestForSeat(int seatIndex, int realTurn) {
        for (int r = 0; r < rows; r++) {
            for (int c = 0; c < cols; c++) {
                if (grid[r][c].isOwnedBy(seatIndex)) {
                    grid[r][c].applyInterest(realTurn);
                }
            }
        }
    }

    public void clearRegionsOwnedBy(int seatIndex) {
        for (int r = 0; r < rows; r++) {
            for (int c = 0; c < cols; c++) {
                if (grid[r][c].isOwnedBy(seatIndex)) {
                    grid[r][c].clearOwner();
                }
            }
        }
    }

    public List<HexGrid.Coord> ownedCoords(int seatIndex) {
        List<HexGrid.Coord> coords = new ArrayList<>();
        for (int r = 0; r < rows; r++) {
            for (int c = 0; c < cols; c++) {
                if (grid[r][c].isOwnedBy(seatIndex)) {
                    coords.add(grid[r][c].coord());
                }
            }
        }
        return List.copyOf(coords);
    }

    public int countNonObstacleTiles() {
        return (rows * cols) - countTerrain(Terrain.OBSTACLE);
    }

    public int countTerrain(Terrain terrain) {
        Objects.requireNonNull(terrain, "terrain must not be null");
        int count = 0;
        for (int r = 0; r < rows; r++) {
            for (int c = 0; c < cols; c++) {
                if (grid[r][c].terrain() == terrain) {
                    count++;
                }
            }
        }
        return count;
    }

    /**
     * Populates symmetric 180-degree {@link Terrain#OBSTACLE} and {@link Terrain#GOLD_VEIN} pairs
     * while guaranteeing all non-obstacle tiles remain a single connected component.
     */
    public void generateSymmetricTerrain(List<HexGrid.Coord> spawns, Random random) {
        Objects.requireNonNull(spawns, "spawns must not be null");
        Objects.requireNonNull(random, "random must not be null");
        if (spawns.isEmpty() || rows * cols < 16) {
            return;
        }

        Set<HexGrid.Coord> spawnSet = new HashSet<>(spawns);
        record CoordPair(HexGrid.Coord a, HexGrid.Coord b) {}
        List<CoordPair> pairs = new ArrayList<>();
        for (int r = 0; r < rows; r++) {
            for (int c = 0; c < cols; c++) {
                int mr = rows - 1 - r;
                int mc = cols - 1 - c;
                if (r > mr || (r == mr && c >= mc)) {
                    continue;
                }
                HexGrid.Coord a = new HexGrid.Coord(r, c);
                HexGrid.Coord b = new HexGrid.Coord(mr, mc);
                if (!spawnSet.contains(a) && !spawnSet.contains(b)) {
                    pairs.add(new CoordPair(a, b));
                }
            }
        }
        Collections.shuffle(pairs, random);

        if (rows >= 6 && cols >= 6) {
            int targetObstaclePairs = Math.max(1, (int) Math.round((rows * cols * 0.09) / 2.0));
            int obstacleCount = 0;
            int obstaclePairs = 0;
            HexGrid.Coord bfsStart = spawns.get(0);

            for (CoordPair pair : pairs) {
                if (obstaclePairs >= targetObstaclePairs) {
                    break;
                }
                if (isAdjacentOrEqualToAny(pair.a(), spawns) || isAdjacentOrEqualToAny(pair.b(), spawns)) {
                    continue;
                }
                regionAt(pair.a().row(), pair.a().col()).setInitialTerrain(Terrain.OBSTACLE);
                regionAt(pair.b().row(), pair.b().col()).setInitialTerrain(Terrain.OBSTACLE);
                int candidateObstacles = obstacleCount + 2;
                if (countReachableNonObstacles(bfsStart) == rows * cols - candidateObstacles) {
                    obstacleCount = candidateObstacles;
                    obstaclePairs++;
                } else {
                    regionAt(pair.a().row(), pair.a().col()).setInitialTerrain(Terrain.NORMAL);
                    regionAt(pair.b().row(), pair.b().col()).setInitialTerrain(Terrain.NORMAL);
                }
            }

            int targetGoldPairs = Math.max(1, (int) Math.round((rows * cols * 0.05) / 2.0));
            double centerR = (rows - 1) / 2.0;
            double centerC = (cols - 1) / 2.0;
            List<CoordPair> goldCandidates = new ArrayList<>();
            for (CoordPair pair : pairs) {
                if (regionAt(pair.a().row(), pair.a().col()).terrain() == Terrain.NORMAL
                        && regionAt(pair.b().row(), pair.b().col()).terrain() == Terrain.NORMAL) {
                    goldCandidates.add(pair);
                }
            }
            goldCandidates.sort(Comparator.comparingDouble(pair -> {
                double dr = pair.a().row() - centerR;
                double dc = pair.a().col() - centerC;
                boolean central = (Math.abs(dr) <= rows / 4.0) && (Math.abs(dc) <= cols / 4.0);
                return central ? 0.0 : 1.0;
            }));
            int placedGold = Math.min(targetGoldPairs, goldCandidates.size());
            for (int i = 0; i < placedGold; i++) {
                CoordPair pair = goldCandidates.get(i);
                regionAt(pair.a().row(), pair.a().col()).setInitialTerrain(Terrain.GOLD_VEIN);
                regionAt(pair.b().row(), pair.b().col()).setInitialTerrain(Terrain.GOLD_VEIN);
            }
            int idx = placedGold;
            int targetFortressPairs = Math.max(1, (int) Math.round((rows * cols * 0.04) / 2.0));
            for (int i = 0; i < targetFortressPairs && idx < goldCandidates.size(); i++, idx++) {
                CoordPair pair = goldCandidates.get(idx);
                regionAt(pair.a().row(), pair.a().col()).setInitialTerrain(Terrain.FORTRESS);
                regionAt(pair.b().row(), pair.b().col()).setInitialTerrain(Terrain.FORTRESS);
            }
            int targetWatchtowerPairs = Math.max(1, (int) Math.round((rows * cols * 0.03) / 2.0));
            for (int i = 0; i < targetWatchtowerPairs && idx < goldCandidates.size(); i++, idx++) {
                CoordPair pair = goldCandidates.get(idx);
                regionAt(pair.a().row(), pair.a().col()).setInitialTerrain(Terrain.WATCHTOWER);
                regionAt(pair.b().row(), pair.b().col()).setInitialTerrain(Terrain.WATCHTOWER);
            }
            int targetRuinPairs = Math.max(1, (int) Math.round((rows * cols * 0.03) / 2.0));
            for (int i = 0; i < targetRuinPairs && idx < goldCandidates.size(); i++, idx++) {
                CoordPair pair = goldCandidates.get(idx);
                regionAt(pair.a().row(), pair.a().col()).setInitialTerrain(Terrain.RUIN);
                regionAt(pair.b().row(), pair.b().col()).setInitialTerrain(Terrain.RUIN);
            }
        } else if (!pairs.isEmpty()) {
            CoordPair pair = pairs.get(0);
            regionAt(pair.a().row(), pair.a().col()).setInitialTerrain(Terrain.GOLD_VEIN);
            regionAt(pair.b().row(), pair.b().col()).setInitialTerrain(Terrain.GOLD_VEIN);
        }
    }

    private boolean isAdjacentOrEqualToAny(HexGrid.Coord coord, List<HexGrid.Coord> spawns) {
        for (HexGrid.Coord spawn : spawns) {
            if (coord.equals(spawn) || HexGrid.neighbors(rows, cols, spawn.row(), spawn.col()).contains(coord)) {
                return true;
            }
        }
        return false;
    }

    private int countReachableNonObstacles(HexGrid.Coord start) {
        if (regionAt(start.row(), start.col()).terrain() == Terrain.OBSTACLE) {
            return 0;
        }
        boolean[][] visited = new boolean[rows][cols];
        Deque<HexGrid.Coord> queue = new ArrayDeque<>();
        visited[start.row()][start.col()] = true;
        queue.addLast(start);
        int count = 0;
        while (!queue.isEmpty()) {
            HexGrid.Coord cur = queue.removeFirst();
            count++;
            for (HexGrid.Coord next : HexGrid.neighbors(rows, cols, cur.row(), cur.col())) {
                if (!visited[next.row()][next.col()]
                        && grid[next.row()][next.col()].terrain() != Terrain.OBSTACLE) {
                    visited[next.row()][next.col()] = true;
                    queue.addLast(next);
                }
            }
        }
        return count;
    }
}
