package com.hexscript.engine;

import com.hexscript.lang.Direction;
import com.hexscript.lang.PlanAction;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Random;
import java.util.Set;

/**
 * Instance-scoped, deterministic HexScript simulation engine with zero static mutable state.
 */
public final class GameEngine {

    private static final int RANDOM_BOUND = 999;

    public record ActionMetrics(int shotsFiredDelta, long damageDealtDelta, long investedDelta, long collectedDelta) {
        public static final ActionMetrics ZERO = new ActionMetrics(0, 0L, 0L, 0L);
    }

    public record ActionOutcome(boolean turnEnded, Optional<Integer> winnerSeat, TurnEvent event, ActionMetrics metrics) {
        public ActionOutcome(boolean turnEnded, Optional<Integer> winnerSeat, TurnEvent event) {
            this(turnEnded, winnerSeat, event, ActionMetrics.ZERO);
        }

        public ActionOutcome {
            Objects.requireNonNull(winnerSeat, "winnerSeat must not be null");
            Objects.requireNonNull(event, "event must not be null");
            metrics = metrics == null ? ActionMetrics.ZERO : metrics;
        }

        public ActionOutcome withMetrics(ActionMetrics metrics) {
            return new ActionOutcome(turnEnded, winnerSeat, event, metrics);
        }
    }

    private static final int MAX_LOG_EVENTS_PER_TURN = 10;

    private final GameConfig config;
    private final Territory territory;
    private final List<PlayerState> players;
    private final Random random;

    private int totalTurn = 0;
    private int realTurn = 0;
    private int activeSeatIndex = 0;
    private boolean endedByTurnLimit = false;
    private Optional<Integer> resolvedWinnerSeat = Optional.empty();
    private String winReason = null;
    private final int[] territoryControlStreak;
    private final Set<HexGrid.Coord>[] cachedVision;
    private final List<TurnEvent> pendingLogEvents = new ArrayList<>();
    private int logsThisTurn = 0;
    private int actionsThisTurn = 0;

    public GameEngine(GameConfig config, int playerCount) {
        this(config, playerCount, new Random());
    }

    public GameEngine(GameConfig config, int playerCount, Random random) {
        this(config, generateSeparatedSpawns(
                Objects.requireNonNull(config, "config must not be null"),
                playerCount,
                Objects.requireNonNull(random, "random must not be null")), random);
    }

    public static GameEngine withSpawns(GameConfig config, List<HexGrid.Coord> spawns) {
        return withSpawns(config, spawns, new Random());
    }

    public static GameEngine withSpawns(GameConfig config, List<HexGrid.Coord> spawns, Random random) {
        return new GameEngine(config, spawns, random);
    }

    private GameEngine(GameConfig config, List<HexGrid.Coord> spawns, Random random) {
        this.config = Objects.requireNonNull(config, "config must not be null");
        this.random = Objects.requireNonNull(random, "random must not be null");
        Objects.requireNonNull(spawns, "spawns must not be null");
        if (spawns.size() < 2) {
            throw new IllegalArgumentException("At least 2 players are required");
        }
        this.territory = new Territory(config);

        Set<HexGrid.Coord> seen = new HashSet<>();
        for (HexGrid.Coord spawn : spawns) {
            Objects.requireNonNull(spawn, "spawn coordinate must not be null");
            if (!territory.isInBounds(spawn.row(), spawn.col())) {
                throw new IllegalArgumentException("Spawn coordinate out of bounds: " + spawn);
            }
            if (!seen.add(spawn)) {
                throw new IllegalArgumentException("Duplicate spawn coordinate: " + spawn);
            }
        }
        if (Boolean.TRUE.equals(config.enableTerrain())) {
            this.territory.generateSymmetricTerrain(spawns, this.random);
        }

        List<PlayerState> createdPlayers = new ArrayList<>(spawns.size());
        for (int seat = 0; seat < spawns.size(); seat++) {
            HexGrid.Coord spawn = spawns.get(seat);
            double startingBudget = config.initBudget();
            if (seat == 1 && spawns.size() == 2 && config.secondPlayerBudgetBonusPct() > 0) {
                startingBudget += Math.round(config.initBudget() * config.secondPlayerBudgetBonusPct() / 100.0);
            }
            PlayerState player = new PlayerState(seat, spawn.row(), spawn.col(), startingBudget);
            territory.regionAt(spawn.row(), spawn.col()).initCityCenter(seat, config.initCenterDeposit());
            createdPlayers.add(player);
        }
        this.players = List.copyOf(createdPlayers);
        this.territoryControlStreak = new int[spawns.size()];
        @SuppressWarnings("unchecked")
        Set<HexGrid.Coord>[] visionCache = new Set[spawns.size()];
        this.cachedVision = visionCache;
    }

