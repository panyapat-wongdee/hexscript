package com.hexscript.room;

/**
 * Cross-package test utility for registering pre-constructed sessions into RoomManager.
 */
public final class RoomTestFixtures {

    private RoomTestFixtures() {
    }

    public static void registerSession(RoomManager roomManager, GameSession session) {
        roomManager.registerSessionForTest(session);
    }
}
