package com.hexscript.engine;

/**
 * Mutable position of a player's City Crew on the territory grid.
 */
public final class CityCrew {

    private int row;
    private int col;

    public CityCrew(int row, int col) {
        this.row = row;
        this.col = col;
    }

    public int row() {
        return row;
    }

    public int col() {
        return col;
    }

    public HexGrid.Coord coord() {
        return new HexGrid.Coord(row, col);
    }

    public void moveTo(int row, int col) {
        this.row = row;
        this.col = col;
    }
}