    private static List<HexGrid.Coord> generateSeparatedSpawns(GameConfig config, int playerCount, Random random) {
        int rows = config.rows();
        int cols = config.cols();
        if (playerCount < 2 || playerCount > rows * cols) {
            throw new IllegalArgumentException("Invalid playerCount: " + playerCount);
        }
        int minPreferredDist = config.minSpawnDistance();
        if (playerCount == 2) {
            List<HexGrid.Coord> symmetricCandidates = new ArrayList<>();
            for (int r = 0; r < rows; r++) {
                int mr = rows - 1 - r;
                for (int c = 0; c < cols; c++) {
                    int mc = cols - 1 - c;
                    if (r == mr && c == mc) {
                        continue;
                    }
                    if (HexGrid.shortestDistance(rows, cols, r, c, mr, mc) >= minPreferredDist) {
                        symmetricCandidates.add(new HexGrid.Coord(r, c));
                    }
                }
            }
            if (!symmetricCandidates.isEmpty()) {
                HexGrid.Coord first = symmetricCandidates.get(random.nextInt(symmetricCandidates.size()));
                HexGrid.Coord second = new HexGrid.Coord(rows - 1 - first.row(), cols - 1 - first.col());
                return List.of(first, second);
            }
        }
        List<HexGrid.Coord> spawns = new ArrayList<>(playerCount);

        for (int seat = 0; seat < playerCount; seat++) {
            HexGrid.Coord chosen = pickSpawn(rows, cols, spawns, minPreferredDist, random);
            spawns.add(chosen);
        }
        return spawns;
    }

    private static HexGrid.Coord pickSpawn(
            int rows,
            int cols,
            List<HexGrid.Coord> existing,
            int minPreferredDist,
            Random random
    ) {
        if (existing.isEmpty()) {
            if (minPreferredDist <= 0) {
                return new HexGrid.Coord(random.nextInt(rows), random.nextInt(cols));
            }
            List<HexGrid.Coord> validFirst = new ArrayList<>();
            int maxR = rows - 1;
            int maxC = cols - 1;
            for (int r = 0; r < rows; r++) {
                for (int c = 0; c < cols; c++) {
                    int maxCornerDist = Math.max(
                            Math.max(
                                    HexGrid.shortestDistance(rows, cols, r, c, 0, 0),
                                    HexGrid.shortestDistance(rows, cols, r, c, 0, maxC)),
                            Math.max(
                                    HexGrid.shortestDistance(rows, cols, r, c, maxR, 0),
                                    HexGrid.shortestDistance(rows, cols, r, c, maxR, maxC)));
                    if (maxCornerDist >= minPreferredDist) {
                        validFirst.add(new HexGrid.Coord(r, c));
                    }
                }
            }
            if (!validFirst.isEmpty()) {
                return validFirst.get(random.nextInt(validFirst.size()));
            }
            return new HexGrid.Coord(random.nextInt(rows), random.nextInt(cols));
        }
        for (int attempt = 0; attempt < 64; attempt++) {
            HexGrid.Coord candidate = new HexGrid.Coord(random.nextInt(rows), random.nextInt(cols));
            if (isWellSeparated(rows, cols, candidate, existing, minPreferredDist)) {
                return candidate;
            }
        }
        List<HexGrid.Coord> preferred = new ArrayList<>();
        List<HexGrid.Coord> maxDistFallback = new ArrayList<>();
        int bestFallbackDist = -1;
        for (int r = 0; r < rows; r++) {
            for (int c = 0; c < cols; c++) {
                HexGrid.Coord coord = new HexGrid.Coord(r, c);
                if (existing.contains(coord)) {
                    continue;
                }
                int minDist = minDistanceToExisting(rows, cols, coord, existing);
                if (minDist >= minPreferredDist) {
                    preferred.add(coord);
                } else if (preferred.isEmpty()) {
                    if (minDist > bestFallbackDist) {
                        bestFallbackDist = minDist;
                        maxDistFallback.clear();
                        maxDistFallback.add(coord);
                    } else if (minDist == bestFallbackDist) {
                        maxDistFallback.add(coord);
                    }
                }
            }
        }
        List<HexGrid.Coord> pool = preferred.isEmpty() ? maxDistFallback : preferred;
        return pool.get(random.nextInt(pool.size()));
    }

    private static int minDistanceToExisting(
            int rows,
            int cols,
            HexGrid.Coord candidate,
            List<HexGrid.Coord> existing
    ) {
        int minDist = Integer.MAX_VALUE;
        for (HexGrid.Coord other : existing) {
            int d = HexGrid.shortestDistance(rows, cols, candidate.row(), candidate.col(), other.row(), other.col());
            if (d < minDist) {
                minDist = d;
            }
        }
        return minDist;
    }

    private static boolean isWellSeparated(
            int rows,
            int cols,
            HexGrid.Coord candidate,
            List<HexGrid.Coord> existing,
            int minDist
    ) {
        for (HexGrid.Coord other : existing) {
            if (HexGrid.shortestDistance(rows, cols, candidate.row(), candidate.col(), other.row(), other.col()) < minDist) {
                return false;
            }
        }
        return true;
    }

    public GameConfig config() {
        return config;
    }

    public Territory territory() {
        return territory;
    }

    public int playerCount() {
        return players.size();
    }

    public PlayerState player(int seatIndex) {
        if (seatIndex < 0 || seatIndex >= players.size()) {
            throw new IllegalArgumentException("Invalid seatIndex: " + seatIndex);
        }
        return players.get(seatIndex);
    }

    public List<PlayerState> players() {
        return players;
    }

    public int totalTurn() {
        return totalTurn;
    }

    public int realTurn() {
        return realTurn;
    }

