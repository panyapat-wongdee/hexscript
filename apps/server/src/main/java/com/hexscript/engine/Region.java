package com.hexscript.engine;

import java.util.Objects;

/**
 * Mutable per-match state of a single hexagonal tile on the territory grid.
 */
public final class Region {

    public static final int UNOWNED = -1;

    private final int row;
    private final int col;
    private final double maxDeposit;
    private final double interestPct;

    private Terrain terrain = Terrain.NORMAL;
    private Terrain initialTerrain = Terrain.NORMAL;
    private int ownerSeat = UNOWNED;
    private double deposit = 0.0;
    private boolean cityCenter = false;
    private OwnerChangeListener ownerChangeListener;

    @FunctionalInterface
    public interface OwnerChangeListener {
        void onOwnerChanged(int previousSeat, int newSeat);
    }

    public Region(int row, int col, int maxDeposit, int interestPct) {
        this.row = row;
        this.col = col;
        this.maxDeposit = maxDeposit;
        this.interestPct = interestPct;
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

    public int ownerSeat() {
        return ownerSeat;
    }

    public double deposit() {
        return deposit;
    }

    public int depositInt() {
        return (int) deposit;
    }

    public void setOwnerChangeListener(OwnerChangeListener listener) {
        this.ownerChangeListener = listener;
    }

    public Terrain terrain() {
        return terrain;
    }

    public Terrain initialTerrain() {
        return initialTerrain;
    }

    public void setInitialTerrain(Terrain terrain) {
        setTerrain(terrain);
    }

    public void setTerrain(Terrain terrain) {
        Terrain resolved = Objects.requireNonNull(terrain, "terrain must not be null");
        if (resolved == Terrain.OBSTACLE && isOwned()) {
            throw new IllegalStateException("Cannot convert owned region (" + row + ", " + col + ") to obstacle");
        }
        this.terrain = resolved;
        this.initialTerrain = resolved;
    }

    public void consumeRuin() {
        this.terrain = Terrain.NORMAL;
    }

    public boolean isCityCenter() {
        return cityCenter;
    }

    public boolean isOwned() {
        return ownerSeat != UNOWNED;
    }

    public boolean isOwnedBy(int seatIndex) {
        return ownerSeat == seatIndex;
    }

    public boolean isOwnedByOpponent(int seatIndex) {
        return ownerSeat != UNOWNED && ownerSeat != seatIndex;
    }

    public void initCityCenter(int seatIndex, double initDeposit) {
        if (terrain == Terrain.OBSTACLE) {
            throw new IllegalStateException("Cannot initialize city center on obstacle (" + row + ", " + col + ")");
        }
        int prev = this.ownerSeat;
        this.ownerSeat = seatIndex;
        this.cityCenter = true;
        this.deposit = Math.min(maxDeposit, Math.max(0.0, initDeposit));
        notifyOwnerChanged(prev, this.ownerSeat);
    }

    public void setCityCenter(boolean cityCenter) {
        this.cityCenter = cityCenter;
    }

    public void claimOrAddDeposit(int seatIndex, double amount) {
        if (terrain == Terrain.OBSTACLE) {
            throw new IllegalStateException("Cannot claim obstacle region (" + row + ", " + col + ")");
        }
        if (amount <= 0.0) {
            return;
        }
        if (this.ownerSeat == UNOWNED) {
            int prev = this.ownerSeat;
            this.ownerSeat = seatIndex;
            this.cityCenter = false;
            notifyOwnerChanged(prev, this.ownerSeat);
        }
        this.deposit = Math.min(maxDeposit, this.deposit + amount);
    }

    /**
     * Withdraws {@code amount} from deposit; clears ownership if remaining deposit drops below 1.
     *
     * @return {@code true} if the region lost its owner
     */
    public boolean withdraw(double amount) {
        return reduceDeposit(amount);
    }

    /**
     * Applies attack damage {@code amount}; clears ownership if remaining deposit drops below 1.
     *
     * @return {@code true} if the region lost its owner
     */
    public boolean applyAttack(double amount) {
        return reduceDeposit(amount);
    }

    private boolean reduceDeposit(double amount) {
        this.deposit = Math.max(0.0, this.deposit - amount);
        if (this.deposit < 1.0) {
            clearOwner();
            return true;
        }
        return false;
    }

    public void clearOwner() {
        int prev = this.ownerSeat;
        this.ownerSeat = UNOWNED;
        this.deposit = 0.0;
        this.cityCenter = false;
        notifyOwnerChanged(prev, this.ownerSeat);
    }

    private void notifyOwnerChanged(int prev, int next) {
        if (prev != next && ownerChangeListener != null) {
            ownerChangeListener.onOwnerChanged(prev, next);
        }
    }

    /**
     * Computes percentage interest rate {@code interestPct * log10(deposit) * ln(turn)} guarded against
     * {@code deposit < 1} or {@code turn < 1}.
     */
    public double interestRate(int turn) {
        if (deposit < 1.0 || turn < 1) {
            return 0.0;
        }
        double rate = interestPct * Math.log10(deposit) * Math.log(turn);
        if (!Double.isFinite(rate) || rate <= 0.0) {
            return 0.0;
        }
        return terrain == Terrain.GOLD_VEIN ? rate * 2.0 : rate;
    }

    /**
     * Applies turn-start compound interest to an owned region, capped at {@code maxDeposit}.
     *
     * @return actual deposit added
     */
    public double applyInterest(int turn) {
        if (ownerSeat == UNOWNED || deposit < 1.0 || turn < 1 || deposit >= maxDeposit) {
            return 0.0;
        }
        double rate = interestRate(turn);
        double profit = deposit * rate / 100.0;
        if (!Double.isFinite(profit) || profit <= 0.0) {
            return 0.0;
        }
        double before = deposit;
        deposit = Math.min(maxDeposit, deposit + profit);
        return deposit - before;
    }
}
