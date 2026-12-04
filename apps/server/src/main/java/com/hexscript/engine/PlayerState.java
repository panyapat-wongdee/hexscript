package com.hexscript.engine;

/**
 * Per-seat mutable simulation state (City Center coordinates, budget, City Crew, defeat flag).
 */
public final class PlayerState {

    private final int seatIndex;
    private final CityCrew crew;
    private int centerRow;
    private int centerCol;
    private double budget;
    private boolean defeated;

    public PlayerState(int seatIndex, int centerRow, int centerCol, double initBudget) {
        this.seatIndex = seatIndex;
        this.centerRow = centerRow;
        this.centerCol = centerCol;
        this.budget = initBudget;
        this.crew = new CityCrew(centerRow, centerCol);
    }

    public int seatIndex() {
        return seatIndex;
    }

    public int centerRow() {
        return centerRow;
    }

    public int centerCol() {
        return centerCol;
    }

    public HexGrid.Coord centerCoord() {
        return new HexGrid.Coord(centerRow, centerCol);
    }

    public CityCrew crew() {
        return crew;
    }

    public int budget() {
        return (int) Math.min(Integer.MAX_VALUE, Math.max(0L, (long) Math.floor(budget)));
    }

    public double exactBudget() {
        return budget;
    }

    public boolean isDefeated() {
        return defeated;
    }

    public void resetCrewToCenter() {
        crew.moveTo(centerRow, centerCol);
    }

    public void spend(double amount) {
        this.budget = Math.max(0.0, this.budget - amount);
    }

    public void receive(double amount) {
        this.budget += amount;
    }

    public void relocateCenter(int newRow, int newCol) {
        this.centerRow = newRow;
        this.centerCol = newCol;
    }

    public void markDefeated() {
        this.defeated = true;
    }
}