    public int activeSeatIndex() {
        return activeSeatIndex;
    }

    public boolean isEndedByTurnLimit() {
        return endedByTurnLimit;
    }

    public Optional<Integer> winnerSeat() {
        if (endedByTurnLimit || resolvedWinnerSeat.isPresent()) {
            return resolvedWinnerSeat;
        }
        PlayerState survivor = null;
        int aliveCount = 0;
        for (PlayerState player : players) {
            if (!player.isDefeated()) {
                survivor = player;
                aliveCount++;
            }
        }
        return aliveCount == 1 && survivor != null ? Optional.of(survivor.seatIndex()) : Optional.empty();
    }

    public boolean isGameOver() {
        return endedByTurnLimit || winnerSeat().isPresent();
    }

    /**
     * Advances to the next active player's turn, applies region interest, and resets their City Crew.
     */
    public TurnEvent startTurn() {
        if (isGameOver()) {
            throw new IllegalStateException("Cannot start turn after game over");
        }
        invalidateVisionCache();
        pendingLogEvents.clear();
        logsThisTurn = 0;
        actionsThisTurn = 0;
        totalTurn++;
        if (totalTurn == 1) {
            realTurn = 1;
            activeSeatIndex = nextAliveSeatFrom(0);
        } else {
            int previousSeat = activeSeatIndex;
            int nextSeat = nextAliveSeatFrom((previousSeat + 1) % players.size());
            if (nextSeat <= previousSeat) {
                Optional<Integer> territoryWinner = evaluateTerritoryControlAtRoundEnd();
                if (territoryWinner.isPresent()) {
                    resolvedWinnerSeat = territoryWinner;
                    winReason = "TERRITORY_CONTROL";
                    int winner = territoryWinner.get();
                    return TurnEvent.publicEvent(
                            realTurn,
                            winner,
                            TurnEvent.EventType.VICTORY,
                            "Seat " + winner + " won by Territory Control (" + config.territoryWinPercent() + "%+ for 2 rounds)"
                    );
                }
                if (config.maxTurns() > 0 && realTurn >= config.maxTurns()) {
                    endedByTurnLimit = true;
                    resolvedWinnerSeat = resolveTurnLimitWinner();
                    if (resolvedWinnerSeat.isPresent()) {
                        winReason = "TURN_LIMIT";
                        int winner = resolvedWinnerSeat.get();
                        return TurnEvent.publicEvent(
                                realTurn,
                                winner,
                                TurnEvent.EventType.VICTORY,
                                "Turn limit (" + config.maxTurns() + ") reached — Seat " + winner + " won by tie-breaker"
                        );
                    }
                    winReason = "TURN_LIMIT";
                    return TurnEvent.publicEvent(
                            realTurn,
                            activeSeatIndex,
                            TurnEvent.EventType.DONE,
                            "Turn limit (" + config.maxTurns() + ") reached — match ended in a draw"
                    );
                }
                realTurn++;
            }
            activeSeatIndex = nextSeat;
        }

        PlayerState activePlayer = players.get(activeSeatIndex);
        territory.applyInterestForSeat(activeSeatIndex, realTurn);
        activePlayer.resetCrewToCenter();

        return TurnEvent.publicEvent(
                realTurn,
                activeSeatIndex,
                TurnEvent.EventType.TURN_START,
                "Turn " + realTurn + " started for Seat " + activeSeatIndex
        );
    }

    private Optional<Integer> resolveTurnLimitWinner() {
        record TieScore(int seatIndex, int regionCount, long totalAssets, int centerDeposit) {}
        List<TieScore> scores = new ArrayList<>();
        for (PlayerState player : players) {
            if (player.isDefeated()) {
                continue;
            }
            List<HexGrid.Coord> owned = territory.ownedCoords(player.seatIndex());
            long totalAssets = Math.max(0L, (long) Math.floor(player.exactBudget()));
            for (HexGrid.Coord coord : owned) {
                totalAssets += territory.regionAt(coord.row(), coord.col()).depositInt();
            }
            int centerDeposit = territory.regionAt(player.centerRow(), player.centerCol()).depositInt();
            scores.add(new TieScore(player.seatIndex(), owned.size(), totalAssets, centerDeposit));
        }
        if (scores.isEmpty()) {
            return Optional.empty();
        }
        scores.sort((a, b) -> {
            int cmp = Integer.compare(b.regionCount(), a.regionCount());
            if (cmp != 0) {
                return cmp;
            }
            cmp = Long.compare(b.totalAssets(), a.totalAssets());
            if (cmp != 0) {
                return cmp;
            }
            return Integer.compare(b.centerDeposit(), a.centerDeposit());
        });
        if (scores.size() == 1) {
            return Optional.of(scores.get(0).seatIndex());
        }
        TieScore first = scores.get(0);
        TieScore second = scores.get(1);
        if (first.regionCount() == second.regionCount()
                && first.totalAssets() == second.totalAssets()
                && first.centerDeposit() == second.centerDeposit()) {
            return Optional.empty();
        }
        return Optional.of(first.seatIndex());
    }

    private int nextAliveSeatFrom(int startSeat) {
        int count = players.size();
        for (int offset = 0; offset < count; offset++) {
            int candidate = (startSeat + offset) % count;
            if (!players.get(candidate).isDefeated()) {
                return candidate;
            }
        }
        throw new IllegalStateException("No alive players remain");
    }

