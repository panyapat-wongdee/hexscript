package com.hexscript.room;

/**
 * Server-driven match lifecycle phases.
 */
public enum TurnPhase {
    LOBBY,
    INIT_PLANNING,
    REVISION,
    EXECUTING,
    GAME_OVER
}
