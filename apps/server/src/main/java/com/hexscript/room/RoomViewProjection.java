package com.hexscript.room;

import com.hexscript.api.dto.MatchStatsSummary;
import com.hexscript.api.dto.PlayerMatchStatsView;
import com.hexscript.api.dto.PlayerSummaryView;
import com.hexscript.api.dto.RoomViewResponse;
import com.hexscript.api.dto.TileView;
import com.hexscript.api.dto.TurnEventView;
import com.hexscript.engine.GameConfig;
import com.hexscript.engine.GameEngine;
import com.hexscript.engine.HexGrid;
import com.hexscript.engine.PlayerState;
import com.hexscript.engine.Region;
import com.hexscript.engine.Territory;
import com.hexscript.engine.TurnEvent;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;

/**
 * Leak-proof, per-viewer projection builder enforcing plan privacy and Fog-of-War rules.
 */
public final class RoomViewProjection {

    private static final int MAX_RECENT_EVENTS = 100;
    private static final String REDACTED_EVENT_MESSAGE = "Opponent performed an action in fog of war";

    private RoomViewProjection() {
    }

    public static RoomViewResponse project(GameSession session, int viewerSeat) {
        Objects.requireNonNull(session, "session must not be null");
        return session.viewForSeat(viewerSeat);
    }

    static RoomViewResponse projectLocked(
            String roomId,
            GameMode mode,
            TurnPhase phase,
            boolean paused,
            PlaybackSpeed speed,
            Long phaseDeadlineEpochMs,
            GameEngine engine,
            PlayerSeat[] seats,
            List<GameSession.SequencedEvent> events,
            long stateSeq,
            MatchStatsSummary postMatchStats,
            boolean allowSpectators,
            int spectatorCount,
            int viewerSeat,
            Integer forfeitWinnerSeat,
            boolean forfeitedByDisconnect,
            boolean canContinueVsBot,
            Long evictionDeadlineEpochMs,
            String evictionReason,
            long serverNowEpochMs,
            List<Boolean> rematchReady
    ) {
        boolean spectator = (viewerSeat == SeatPrincipal.SPECTATOR_SEAT);
        if (!spectator && (viewerSeat < 0 || viewerSeat >= seats.length)) {
            throw new IllegalArgumentException("Invalid viewerSeat: " + viewerSeat);
        }
        if (!spectator && !seats[viewerSeat].isJoined()) {
            throw new RoomAccessDeniedException("Viewer seat has not joined room " + roomId);
        }

        GameConfig config = engine.config();
        Territory territory = engine.territory();
        boolean revealEndgame = phase == TurnPhase.GAME_OVER
                && !(forfeitedByDisconnect && Boolean.TRUE.equals(config.fogOfWar()));
        boolean openObserver = revealEndgame
                || (spectator
                        ? allowSpectators
                        : (mode == GameMode.ONE_PLAYER_BOT && !Boolean.TRUE.equals(config.fogOfWar())));
        Set<HexGrid.Coord> vision = (openObserver || spectator)
                ? Set.of()
                : computeVisionSet(engine, viewerSeat);

        List<TileView> tiles = projectTiles(territory, openObserver, viewerSeat, vision);
        List<PlayerSummaryView> players = projectPlayers(engine, seats, openObserver, viewerSeat, vision);
        List<TurnEventView> recentEvents = projectEvents(events, openObserver, viewerSeat, vision);
        Map<String, Integer> myVariables = spectator
                ? Map.of()
                : new TreeMap<>(seats[viewerSeat].mutableVariables());
        Integer lastLine = spectator ? null : seats[viewerSeat].lastExecutedLine();
        Integer currentExecutingLine = (!spectator
                && phase == TurnPhase.EXECUTING
                && engine.activeSeatIndex() == viewerSeat
                && lastLine != null
                && lastLine > 0)
                ? lastLine
                : null;

        MatchStatsSummary finalStats = (phase == TurnPhase.GAME_OVER) ? postMatchStats : null;
        Map<Integer, String> revealedPlans = null;
        if (revealEndgame) {
            Map<Integer, String> plans = new TreeMap<>();
            for (PlayerSeat seat : seats) {
                plans.put(seat.seatIndex(), seat.planSource());
            }
            revealedPlans = plans;
        }

        String winReason = forfeitWinnerSeat != null
                ? (forfeitedByDisconnect ? "DISCONNECT_FORFEIT" : "SURRENDER")
                : engine.winReason();
        List<Integer> territoryControlStreak = (!openObserver && spectator)
                ? List.of(0, 0)
                : List.of(engine.territoryControlStreak(0), engine.territoryControlStreak(1));
        return new RoomViewResponse(
                roomId,
                mode,
                phase,
                viewerSeat,
                engine.realTurn(),
                engine.totalTurn(),
                engine.activeSeatIndex(),
                forfeitWinnerSeat != null ? forfeitWinnerSeat : engine.winnerSeat().orElse(null),
                paused,
                speed,
                config.unlimitedTimers(),
                phaseDeadlineEpochMs,
                config.rows(),
                config.cols(),
                config,
                spectator ? "" : seats[viewerSeat].planSource(),
                players,
                tiles,
                recentEvents,
                myVariables,
                currentExecutingLine,
                "SNAPSHOT",
                stateSeq,
                finalStats,
                revealedPlans,
                allowSpectators,
                spectatorCount,
                forfeitedByDisconnect,
                canContinueVsBot,
                evictionDeadlineEpochMs,
                evictionReason,
                serverNowEpochMs,
                rematchReady,
                winReason,
                territoryControlStreak
        );
    }