    public boolean spendRevisionCost(int seatIndex) {
        PlayerState player = player(seatIndex);
        if (player.isDefeated() || player.budget() < config.revCost()) {
            return false;
        }
        player.spend(config.revCost());
        return true;
    }

    public GameContext contextForSeat(int seatIndex) {
        player(seatIndex);
        return new SeatContext(seatIndex);
    }

    public ActionOutcome executeAction(PlanAction action) {
        Objects.requireNonNull(action, "action must not be null");
        if (totalTurn == 0) {
            throw new IllegalStateException("Turn has not started; call startTurn() first");
        }
        if (isGameOver()) {
            throw new IllegalStateException("Cannot execute action after game over");
        }

        PlayerState active = players.get(activeSeatIndex);
        if (action.type() == PlanAction.Type.DONE) {
            return new ActionOutcome(true, winnerSeat(), TurnEvent.publicEvent(
                    realTurn, activeSeatIndex, TurnEvent.EventType.DONE, "Seat " + activeSeatIndex + " ended turn"));
        }
        int actionLimit = config.maxActionsPerTurn();
        if (actionLimit > 0 && actionsThisTurn >= actionLimit) {
            return new ActionOutcome(true, winnerSeat(), TurnEvent.privateEvent(
                    realTurn,
                    activeSeatIndex,
                    TurnEvent.EventType.DONE,
                    "Seat " + activeSeatIndex + " reached turn action limit (" + actionLimit + ")"));
        }
        actionsThisTurn++;
        return switch (action.type()) {
            case DONE -> throw new IllegalStateException("Unreachable DONE branch");
            case MOVE -> executeMove(active, action.direction());
            case INVEST -> executeInvest(active, action.value());
            case COLLECT -> executeCollect(active, action.value());
            case SHOOT -> executeShoot(active, action.direction(), action.value());
            case RELOCATE -> executeRelocate(active);
        };
    }

    private ActionOutcome executeMove(PlayerState active, Direction dir) {
        if (!chargeActionFee(active)) {
            return insufficientFeeOutcome("Seat " + active.seatIndex() + " ended turn (budget < 1 for move)");
        }
        CityCrew crew = active.crew();
        Optional<HexGrid.Coord> next = HexGrid.step(config.rows(), config.cols(), crew.row(), crew.col(), dir);
        if (next.isEmpty()) {
            return new ActionOutcome(false, Optional.empty(), TurnEvent.locatedEvent(
                    realTurn, active.seatIndex(), TurnEvent.EventType.MOVE,
                    "Move " + dir.keyword() + " blocked by grid boundary",
                    crew.row(), crew.col(), true));
        }
        HexGrid.Coord dest = next.get();
        Region destRegion = territory.regionAt(dest.row(), dest.col());
        if (destRegion.terrain() == Terrain.OBSTACLE) {
            return new ActionOutcome(false, Optional.empty(), TurnEvent.locatedEvent(
                    realTurn, active.seatIndex(), TurnEvent.EventType.MOVE,
                    "Move " + dir.keyword() + " blocked by obstacle at (" + dest.row() + ", " + dest.col() + ")",
                    crew.row(), crew.col(), true));
        }
        if (destRegion.isOwnedByOpponent(active.seatIndex())) {
            return new ActionOutcome(false, Optional.empty(), TurnEvent.locatedEvent(
                    realTurn, active.seatIndex(), TurnEvent.EventType.MOVE,
                    "Move " + dir.keyword() + " blocked by opponent region",
                    crew.row(), crew.col(), true));
        }
        crew.moveTo(dest.row(), dest.col());
        invalidateVisionCache();
        boolean claimedRuin = false;
        if (destRegion.terrain() == Terrain.RUIN) {
            destRegion.consumeRuin();
            active.receive(500);
            claimedRuin = true;
        }
        String moveMsg = claimedRuin
                ? "Moved " + dir.keyword() + " to (" + dest.row() + ", " + dest.col() + ") (+500 Ruin bounty)"
                : "Moved " + dir.keyword() + " to (" + dest.row() + ", " + dest.col() + ")";
        return new ActionOutcome(false, Optional.empty(), TurnEvent.locatedEvent(
                realTurn, active.seatIndex(), TurnEvent.EventType.MOVE,
                moveMsg,
                dest.row(), dest.col(), true));
    }

