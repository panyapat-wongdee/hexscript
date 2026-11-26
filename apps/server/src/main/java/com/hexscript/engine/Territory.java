package com.hexscript.engine;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/**
 * Instance-scoped 2D grid of {@link Region} tiles for a single match.
 */
public final class Territory {

    private final int rows;
    private final int cols;
    private final Region[][] grid;

    public Territory(GameConfig config) {
        Objects.requireNonNull(config, "config must not be null");
        this.rows = config.rows();
        this.cols = config.cols();
        this.grid = new Region[rows][cols];
        for (int r = 0; r < rows; r++) {
            for (int c = 0; c < cols; c++) {
                this.grid[r][c] = new Region(r, c, config.maxDeposit(), config.interestPct());
            }
        }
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
}
