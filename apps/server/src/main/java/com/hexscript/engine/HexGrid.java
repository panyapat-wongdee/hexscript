package com.hexscript.engine;

import com.hexscript.lang.Direction;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Objects;
import java.util.Optional;

/**
 * Stateless hexagonal grid geometry helper using even-column downward offset parity ({@code col % 2 == 0}).
 */
public final class HexGrid {

    public record Coord(int row, int col) {
    }

    private HexGrid() {
    }

    public static boolean isInBounds(int rows, int cols, int row, int col) {
        return rows > 0 && cols > 0 && row >= 0 && row < rows && col >= 0 && col < cols;
    }

    public static Optional<Coord> step(int rows, int cols, int row, int col, Direction dir) {
        Objects.requireNonNull(dir, "dir must not be null");
        if (!isInBounds(rows, cols, row, col)) {
            return Optional.empty();
        }
        boolean evenCol = (col % 2 == 0);
        int nextRow;
        int nextCol;
        switch (dir) {
            case UP -> {
                nextRow = row - 1;
                nextCol = col;
            }
            case DOWN -> {
                nextRow = row + 1;
                nextCol = col;
            }
            case UP_RIGHT -> {
                nextRow = evenCol ? row : row - 1;
                nextCol = col + 1;
            }
            case DOWN_RIGHT -> {
                nextRow = evenCol ? row + 1 : row;
                nextCol = col + 1;
            }
            case DOWN_LEFT -> {
                nextRow = evenCol ? row + 1 : row;
                nextCol = col - 1;
            }
            case UP_LEFT -> {
                nextRow = evenCol ? row : row - 1;
                nextCol = col - 1;
            }
            default -> throw new IllegalStateException("Unexpected direction: " + dir);
        }
        if (!isInBounds(rows, cols, nextRow, nextCol)) {
            return Optional.empty();
        }
        return Optional.of(new Coord(nextRow, nextCol));
    }

    public static List<Coord> neighbors(int rows, int cols, int row, int col) {
        if (!isInBounds(rows, cols, row, col)) {
            return List.of();
        }
        List<Coord> result = new ArrayList<>(6);
        for (Direction dir : Direction.values()) {
            step(rows, cols, row, col, dir).ifPresent(result::add);
        }
        return List.copyOf(result);
    }

    public static int shortestDistance(int rows, int cols, int sRow, int sCol, int eRow, int eCol) {
        if (!isInBounds(rows, cols, sRow, sCol) || !isInBounds(rows, cols, eRow, eCol)) {
            throw new IllegalArgumentException("Coordinates must be within grid bounds");
        }
        int q1 = sCol;
        int r1 = sRow - (sCol + (sCol & 1)) / 2;
        int q2 = eCol;
        int r2 = eRow - (eCol + (eCol & 1)) / 2;
        int dq = q1 - q2;
        int dr = r1 - r2;
        return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
    }
}