    private ActionOutcome executeInvest(PlayerState active, int amount) {
        if (!chargeActionFee(active)) {
            return insufficientFeeOutcome("Seat " + active.seatIndex() + " ended turn (budget < 1 for invest)");
        }
        CityCrew crew = active.crew();
        Region region = territory.regionAt(crew.row(), crew.col());
        if (amount <= 0) {
            return new ActionOutcome(false, Optional.empty(), TurnEvent.locatedPrivateEvent(
                    realTurn, active.seatIndex(), TurnEvent.EventType.INVEST,
                    "Invest " + amount + " skipped at (" + crew.row() + ", " + crew.col() + ") (amount <= 0)",
                    crew.row(), crew.col(), true));
        }
        if (region.isOwnedByOpponent(active.seatIndex())) {
            return new ActionOutcome(false, Optional.empty(), TurnEvent.locatedPrivateEvent(
                    realTurn, active.seatIndex(), TurnEvent.EventType.INVEST,
                    "Invest " + amount + " skipped at (" + crew.row() + ", " + crew.col() + ") (tile owned by opponent)",
                    crew.row(), crew.col(), true));
        }
        if (active.budget() < amount) {
            return new ActionOutcome(false, Optional.empty(), TurnEvent.locatedPrivateEvent(
                    realTurn, active.seatIndex(), TurnEvent.EventType.INVEST,
                    "Invest " + amount + " skipped at (" + crew.row() + ", " + crew.col()
                            + ") (insufficient budget: need " + amount + ", have " + active.budget() + ")",
                    crew.row(), crew.col(), true));
        }
        int gap = Math.max(0, (int) Math.floor(config.maxDeposit() - region.deposit()));
        int actual = Math.min(amount, gap);
        if (actual <= 0) {
            return new ActionOutcome(false, Optional.empty(), TurnEvent.locatedPrivateEvent(
                    realTurn, active.seatIndex(), TurnEvent.EventType.INVEST,
                    "Invest " + amount + " skipped at (" + crew.row() + ", " + crew.col()
                            + ") (tile already at maxDeposit " + config.maxDeposit() + ")",
                    crew.row(), crew.col(), true));
        }
        boolean wasUnowned = region.ownerSeat() == Region.UNOWNED;
        active.spend(actual);
        region.claimOrAddDeposit(active.seatIndex(), actual);
        if (wasUnowned) {
            invalidateVisionCache();
        }
        return new ActionOutcome(false, Optional.empty(), TurnEvent.locatedEvent(
                realTurn, active.seatIndex(), TurnEvent.EventType.INVEST,
                "Invested " + actual + " at (" + crew.row() + ", " + crew.col() + ")",
                crew.row(), crew.col(), true),
                new ActionMetrics(0, 0L, actual, 0L));
    }

    private ActionOutcome executeCollect(PlayerState active, int amount) {
        if (!chargeActionFee(active)) {
            return insufficientFeeOutcome("Seat " + active.seatIndex() + " ended turn (budget < 1 for collect)");
        }
        CityCrew crew = active.crew();
        Region region = territory.regionAt(crew.row(), crew.col());
        if (amount <= 0 || !region.isOwnedBy(active.seatIndex()) || region.deposit() < amount) {
            String reason = amount <= 0
                    ? "amount <= 0"
                    : !region.isOwnedBy(active.seatIndex())
                    ? "tile not owned"
                    : "deposit " + region.depositInt() + " < " + amount;
            return new ActionOutcome(false, Optional.empty(), TurnEvent.locatedPrivateEvent(
                    realTurn, active.seatIndex(), TurnEvent.EventType.COLLECT,
                    "Collect " + amount + " skipped at (" + crew.row() + ", " + crew.col() + ") (" + reason + ")",
                    crew.row(), crew.col(), true));
        }
        boolean wasCityCenter = region.isCityCenter();
        boolean lostRegion = region.withdraw(amount);
        active.receive(amount);

        ActionMetrics metrics = new ActionMetrics(0, 0L, 0L, amount);
        if (lostRegion && wasCityCenter) {
            return defeatSeat(active.seatIndex(), true,
                    "Seat " + active.seatIndex() + " withdrew its City Center at (" + crew.row() + ", " + crew.col() + ") and was defeated",
                    crew.row(), crew.col()).withMetrics(metrics);
        }
        if (lostRegion) {
            invalidateVisionCache();
        }
        return new ActionOutcome(false, Optional.empty(), TurnEvent.locatedEvent(
                realTurn, active.seatIndex(), TurnEvent.EventType.COLLECT,
                "Collected " + amount + " at (" + crew.row() + ", " + crew.col() + ")",
                crew.row(), crew.col(), true),
                metrics);
    }

