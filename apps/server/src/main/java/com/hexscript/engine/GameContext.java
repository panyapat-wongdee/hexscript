package com.hexscript.engine;

import com.hexscript.lang.Direction;

/**
 * Read-only runtime view of the game board and current seat exposed to a construction plan.
 */
public interface GameContext {
    int rows();

    int cols();

    int curRow();

    int curCol();

    int budget();

    int deposit();

    int interest();

    int maxDeposit();

    int random();

    int opponent();

    int nearby(Direction direction);

    int turn();

    int centerRow();

    int centerCol();

    int canMove(Direction direction);

    default int terrainCode() {
        return 0;
    }

    default int ownerCode() {
        return 0;
    }

    default int centerDeposit() {
        return 0;
    }

    default int ownedCount() {
        return 0;
    }

    default void log(int value, int line) {
    }

    default void recordExprEval() {
    }
}