    private static Set<HexGrid.Coord> computeVisionSet(GameEngine engine, int viewerSeat) {
        return engine.computeVisionSet(viewerSeat);
    }

    private static List<TileView> projectTiles(
            Territory territory,
            boolean openObserver,
            int viewerSeat,
            Set<HexGrid.Coord> vision
    ) {
        int rows = territory.rows();
        int cols = territory.cols();
        List<TileView> tiles = new ArrayList<>(rows * cols);
        for (int r = 0; r < rows; r++) {
            for (int c = 0; c < cols; c++) {
                tiles.add(projectTile(territory.regionAt(r, c), openObserver, viewerSeat, vision));
            }
        }
        return List.copyOf(tiles);
    }

    private static TileView projectTile(
            Region region,
            boolean openObserver,
            int viewerSeat,
            Set<HexGrid.Coord> vision
    ) {
        if (viewerSeat == SeatPrincipal.SPECTATOR_SEAT) {
            if (!openObserver) {
                return new TileView(region.row(), region.col(), "FOG", null, "HIDDEN", null, region.initialTerrain().name());
            }
            String visibility = region.isOwnedBy(0)
                    ? "OWNED"
                    : (region.isOwned() ? "ENEMY" : "NEUTRAL");
            return visibleTile(region, visibility);
        }
        if (openObserver) {
            String visibility = region.isOwnedBy(viewerSeat)
                    ? "OWNED"
                    : (region.isOwnedByOpponent(viewerSeat) ? "ENEMY" : "NEUTRAL");
            return visibleTile(region, visibility);
        }

        if (region.isOwnedBy(viewerSeat)) {
            return visibleTile(region, "OWNED");
        }
        if (vision.contains(region.coord())) {
            return visibleTile(region, "SCOUTED");
        }
        return new TileView(region.row(), region.col(), "FOG", null, "HIDDEN", null, region.initialTerrain().name());
    }

    private static TileView visibleTile(Region region, String visibility) {
        Integer ownerSeat = region.isOwned() ? region.ownerSeat() : null;
        String type = region.isCityCenter()
                ? "CITY_CENTER"
                : (region.isOwned() ? "TERRITORY" : "NEUTRAL");
        return new TileView(
                region.row(),
                region.col(),
                visibility,
                ownerSeat,
                type,
                region.depositInt(),
                region.terrain().name()
        );
    }