    private ActionOutcome executeShoot(PlayerState active, Direction dir, int amount) {
        if (!chargeActionFee(active)) {
            return insufficientFeeOutcome("Seat " + active.seatIndex() + " ended turn (budget < 1 for shoot)");
        }
        CityCrew crew = active.crew();
        if (amount <= 0 || active.budget() < amount) {
            String reason = amount <= 0
                    ? "amount <= 0"
                    : "need " + amount + ", have " + active.budget();
            return new ActionOutcome(false, Optional.empty(), TurnEvent.locatedPrivateEvent(
                    realTurn, active.seatIndex(), TurnEvent.EventType.SHOOT,
                    "Shoot " + dir.keyword() + " " + amount + " skipped (" + reason + ")",
                    crew.row(), crew.col(), true));
        }
        active.spend(amount);
        Optional<HexGrid.Coord> maybeTarget = HexGrid.step(config.rows(), config.cols(), crew.row(), crew.col(), dir);
        if (maybeTarget.isEmpty()) {
            return new ActionOutcome(false, Optional.empty(), TurnEvent.locatedEvent(
                    realTurn, active.seatIndex(), TurnEvent.EventType.SHOOT,
                    "Shot " + dir.keyword() + " missed off-grid",
                    crew.row(), crew.col(), true),
                    new ActionMetrics(1, 0L, 0L, 0L));
        }
        HexGrid.Coord targetCoord = maybeTarget.get();
        Region target = territory.regionAt(targetCoord.row(), targetCoord.col());
        if (target.terrain() == Terrain.OBSTACLE) {
            return new ActionOutcome(false, Optional.empty(), TurnEvent.locatedEvent(
                    realTurn, active.seatIndex(), TurnEvent.EventType.SHOOT,
                    "Shot obstacle at (" + targetCoord.row() + ", " + targetCoord.col() + ")",
                    targetCoord.row(), targetCoord.col(), true),
                    new ActionMetrics(1, 0L, 0L, 0L));
        }
        int oldOwner = target.ownerSeat();
        if (oldOwner == Region.UNOWNED) {
            return new ActionOutcome(false, Optional.empty(), TurnEvent.locatedEvent(
                    realTurn, active.seatIndex(), TurnEvent.EventType.SHOOT,
                    "Shot neutral tile (" + targetCoord.row() + ", " + targetCoord.col() + ")",
                    targetCoord.row(), targetCoord.col(), true),
                    new ActionMetrics(1, 0L, 0L, 0L));
        }
        int effectiveDamage = target.terrain() == Terrain.FORTRESS && amount > 0
                ? Math.max(1, amount / 2)
                : amount;
        long beforeDeposit = target.depositInt();
        long damageDealt = Math.min(effectiveDamage, beforeDeposit);
        ActionMetrics metrics = new ActionMetrics(1, damageDealt, 0L, 0L);
        boolean wasCityCenter = target.isCityCenter();
        boolean lostRegion = target.applyAttack(effectiveDamage);
        if (lostRegion && wasCityCenter) {
            return defeatSeat(oldOwner, oldOwner == active.seatIndex(),
                    "Seat " + active.seatIndex() + " destroyed Seat " + oldOwner + "'s City Center at ("
                            + targetCoord.row() + ", " + targetCoord.col() + ")",
                    targetCoord.row(), targetCoord.col()).withMetrics(metrics);
        }
        if (lostRegion) {
            invalidateVisionCache();
        }
        return new ActionOutcome(false, Optional.empty(), TurnEvent.locatedEvent(
                realTurn, active.seatIndex(), TurnEvent.EventType.SHOOT,
                "Shot (" + targetCoord.row() + ", " + targetCoord.col() + ") for " + effectiveDamage
                        + (target.terrain() == Terrain.FORTRESS && effectiveDamage < amount ? " (Fortress halved)" : ""),
                targetCoord.row(), targetCoord.col(), true),
                metrics);
    }

    private ActionOutcome executeRelocate(PlayerState active) {
        CityCrew crew = active.crew();
        Region crewRegion = territory.regionAt(crew.row(), crew.col());
        int distance = HexGrid.shortestDistance(
                config.rows(), config.cols(), active.centerRow(), active.centerCol(), crew.row(), crew.col());
        int cost = 5 * distance + 10;

        if (!crewRegion.isOwnedBy(active.seatIndex()) || active.budget() < cost) {
            String reason = !crewRegion.isOwnedBy(active.seatIndex())
                    ? "tile not owned"
                    : "need " + cost + ", have " + active.budget();
            return new ActionOutcome(true, winnerSeat(), TurnEvent.locatedPrivateEvent(
                    realTurn, active.seatIndex(), TurnEvent.EventType.DONE,
                    "Relocate failed at (" + crew.row() + ", " + crew.col() + ") (" + reason
                            + "); Seat " + active.seatIndex() + " ended turn",
                    crew.row(), crew.col(), true));
        }
        active.spend(cost);
        if (active.centerRow() != crew.row() || active.centerCol() != crew.col()) {
            territory.regionAt(active.centerRow(), active.centerCol()).setCityCenter(false);
            crewRegion.setCityCenter(true);
            active.relocateCenter(crew.row(), crew.col());
            invalidateVisionCache();
        }
        return new ActionOutcome(false, Optional.empty(), TurnEvent.locatedEvent(
                realTurn, active.seatIndex(), TurnEvent.EventType.RELOCATE,
                "Relocated City Center to (" + crew.row() + ", " + crew.col() + ") for " + cost,
                crew.row(), crew.col(), true));
    }

    private ActionOutcome defeatSeat(int defeatedSeat, boolean selfDefeat, String message, int row, int col) {
        players.get(defeatedSeat).markDefeated();
        territory.clearRegionsOwnedBy(defeatedSeat);
        invalidateVisionCache();
        Optional<Integer> winner = winnerSeat();
        boolean turnEnded = selfDefeat || winner.isPresent();
        return new ActionOutcome(turnEnded, winner, TurnEvent.locatedEvent(
                realTurn, activeSeatIndex, TurnEvent.EventType.DEFEAT, message, row, col, true));
    }

    private boolean chargeActionFee(PlayerState active) {
        if (active.budget() < 1) {
            return false;
        }
        active.spend(1);
        return true;
    }

    private ActionOutcome insufficientFeeOutcome(String message) {
        return new ActionOutcome(true, winnerSeat(), TurnEvent.privateEvent(
                realTurn, activeSeatIndex, TurnEvent.EventType.DONE, message));
    }

