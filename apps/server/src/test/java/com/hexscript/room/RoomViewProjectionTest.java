package com.hexscript.room;

import com.hexscript.api.dto.RoomViewResponse;
import com.hexscript.bot.BotDifficulty;
import com.hexscript.engine.GameConfig;
import com.hexscript.engine.HexGrid;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RoomViewProjectionTest {

    @Test
    void spectatorProjectionShowsOpenObserverBoardWhileHidingPlansAndExecutingLineUntilGameOver() {
        GameConfig config = new GameConfig(6, 6, 30, 60, 10_000, 100, 100, 1_000_000, 5, true, 10_000);
        GameSession session = GameSession.withSpawns(
                "SPC101",
                GameMode.TWO_PLAYER_ONLINE,
                config,
                null,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(1, 2)),
                true
        );
        session.joinSecondPlayer("Bob", "tok-1", 1_100L);
        session.submitPlan(0, "secret = 42\nshoot up 100\ndone", 1_200L);
        session.submitPlan(1, "guard = 7\ndone", 1_300L);
        session.executeTurn(0, 1_400L);

        RoomViewResponse liveSpectatorView = session.viewForSeat(SeatPrincipal.SPECTATOR_SEAT);
        assertEquals(SeatPrincipal.SPECTATOR_SEAT, liveSpectatorView.viewerSeat());
        assertTrue(liveSpectatorView.allowSpectators());
        assertEquals("", liveSpectatorView.myPlan());
        assertEquals(Map.of(), liveSpectatorView.myVariables());
        assertNull(liveSpectatorView.currentExecutingLine());
        assertNull(liveSpectatorView.revealedPlans());
        assertNull(liveSpectatorView.postMatchStats());
        assertTrue(liveSpectatorView.tiles().stream().noneMatch(t -> "FOG".equals(t.visibility())));
        assertNotNull(liveSpectatorView.players().get(0).budget());
        assertNotNull(liveSpectatorView.players().get(1).budget());

        assertTrue(session.stepExecution(2_000L)); // shoot up 100 destroys Seat 1 City Center -> GAME_OVER
        assertEquals(TurnPhase.GAME_OVER, session.phase());

        RoomViewResponse finalSpectatorView = session.viewForSeat(SeatPrincipal.SPECTATOR_SEAT);
        assertNotNull(finalSpectatorView.postMatchStats());
        assertNotNull(finalSpectatorView.revealedPlans());
        assertEquals("secret = 42\nshoot up 100\ndone", finalSpectatorView.revealedPlans().get(0));
        assertEquals("guard = 7\ndone", finalSpectatorView.revealedPlans().get(1));
    }

    @Test
    void botMatchDefaultsToAllowSpectatorsOpen() {
        GameSession session = GameSession.withSpawns(
                "BOT202",
                GameMode.ONE_PLAYER_BOT,
                GameConfig.defaults(true),
                BotDifficulty.NORMAL,
                "Alice",
                "tok-0",
                1_000L,
                List.of(new HexGrid.Coord(2, 2), new HexGrid.Coord(10, 10))
        );
        assertTrue(session.viewForSeat(0).allowSpectators());
    }
}