    private static List<PlayerSummaryView> projectPlayers(
            GameEngine engine,
            PlayerSeat[] seats,
            boolean openObserver,
            int viewerSeat,
            Set<HexGrid.Coord> vision
    ) {
        Territory territory = engine.territory();
        List<PlayerSummaryView> summaries = new ArrayList<>(seats.length);
        for (PlayerSeat seat : seats) {
            int seatIdx = seat.seatIndex();
            if (!seat.isJoined()) {
                summaries.add(new PlayerSummaryView(
                        seatIdx,
                        null,
                        seat.isBot(),
                        seat.botDifficulty(),
                        false,
                        false,
                        false,
                        false,
                        null,
                        0,
                        null,
                        null,
                        null,
                        null,
                        false,
                        null
                ));
                continue;
            }

            PlayerState ps = engine.player(seatIdx);
            int ownedCount = territory.countOwned(seatIdx);
            boolean unrestricted = openObserver || (seatIdx == viewerSeat);
            boolean showCenter = unrestricted || vision.contains(ps.centerCoord());
            boolean showCrew = unrestricted || vision.contains(ps.crew().coord());

            summaries.add(new PlayerSummaryView(
                    seatIdx,
                    seat.displayName(),
                    seat.isBot(),
                    seat.botDifficulty(),
                    true,
                    seat.hasSubmittedInitialPlan(),
                    seat.isAutoPlay(),
                    ps.isDefeated(),
                    unrestricted ? ps.budget() : null,
                    unrestricted ? ownedCount : null,
                    showCenter ? ps.centerRow() : null,
                    showCenter ? ps.centerCol() : null,
                    showCrew ? ps.crew().row() : null,
                    showCrew ? ps.crew().col() : null,
                    seat.isConnected(),
                    seat.disconnectDeadlineEpochMs()
            ));
        }
        return List.copyOf(summaries);
    }

    private static List<TurnEventView> projectEvents(
            List<GameSession.SequencedEvent> events,
            boolean openObserver,
            int viewerSeat,
            Set<HexGrid.Coord> vision
    ) {
        int start = Math.max(0, events.size() - MAX_RECENT_EVENTS);
        List<TurnEventView> projected = new ArrayList<>(events.size() - start);
        for (int i = start; i < events.size(); i++) {
            GameSession.SequencedEvent sequencedEvent = events.get(i);
            TurnEvent event = sequencedEvent.event();
            if ((event.ownerOnly() || event.type() == TurnEvent.EventType.LOG)
                    && !openObserver
                    && event.seatIndex() != viewerSeat) {
                continue;
            }
            projected.add(projectEvent(sequencedEvent, openObserver, viewerSeat, vision));
        }
        return List.copyOf(projected);
    }

    private static TurnEventView projectEvent(
            GameSession.SequencedEvent sequencedEvent,
            boolean openObserver,
            int viewerSeat,
            Set<HexGrid.Coord> vision
    ) {
        TurnEvent event = sequencedEvent.event();
        Boolean recordedVisible = sequencedEvent.wasVisibleAtRecord(viewerSeat);
        boolean isHiddenByVision = recordedVisible != null
                ? !recordedVisible
                : (event.row() == null || event.col() == null
                        || !vision.contains(new HexGrid.Coord(event.row(), event.col())));
        boolean shouldRedact = !openObserver
                && (event.seatIndex() != viewerSeat)
                && event.positionSensitive()
                && isHiddenByVision;

        if (shouldRedact) {
            return new TurnEventView(
                    event.turn(),
                    event.seatIndex(),
                    "HIDDEN",
                    REDACTED_EVENT_MESSAGE,
                    null,
                    null,
                    true,
                    sequencedEvent.seq()
            );
        }
        return new TurnEventView(
                event.turn(),
                event.seatIndex(),
                event.type().name(),
                event.message(),
                event.row(),
                event.col(),
                false,
                sequencedEvent.seq()
        );
    }
}