    private int computeOpponent(int seatIndex) {
        PlayerState viewer = players.get(seatIndex);
        if (viewer.isDefeated()) {
            return 0;
        }
        Direction[] dirs = Direction.values();
        HexGrid.Coord[] rays = new HexGrid.Coord[dirs.length];
        HexGrid.Coord origin = viewer.crew().coord();
        for (int i = 0; i < dirs.length; i++) {
            rays[i] = origin;
        }

        boolean fogActive = Boolean.TRUE.equals(config.fogOfWar());
        Set<HexGrid.Coord> vision = fogActive ? cachedVisionSet(seatIndex) : null;
        for (int distance = 1; ; distance++) {
            boolean anyActive = false;
            for (int i = 0; i < dirs.length; i++) {
                if (rays[i] == null) {
                    continue;
                }
                Optional<HexGrid.Coord> next = HexGrid.step(
                        config.rows(), config.cols(), rays[i].row(), rays[i].col(), dirs[i]);
                if (next.isEmpty()) {
                    rays[i] = null;
                    continue;
                }
                rays[i] = next.get();
                Region region = territory.regionAt(rays[i].row(), rays[i].col());
                if (fogActive && region.terrain() == Terrain.OBSTACLE) {
                    rays[i] = null;
                    continue;
                }
                anyActive = true;
                if (region.isOwnedByOpponent(seatIndex) && (!fogActive || vision.contains(rays[i]))) {
                    return distance * 10 + dirs[i].code();
                }
            }
            if (!anyActive) {
                return 0;
            }
        }
    }

    private int computeNearby(int seatIndex, Direction direction) {
        Objects.requireNonNull(direction, "direction must not be null");
        PlayerState viewer = players.get(seatIndex);
        if (viewer.isDefeated()) {
            return 0;
        }
        boolean fogActive = Boolean.TRUE.equals(config.fogOfWar());
        Set<HexGrid.Coord> vision = fogActive ? cachedVisionSet(seatIndex) : null;
        HexGrid.Coord current = viewer.crew().coord();
        for (int step = 1; ; step++) {
            Optional<HexGrid.Coord> next = HexGrid.step(
                    config.rows(), config.cols(), current.row(), current.col(), direction);
            if (next.isEmpty()) {
                return 0;
            }
            current = next.get();
            Region region = territory.regionAt(current.row(), current.col());
            if (fogActive && region.terrain() == Terrain.OBSTACLE) {
                return 0;
            }
            if (region.isOwnedByOpponent(seatIndex) && (!fogActive || vision.contains(current))) {
                int digits = (int) Math.floor(Math.log10(Math.max(1.0, region.deposit())));
                return 100 * step + digits;
            }
        }
    }

    private int computeCanMove(int seatIndex, Direction direction) {
        Objects.requireNonNull(direction, "direction must not be null");
        PlayerState viewer = players.get(seatIndex);
        if (viewer.isDefeated()) {
            return 0;
        }
        Optional<HexGrid.Coord> next = HexGrid.step(
                config.rows(), config.cols(), viewer.crew().row(), viewer.crew().col(), direction);
        if (next.isEmpty()) {
            return 0;
        }
        Region target = territory.regionAt(next.get().row(), next.get().col());
        return (target.terrain() == Terrain.OBSTACLE || target.isOwnedByOpponent(seatIndex)) ? 0 : 1;
    }

    private final class SeatContext implements GameContext {
        private final int seatIndex;

        SeatContext(int seatIndex) {
            this.seatIndex = seatIndex;
        }

        @Override
        public int rows() {
            return config.rows();
        }

        @Override
        public int cols() {
            return config.cols();
        }

        @Override
        public int curRow() {
            return players.get(seatIndex).crew().row();
        }

        @Override
        public int curCol() {
            return players.get(seatIndex).crew().col();
        }

        @Override
        public int budget() {
            return players.get(seatIndex).budget();
        }

        @Override
        public int deposit() {
            PlayerState player = players.get(seatIndex);
            if (player.isDefeated()) {
                return 0;
            }
            CityCrew crew = player.crew();
            return territory.regionAt(crew.row(), crew.col()).depositInt();
        }

        @Override
        public int interest() {
            PlayerState player = players.get(seatIndex);
            if (player.isDefeated()) {
                return 0;
            }
            CityCrew crew = player.crew();
            return (int) territory.regionAt(crew.row(), crew.col()).interestRate(realTurn);
        }

        @Override
        public int maxDeposit() {
            return config.maxDeposit();
        }

        @Override
        public int random() {
            return random.nextInt(RANDOM_BOUND);
        }

        @Override
        public int opponent() {
            return computeOpponent(seatIndex);
        }

        @Override
        public int nearby(Direction direction) {
            return computeNearby(seatIndex, direction);
        }

        @Override
        public int turn() {
            return realTurn;
        }

        @Override
        public int centerRow() {
            return players.get(seatIndex).centerRow();
        }

        @Override
        public int centerCol() {
            return players.get(seatIndex).centerCol();
        }

        @Override
        public int canMove(Direction direction) {
            return computeCanMove(seatIndex, direction);
        }

        @Override
        public int terrainCode() {
            PlayerState player = players.get(seatIndex);
            if (player.isDefeated()) {
                return 0;
            }
            CityCrew crew = player.crew();
            return switch (territory.regionAt(crew.row(), crew.col()).terrain()) {
                case NORMAL -> 0;
                case GOLD_VEIN -> 1;
                case OBSTACLE -> 2;
                case FORTRESS -> 3;
                case WATCHTOWER -> 4;
                case RUIN -> 5;
            };
        }

        @Override
        public int ownerCode() {
            PlayerState player = players.get(seatIndex);
            if (player.isDefeated()) {
                return 0;
            }
            CityCrew crew = player.crew();
            Region region = territory.regionAt(crew.row(), crew.col());
            if (!region.isOwned()) {
                return 0;
            }
            return region.isOwnedBy(seatIndex) ? 1 : 2;
        }

        @Override
        public int centerDeposit() {
            PlayerState player = players.get(seatIndex);
            if (player.isDefeated()) {
                return 0;
            }
            return territory.regionAt(player.centerRow(), player.centerCol()).depositInt();
        }

        @Override
        public int ownedCount() {
            PlayerState player = players.get(seatIndex);
            if (player.isDefeated()) {
                return 0;
            }
            return territory.countOwned(seatIndex);
        }

        @Override
        public void log(int value, int line) {
            if (logsThisTurn >= MAX_LOG_EVENTS_PER_TURN) {
                return;
            }
            logsThisTurn++;
            pendingLogEvents.add(TurnEvent.publicEvent(
                    realTurn,
                    seatIndex,
                    TurnEvent.EventType.LOG,
                    "Seat " + seatIndex + " [line " + line + "] log: " + value
            ));
        }
    }

    public List<TurnEvent> drainPendingLogEvents() {
        if (pendingLogEvents.isEmpty()) {
            return List.of();
        }
        List<TurnEvent> copy = List.copyOf(pendingLogEvents);
        pendingLogEvents.clear();
        return copy;
    }

    public int territoryControlStreak(int seatIndex) {
        return territoryControlStreak[seatIndex];
    }

    public String winReason() {
        if (winReason != null) {
            return winReason;
        }
        return winnerSeat().isPresent() ? "CITY_CENTER_DESTROYED" : null;
    }

    void invalidateVisionCache() {
        java.util.Arrays.fill(cachedVision, null);
    }

    public Set<HexGrid.Coord> cachedVisionSet(int viewerSeat) {
        Set<HexGrid.Coord> cached = cachedVision[viewerSeat];
        if (cached == null) {
            cached = Set.copyOf(computeVisionSet(viewerSeat));
            cachedVision[viewerSeat] = cached;
        }
        return cached;
    }

    public Set<HexGrid.Coord> computeVisionSet(int viewerSeat) {
        int rows = territory.rows();
        int cols = territory.cols();
        Set<HexGrid.Coord> vision = new HashSet<>();
        List<HexGrid.Coord> owned = territory.ownedCoords(viewerSeat);
        for (HexGrid.Coord coord : owned) {
            vision.add(coord);
            vision.addAll(HexGrid.neighbors(rows, cols, coord.row(), coord.col()));
            if (territory.regionAt(coord.row(), coord.col()).terrain() == Terrain.WATCHTOWER) {
                addRadius(vision, rows, cols, coord, 3);
            }
        }
        PlayerState viewerState = players.get(viewerSeat);
        if (!viewerState.isDefeated()) {
            HexGrid.Coord crewCoord = viewerState.crew().coord();
            vision.add(crewCoord);
            vision.addAll(HexGrid.neighbors(rows, cols, crewCoord.row(), crewCoord.col()));
        }
        return vision;
    }

    private static void addRadius(Set<HexGrid.Coord> vision, int rows, int cols, HexGrid.Coord origin, int radius) {
        Set<HexGrid.Coord> visited = new HashSet<>();
        Set<HexGrid.Coord> frontier = new HashSet<>();
        visited.add(origin);
        frontier.add(origin);
        for (int step = 0; step < radius && !frontier.isEmpty(); step++) {
            Set<HexGrid.Coord> next = new HashSet<>();
            for (HexGrid.Coord c : frontier) {
                for (HexGrid.Coord n : HexGrid.neighbors(rows, cols, c.row(), c.col())) {
                    vision.add(n);
                    if (visited.add(n)) {
                        next.add(n);
                    }
                }
            }
            frontier = next;
        }
    }

    private Optional<Integer> evaluateTerritoryControlAtRoundEnd() {
        int thresholdPct = config.territoryWinPercent();
        if (thresholdPct <= 0 || realTurn < 6) {
            return Optional.empty();
        }
        int nonObstacles = territory.countNonObstacleTiles();
        if (nonObstacles <= 0) {
            return Optional.empty();
        }
        Optional<Integer> winner = Optional.empty();
        int contenders = 0;
        for (PlayerState player : players) {
            int seat = player.seatIndex();
            if (player.isDefeated()) {
                territoryControlStreak[seat] = 0;
                continue;
            }
            int owned = territory.countOwned(seat);
            if (owned * 100 >= nonObstacles * thresholdPct) {
                territoryControlStreak[seat]++;
                if (territoryControlStreak[seat] >= 2) {
                    winner = Optional.of(seat);
                    contenders++;
                }
            } else {
                territoryControlStreak[seat] = 0;
            }
        }
        return contenders == 1 ? winner : Optional.empty();
    }
}
