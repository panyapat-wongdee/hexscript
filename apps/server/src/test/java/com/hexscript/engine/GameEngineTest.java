package com.hexscript.engine;

import com.hexscript.lang.Direction;
import com.hexscript.lang.PlanAction;
import com.hexscript.lang.PlanExecutor;
import com.hexscript.lang.PlanParser;
import com.hexscript.lang.PlanProgram;
import com.hexscript.lang.SyntaxError;
import org.junit.jupiter.api.Test;

import java.util.HashMap;
import java.util.List;
import java.util.Optional;
import java.util.Random;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class GameEngineTest {

    @Test
    void gameConfigDefaultsMatchBalancedConfigurationAndValidateBounds() {
        GameConfig defaults = GameConfig.defaults();
        assertEquals(14, defaults.rows());
        assertEquals(14, defaults.cols());
        assertEquals(180, defaults.initPlanSeconds());
        assertEquals(60, defaults.planRevSeconds());
        assertEquals(2_000, defaults.initBudget());
        assertEquals(400, defaults.initCenterDeposit());
        assertEquals(80, defaults.revCost());
        assertEquals(25_000, defaults.maxDeposit());
        assertEquals(3, defaults.interestPct());
        assertTrue(defaults.unlimitedTimers());
        assertEquals(10_000, defaults.maxStatementsPerTurn());
        assertEquals(9, defaults.minSpawnDistance());
        assertEquals(GameConfig.DEFAULT_MAX_TURNS, defaults.maxTurns());
        assertEquals(45, defaults.maxTurns());
        assertTrue(defaults.enableTerrain());
        assertFalse(defaults.fogOfWar());
        assertEquals(55, defaults.territoryWinPercent());
        assertEquals(GameConfig.DEFAULT_MAX_ACTIONS_PER_TURN, defaults.maxActionsPerTurn());
        assertEquals(10, defaults.maxActionsPerTurn());
        assertEquals(GameConfig.DEFAULT_SECOND_PLAYER_BUDGET_BONUS_PCT, defaults.secondPlayerBudgetBonusPct());
        assertEquals(10, defaults.secondPlayerBudgetBonusPct());

        GameConfig timed = GameConfig.defaults(false);
        assertFalse(timed.unlimitedTimers());

        assertThrows(IllegalArgumentException.class,
                () -> new GameConfig(3, 10, 300, 1800, 1000, 100, 100, 10000, 5, true, 1000));
        assertThrows(IllegalArgumentException.class,
                () -> new GameConfig(31, 10, 300, 1800, 1000, 100, 100, 10000, 5, true, 1000));
        assertThrows(IllegalArgumentException.class,
                () -> new GameConfig(10, 3, 300, 1800, 1000, 100, 100, 10000, 5, true, 1000));
        assertThrows(IllegalArgumentException.class,
                () -> new GameConfig(10, 31, 300, 1800, 1000, 100, 100, 10000, 5, true, 1000));
        assertThrows(IllegalArgumentException.class,
                () -> new GameConfig(10, 10, -1, 1800, 1000, 100, 100, 10000, 5, true, 1000));
        assertThrows(IllegalArgumentException.class,
                () -> new GameConfig(10, 10, 300, -1, 1000, 100, 100, 10000, 5, true, 1000));
        assertThrows(IllegalArgumentException.class,
                () -> new GameConfig(10, 10, 300, 1800, -1, 100, 100, 10000, 5, true, 1000));
        assertThrows(IllegalArgumentException.class,
                () -> new GameConfig(10, 10, 300, 1800, 1000, 0, 100, 10000, 5, true, 1000));
        assertThrows(IllegalArgumentException.class,
                () -> new GameConfig(10, 10, 300, 1800, 1000, 100, -1, 10000, 5, true, 1000));
        assertThrows(IllegalArgumentException.class,
                () -> new GameConfig(10, 10, 300, 1800, 1000, 200, 100, 100, 5, true, 1000));
        assertThrows(IllegalArgumentException.class,
                () -> new GameConfig(10, 10, 300, 1800, 1000, 100, 100, 10000, -1, true, 1000));
        assertThrows(IllegalArgumentException.class,
                () -> new GameConfig(10, 10, 300, 1800, 1000, 100, 100, 10000, 5, true, 99));
        assertThrows(IllegalArgumentException.class,
                () -> new GameConfig(10, 10, 300, 1800, 1000, 100, 100, 10000, 5, true, GameConfig.MAX_STATEMENTS_PER_TURN + 1));
    }

    @Test
    void regionInterestGuardsZeroDepositAndCapsAtMaxDeposit() {
        Region empty = new Region(0, 0, 1000, 5);
        assertEquals(0.0, empty.interestRate(0));
        assertEquals(0.0, empty.interestRate(1));
        assertEquals(0.0, empty.interestRate(5));
        assertEquals(0.0, empty.applyInterest(5));
        assertEquals(0.0, empty.deposit());

        Region owned = new Region(1, 1, 120, 5);
        owned.initCityCenter(0, 100);
        // Turn 1: ln(1) == 0 -> 0 interest
        assertEquals(0.0, owned.interestRate(1));
        assertEquals(0.0, owned.applyInterest(1));
        assertEquals(100.0, owned.deposit());

        // Turn 2: 5 * log10(100) * ln(2) = 10 * ln(2) > 0
        double rateTurn2 = owned.interestRate(2);
        assertTrue(Double.isFinite(rateTurn2) && rateTurn2 > 6.9 && rateTurn2 < 7.0);
        double profit = owned.applyInterest(2);
        assertTrue(profit > 6.9 && profit < 7.0);
        assertEquals(100.0 + profit, owned.deposit(), 1e-9);

        // Turn 100: huge interest gets capped strictly at maxDeposit=120
        owned.applyInterest(100);
        assertEquals(120.0, owned.deposit(), 1e-9);
    }

    @Test
    void deterministicRandomSpawnsAreSeparatedAndStartTurnAppliesInterestAndResetsCrew() {
        GameConfig config = new GameConfig(8, 8, 300, 1800, 10_000, 100, 100, 1_000_000, 5, true, 10_000);
        GameEngine engineA = new GameEngine(config, 2, new Random(42L));
        GameEngine engineB = new GameEngine(config, 2, new Random(42L));

        assertEquals(engineA.player(0).centerCoord(), engineB.player(0).centerCoord());
        assertEquals(engineA.player(1).centerCoord(), engineB.player(1).centerCoord());
        assertNotEquals(engineA.player(0).centerCoord(), engineA.player(1).centerCoord());

        // Use explicit spawns to test turn advancement & instance isolation
        GameEngine engine = GameEngine.withSpawns(config, List.of(
                new HexGrid.Coord(3, 3),
                new HexGrid.Coord(0, 0)
        ));

        engine.startTurn(); // totalTurn=1, realTurn=1, seat=0
        assertEquals(1, engine.totalTurn());
        assertEquals(1, engine.realTurn());
        assertEquals(0, engine.activeSeatIndex());
        assertEquals(100.0, engine.territory().regionAt(3, 3).deposit());

        // Move seat 0 crew away during turn 1
        engine.executeAction(PlanAction.move(Direction.UP));
        assertEquals(new HexGrid.Coord(2, 3), engine.player(0).crew().coord());
        engine.executeAction(PlanAction.done());

        engine.startTurn(); // totalTurn=2, realTurn=1, seat=1
        assertEquals(2, engine.totalTurn());
        assertEquals(1, engine.realTurn());
        assertEquals(1, engine.activeSeatIndex());
        engine.executeAction(PlanAction.done());

        engine.startTurn(); // totalTurn=3, realTurn=2, seat=0 -> interest applied, crew reset to (3,3)
        assertEquals(3, engine.totalTurn());
        assertEquals(2, engine.realTurn());
        assertEquals(0, engine.activeSeatIndex());
        assertEquals(new HexGrid.Coord(3, 3), engine.player(0).crew().coord());
        assertTrue(engine.territory().regionAt(3, 3).deposit() > 106.0);
        assertEquals(100.0, engine.territory().regionAt(0, 0).deposit());

        // Context scoping: two independent engine instances have isolated state (no static singleton)
        GameConfig altConfig = new GameConfig(12, 14, 300, 1800, 500, 50, 50, 10_000, 5, true, 10_000);
        GameEngine isolated = GameEngine.withSpawns(altConfig, List.of(
                new HexGrid.Coord(6, 7),
                new HexGrid.Coord(1, 1)
        ));
        isolated.startTurn();

        assertEquals(8, engine.contextForSeat(0).rows());
        assertEquals(3, engine.contextForSeat(0).curRow());
        assertEquals(0, engine.contextForSeat(1).curRow());
        assertEquals(12, isolated.contextForSeat(0).rows());
        assertEquals(14, isolated.contextForSeat(0).cols());
        assertEquals(6, isolated.contextForSeat(0).curRow());
        assertEquals(500, isolated.contextForSeat(0).budget());
        assertEquals(50, isolated.contextForSeat(0).deposit());
    }

    @Test
    void nearbyStepsPastNeutralAndFriendlyTilesToFindOpponentAndStopsAtEdge() {
        GameConfig config = new GameConfig(8, 8, 300, 1800, 10_000, 100, 100, 1_000_000, 5, true, 10_000);
        GameEngine engine = GameEngine.withSpawns(config, List.of(
                new HexGrid.Coord(5, 2),
                new HexGrid.Coord(1, 2)
        ));

        // Claim friendly tile at (4, 2), leave (3, 2) and (2, 2) neutral, opponent at (1, 2) -> distance 4 UP
        engine.startTurn();
        engine.executeAction(PlanAction.move(Direction.UP)); // (4, 2)
        engine.executeAction(PlanAction.invest(50));
        engine.executeAction(PlanAction.move(Direction.DOWN)); // back to (5, 2)

        GameContext ctx = engine.contextForSeat(0);
        // Distance 4 UP, opponent deposit 100 -> floor(log10(100)) = 2 -> 402
        assertEquals(402, ctx.nearby(Direction.UP));
        // No opponent DOWN -> hits edge and returns 0 (does NOT infinite loop!)
        assertEquals(0, ctx.nearby(Direction.DOWN));
        // Opponent lookup along 6 rays finds UP (code 1) at distance 4 -> 41
        assertEquals(41, ctx.opponent());

        // Verify opponent() returns 0 when opponent is not on any of the 6 straight rays
        GameEngine offRay = GameEngine.withSpawns(config, List.of(
                new HexGrid.Coord(4, 4),
                new HexGrid.Coord(1, 3)
        ));
        offRay.startTurn();
        assertEquals(0, offRay.contextForSeat(0).opponent());

        // Diagonal UP_RIGHT ray across even/odd columns: (4,2) -> (4,3) -> (3,4) -> (3,5)
        GameConfig smallDepositConfig = new GameConfig(8, 8, 300, 1800, 10_000, 5, 100, 1_000_000, 5, true, 10_000);
        GameEngine diag = GameEngine.withSpawns(smallDepositConfig, List.of(
                new HexGrid.Coord(4, 2),
                new HexGrid.Coord(3, 5)
        ));
        diag.startTurn();
        diag.executeAction(PlanAction.move(Direction.UP_RIGHT)); // (4, 3)
        diag.executeAction(PlanAction.invest(10)); // friendly tile at step 1
        diag.executeAction(PlanAction.move(Direction.DOWN_LEFT)); // back to (4, 2), leaving (3, 4) neutral at step 2
        // Opponent at (3, 5) is step 3 UP_RIGHT with deposit 5 -> floor(log10(5)) = 0 -> 300
        assertEquals(300, diag.contextForSeat(0).nearby(Direction.UP_RIGHT));
        assertEquals(32, diag.contextForSeat(0).opponent());
    }

    @Test
    void moveRespectsBoundsOpponentTilesAndEndsTurnWhenOutOfBudget() {
        GameConfig lowBudget = new GameConfig(6, 6, 300, 1800, 2, 100, 100, 1_000_000, 5, true, 10_000);
        GameEngine engine = GameEngine.withSpawns(lowBudget, List.of(
                new HexGrid.Coord(0, 0),
                new HexGrid.Coord(0, 1)
        ));
        engine.startTurn();

        // Off-grid move UP still spends 1 budget (2 -> 1), crew stays at (0, 0)
        GameEngine.ActionOutcome offGrid = engine.executeAction(PlanAction.move(Direction.UP));
        assertFalse(offGrid.turnEnded());
        assertEquals(new HexGrid.Coord(0, 0), engine.player(0).crew().coord());
        assertEquals(1, engine.player(0).budget());

        // Opponent tile at (0, 1) (UP_RIGHT from (0, 0)): blocked, spends 1 budget (1 -> 0)
        GameEngine.ActionOutcome ontoEnemy = engine.executeAction(PlanAction.move(Direction.UP_RIGHT));
        assertFalse(ontoEnemy.turnEnded());
        assertEquals(new HexGrid.Coord(0, 0), engine.player(0).crew().coord());
        assertEquals(0, engine.player(0).budget());

        // Budget < 1 ends turn via done without going negative
        GameEngine.ActionOutcome outOfBudget = engine.executeAction(PlanAction.move(Direction.DOWN));
        assertTrue(outOfBudget.turnEnded());
        assertEquals(0, engine.player(0).budget());
        assertEquals(new HexGrid.Coord(0, 0), engine.player(0).crew().coord());

        // Budget < 1 ends turn for invest, collect, shoot without mutating board or going negative
        GameConfig zeroBudgetConfig = new GameConfig(6, 6, 300, 1800, 0, 100, 100, 1_000_000, 5, true, 10_000);
        GameEngine zeroBudget = GameEngine.withSpawns(zeroBudgetConfig, List.of(
                new HexGrid.Coord(2, 2),
                new HexGrid.Coord(2, 3)
        ));
        zeroBudget.startTurn();
        assertTrue(zeroBudget.executeAction(PlanAction.invest(10)).turnEnded());
        assertTrue(zeroBudget.executeAction(PlanAction.collect(10)).turnEnded());
        assertTrue(zeroBudget.executeAction(PlanAction.shoot(Direction.UP_RIGHT, 10)).turnEnded());
        assertEquals(100.0, zeroBudget.territory().regionAt(2, 3).deposit());

        // Normal move onto neutral tile succeeds
        GameEngine normal = GameEngine.withSpawns(GameConfig.defaults(), List.of(
                new HexGrid.Coord(2, 2),
                new HexGrid.Coord(5, 5)
        ));
        normal.startTurn();
        GameEngine.ActionOutcome moved = normal.executeAction(PlanAction.move(Direction.DOWN));
        assertFalse(moved.turnEnded());
        assertEquals(new HexGrid.Coord(3, 2), normal.player(0).crew().coord());
        assertEquals(1_999, normal.player(0).budget());
    }

    @Test
    void investClaimsNeutralCapsAtMaxDepositAndRejectsUnaffordableOrZero() {
        GameConfig config = new GameConfig(6, 6, 300, 1800, 500, 100, 100, 250, 5, true, 10_000);
        GameEngine engine = GameEngine.withSpawns(config, List.of(
                new HexGrid.Coord(2, 2),
                new HexGrid.Coord(5, 5)
        ));
        engine.startTurn();

        // Invest 200 on center (100 deposit, max 250 -> gap 150) => deducts 1 fee + 150 = 151
        GameEngine.ActionOutcome capped = engine.executeAction(PlanAction.invest(200));
        assertFalse(capped.turnEnded());
        assertEquals(250.0, engine.territory().regionAt(2, 2).deposit());
        assertEquals(500 - 151, engine.player(0).budget()); // 349 left

        // Move to neutral (1, 2) -> budget becomes 348
        engine.executeAction(PlanAction.move(Direction.UP));

        // Invest 0 spends 1 fee (348 -> 347) and does NOT claim neutral tile
        engine.executeAction(PlanAction.invest(0));
        assertEquals(347, engine.player(0).budget());
        assertEquals(-1, engine.territory().regionAt(1, 2).ownerSeat());

        // Invest 400 (cannot afford with 346 after fee) -> spends 1 fee (347 -> 346), tile stays neutral
        engine.executeAction(PlanAction.invest(400));
        assertEquals(346, engine.player(0).budget());
        assertEquals(-1, engine.territory().regionAt(1, 2).ownerSeat());

        // Invest 40 claims neutral tile: spends 1 + 40 = 41 -> budget 305
        engine.executeAction(PlanAction.invest(40));
        assertEquals(305, engine.player(0).budget());
        assertEquals(0, engine.territory().regionAt(1, 2).ownerSeat());
        assertEquals(40.0, engine.territory().regionAt(1, 2).deposit());
    }

    @Test
    void collectHandlesFeesPartialFullWithdrawAndCityCenterSelfDefeat() {
        GameConfig config = new GameConfig(6, 6, 300, 1800, 1000, 100, 100, 1_000_000, 5, true, 10_000);
        GameEngine engine = GameEngine.withSpawns(config, List.of(
                new HexGrid.Coord(2, 2),
                new HexGrid.Coord(5, 5)
        ));
        engine.startTurn();

        // Claim an extra tile at (1, 2) with 50 deposit
        engine.executeAction(PlanAction.move(Direction.UP)); // budget 999
        engine.executeAction(PlanAction.invest(50)); // budget 948
        assertEquals(0, engine.territory().regionAt(1, 2).ownerSeat());

        // collect 0 still costs 1 fee (budget 948 -> 947)
        engine.executeAction(PlanAction.collect(0));
        assertEquals(947, engine.player(0).budget());

        // Over-collect is ignored after 1 fee (947 -> 946)
        engine.executeAction(PlanAction.collect(100));
        assertEquals(946, engine.player(0).budget());
        assertEquals(50.0, engine.territory().regionAt(1, 2).deposit());

        // Full withdraw on non-center tile returns it to neutral without defeat
        engine.executeAction(PlanAction.collect(50));
        assertEquals(946 - 1 + 50, engine.player(0).budget());
        assertEquals(-1, engine.territory().regionAt(1, 2).ownerSeat());
        assertFalse(engine.player(0).isDefeated());

        // Re-claim (1, 2) to verify all owned regions are cleared upon City Center self-defeat
        engine.executeAction(PlanAction.invest(30));
        assertEquals(0, engine.territory().regionAt(1, 2).ownerSeat());

        // Move back to City Center (2, 2), advance to turn 2 so deposit becomes fractional > 100
        engine.executeAction(PlanAction.done());
        engine.startTurn(); // seat 1 turn 1
        engine.executeAction(PlanAction.done());
        engine.startTurn(); // seat 0 turn 2 -> interest applied to (2, 2), crew reset to (2, 2)

        int centerDepositInt = engine.contextForSeat(0).deposit();
        assertTrue(centerDepositInt >= 106);

        // Full withdraw of City Center deposit defeats Seat 0, clears (1, 2) & (2, 2), Seat 1 wins!
        GameEngine.ActionOutcome selfDefeat = engine.executeAction(PlanAction.collect(centerDepositInt));
        assertTrue(selfDefeat.turnEnded());
        assertEquals(Optional.of(1), selfDefeat.winnerSeat());
        assertEquals(Optional.of(1), engine.winnerSeat());
        assertTrue(engine.player(0).isDefeated());
        assertEquals(-1, engine.territory().regionAt(2, 2).ownerSeat());
        assertEquals(-1, engine.territory().regionAt(1, 2).ownerSeat());
    }

    @Test
    void shootReducesDepositClearsNeutralAndDefeatsEnemyCityCenter() {
        GameConfig config = new GameConfig(6, 6, 300, 1800, 5000, 100, 100, 1_000_000, 5, true, 10_000);
        GameEngine engine = GameEngine.withSpawns(config, List.of(
                new HexGrid.Coord(2, 2),
                new HexGrid.Coord(1, 2)
        ));

        // Seat 0 claims (2, 3) then Seat 1 claims (0, 2)
        engine.startTurn();
        engine.executeAction(PlanAction.move(Direction.UP_RIGHT)); // (2, 3)
        engine.executeAction(PlanAction.invest(40));
        engine.executeAction(PlanAction.done());

        engine.startTurn();
        engine.executeAction(PlanAction.move(Direction.UP)); // (0, 2)
        engine.executeAction(PlanAction.invest(60));
        engine.executeAction(PlanAction.done());

        engine.startTurn(); // Seat 0 at (2, 2); Seat 1 City Center is UP at (1, 2)

        // Shooting neutral tile DOWN (3, 2) should NOT throw IndexOutOfBoundsException
        GameEngine.ActionOutcome shootNeutral = engine.executeAction(PlanAction.shoot(Direction.DOWN, 20));
        assertFalse(shootNeutral.turnEnded());
        assertEquals(-1, engine.territory().regionAt(3, 2).ownerSeat());

        // Partial shoot on enemy City Center (1, 2) reduces deposit from 100 to 60
        GameEngine.ActionOutcome partialShoot = engine.executeAction(PlanAction.shoot(Direction.UP, 40));
        assertFalse(partialShoot.turnEnded());
        assertTrue(partialShoot.winnerSeat().isEmpty());
        assertEquals(60.0, engine.territory().regionAt(1, 2).deposit());
        assertEquals(1, engine.territory().regionAt(1, 2).ownerSeat());

        // Lethal shoot destroys enemy City Center -> defeats Seat 1, clears (0, 2), Seat 0 wins!
        GameEngine.ActionOutcome lethalShoot = engine.executeAction(PlanAction.shoot(Direction.UP, 60));
        assertTrue(lethalShoot.turnEnded());
        assertEquals(Optional.of(0), lethalShoot.winnerSeat());
        assertEquals(Optional.of(0), engine.winnerSeat());
        assertTrue(engine.player(1).isDefeated());
        assertEquals(-1, engine.territory().regionAt(1, 2).ownerSeat());
        assertEquals(-1, engine.territory().regionAt(0, 2).ownerSeat());
    }

    @Test
    void relocateComputesDistanceCostPreservesFractionalDepositAndValidatesOwnership() {
        GameConfig config = new GameConfig(8, 8, 300, 1800, 1000, 100, 100, 1_000_000, 5, true, 10_000);
        GameEngine engine = GameEngine.withSpawns(config, List.of(
                new HexGrid.Coord(4, 2),
                new HexGrid.Coord(0, 0)
        ));

        // Advance to turn 2 so regions gain fractional interest
        engine.startTurn();
        engine.executeAction(PlanAction.move(Direction.UP)); // (3, 2), budget 999
        engine.executeAction(PlanAction.move(Direction.UP)); // (2, 2), budget 998
        engine.executeAction(PlanAction.invest(50)); // claim (2, 2), budget 947
        engine.executeAction(PlanAction.done());

        engine.startTurn(); // seat 1
        engine.executeAction(PlanAction.done());

        engine.startTurn(); // seat 0 turn 2
        // Move to neutral (3, 2): relocating on unowned tile fails and ends turn without spending relocate cost
        engine.executeAction(PlanAction.move(Direction.UP)); // (3, 2)
        int budgetBeforeFailedRelocate = engine.player(0).budget();
        GameEngine.ActionOutcome unownedRelocate = engine.executeAction(PlanAction.relocate());
        assertTrue(unownedRelocate.turnEnded());
        assertEquals(budgetBeforeFailedRelocate, engine.player(0).budget());
        assertEquals(new HexGrid.Coord(4, 2), engine.player(0).centerCoord());

        // Turn 3 for Seat 0
        engine.startTurn(); // seat 1
        engine.executeAction(PlanAction.done());
        engine.startTurn(); // seat 0 turn 3 -> move twice UP to owned (2, 2), distance d = 2
        engine.executeAction(PlanAction.move(Direction.UP));
        engine.executeAction(PlanAction.move(Direction.UP));
        double expectedNewCenterDeposit = engine.territory().regionAt(2, 2).deposit();
        double expectedOldCenterDeposit = engine.territory().regionAt(4, 2).deposit();
        int budgetBefore = engine.player(0).budget();

        GameEngine.ActionOutcome relocated = engine.executeAction(PlanAction.relocate());
        assertFalse(relocated.turnEnded());
        // Cost = 5 * 2 + 10 = 20
        assertEquals(budgetBefore - 20, engine.player(0).budget());
        assertEquals(new HexGrid.Coord(2, 2), engine.player(0).centerCoord());
        assertTrue(engine.territory().regionAt(2, 2).isCityCenter());
        assertFalse(engine.territory().regionAt(4, 2).isCityCenter());
        assertEquals(expectedNewCenterDeposit, engine.territory().regionAt(2, 2).deposit(), 1e-9);
        assertEquals(expectedOldCenterDeposit, engine.territory().regionAt(4, 2).deposit(), 1e-9);
        assertEquals(0, engine.territory().regionAt(4, 2).ownerSeat());

        // Same-tile relocate (d == 0 -> cost 10) keeps cityCenter == true
        int budgetBeforeZeroDist = engine.player(0).budget();
        GameEngine.ActionOutcome zeroDistRelocate = engine.executeAction(PlanAction.relocate());
        assertFalse(zeroDistRelocate.turnEnded());
        assertEquals(budgetBeforeZeroDist - 10, engine.player(0).budget());
        assertTrue(engine.territory().regionAt(2, 2).isCityCenter());

        // Revision cost spending
        assertTrue(engine.spendRevisionCost(0));
        assertEquals(budgetBeforeZeroDist - 10 - 100, engine.player(0).budget());
        while (engine.player(0).budget() >= 100) {
            assertTrue(engine.spendRevisionCost(0));
        }
        int remaining = engine.player(0).budget();
        assertFalse(engine.spendRevisionCost(0));
        assertEquals(remaining, engine.player(0).budget());

        // Relocate with insufficient budget (< 10 at distance 0) fails and ends turn without spending
        GameConfig tightBudget = new GameConfig(6, 6, 300, 1800, 9, 100, 100, 1_000_000, 5, true, 10_000);
        GameEngine tight = GameEngine.withSpawns(tightBudget, List.of(
                new HexGrid.Coord(2, 2),
                new HexGrid.Coord(5, 5)
        ));
        tight.startTurn();
        GameEngine.ActionOutcome poorRelocate = tight.executeAction(PlanAction.relocate());
        assertTrue(poorRelocate.turnEnded());
        assertEquals(9, tight.player(0).budget());
    }

    @Test
    void threePlayerEliminationRotatesSurvivingSeatsAlternatinglyWithoutDoubleInterest() {
        GameConfig config = new GameConfig(8, 8, 300, 1800, 10_000, 100, 100, 1_000_000, 5, true, 10_000);
        // Seat 0 at (2, 2) adjacent UP to Seat 1 at (1, 2); Seat 2 afar at (6, 6)
        GameEngine engine = GameEngine.withSpawns(config, List.of(
                new HexGrid.Coord(2, 2),
                new HexGrid.Coord(1, 2),
                new HexGrid.Coord(6, 6)
        ));

        // Round 1, Seat 0 eliminates Seat 1 (while Seat 2 remains alive)
        TurnEvent t1 = engine.startTurn();
        assertEquals(0, t1.seatIndex());
        assertEquals(1, t1.turn());
        GameEngine.ActionOutcome shot = engine.executeAction(PlanAction.shoot(Direction.UP, 100));
        assertFalse(shot.turnEnded());
        assertTrue(shot.winnerSeat().isEmpty());
        assertTrue(engine.player(1).isDefeated());
        engine.executeAction(PlanAction.done());

        // Round 1 continues with Seat 2 (NOT repeated consecutively)
        TurnEvent t2 = engine.startTurn();
        assertEquals(2, t2.seatIndex());
        assertEquals(1, t2.turn());
        assertEquals(100.0, engine.territory().regionAt(6, 6).deposit(), 1e-9);
        engine.executeAction(PlanAction.done());

        // Round 2 starts on wrap-around to Seat 0, applying interest once for turn 2
        TurnEvent t3 = engine.startTurn();
        assertEquals(0, t3.seatIndex());
        assertEquals(2, t3.turn());
        double expectedTurn2Deposit = 100.0 + (100.0 * (5.0 * Math.log10(100.0) * Math.log(2.0)) / 100.0);
        assertEquals(expectedTurn2Deposit, engine.territory().regionAt(2, 2).deposit(), 1e-9);
        engine.executeAction(PlanAction.done());

        // Round 2 continues with Seat 2, applying interest ONCE for turn 2 (must not re-run Seat 2)
        TurnEvent t4 = engine.startTurn();
        assertEquals(2, t4.seatIndex());
        assertEquals(2, t4.turn());
        assertEquals(expectedTurn2Deposit, engine.territory().regionAt(6, 6).deposit(), 1e-9);
        engine.executeAction(PlanAction.done());

        // Round 3 wraps back to Seat 0 (not Seat 2 twice in a row)
        TurnEvent t5 = engine.startTurn();
        assertEquals(0, t5.seatIndex());
        assertEquals(3, t5.turn());

        // Seat 0 self-eliminates -> game over with Seat 2 as winner; startTurn rejects further turns
        GameEngine.ActionOutcome selfElim = engine.executeAction(PlanAction.collect(engine.contextForSeat(0).deposit()));
        assertTrue(selfElim.turnEnded());
        assertEquals(Optional.of(2), selfElim.winnerSeat());
        assertThrows(IllegalStateException.class, engine::startTurn);

        // Also verify wrap-around when Seat 0 is eliminated on Turn 1 (Seat 0 -> Seat 1 -> Seat 2 -> Seat 1)
        GameEngine wrapPastZero = GameEngine.withSpawns(config, List.of(
                new HexGrid.Coord(2, 2),
                new HexGrid.Coord(4, 4),
                new HexGrid.Coord(6, 6)
        ));
        assertEquals(0, wrapPastZero.startTurn().seatIndex());
        wrapPastZero.executeAction(PlanAction.collect(100)); // Seat 0 defeated
        TurnEvent s1 = wrapPastZero.startTurn();
        assertEquals(1, s1.seatIndex());
        assertEquals(1, s1.turn());
        wrapPastZero.executeAction(PlanAction.done());
        TurnEvent s2 = wrapPastZero.startTurn();
        assertEquals(2, s2.seatIndex());
        assertEquals(1, s2.turn());
        wrapPastZero.executeAction(PlanAction.done());
        TurnEvent s1Round2 = wrapPastZero.startTurn();
        assertEquals(1, s1Round2.seatIndex());
        assertEquals(2, s1Round2.turn());
    }

    @Test
    void spawnDistanceRespectsMinPreferredAndRejectsOutOfRangeConfig() {
        assertEquals(3, GameConfig.defaultMinSpawnDistance(4, 4));
        assertEquals(5, GameConfig.defaultMinSpawnDistance(8, 8));
        assertEquals(9, GameConfig.defaultMinSpawnDistance(20, 15));
        assertEquals(14, GameConfig.defaultMinSpawnDistance(28, 22));

        GameConfig resolvedDefaults = new GameConfig(
                20, 15, 300, 1800, 10_000, 100, 100, 1_000_000, 5, true, 10_000, null, null);
        assertEquals(9, resolvedDefaults.minSpawnDistance());
        assertEquals(GameConfig.DEFAULT_MAX_TURNS, resolvedDefaults.maxTurns());

        assertThrows(IllegalArgumentException.class, () -> new GameConfig(
                4, 4, 300, 1800, 10_000, 100, 100, 1_000_000, 5, true, 10_000, 0, 100));
        int max4x4 = GameConfig.maxCornerDistance(4, 4);
        assertThrows(IllegalArgumentException.class, () -> new GameConfig(
                4, 4, 300, 1800, 10_000, 100, 100, 1_000_000, 5, true, 10_000, max4x4 + 1, 100));
        assertThrows(IllegalArgumentException.class, () -> new GameConfig(
                10, 10, 300, 1800, 10_000, 100, 100, 1_000_000, 5, true, 10_000, 5, -1));

        GameConfig unlimitedTurns = new GameConfig(
                10, 10, 300, 1800, 10_000, 100, 100, 1_000_000, 5, true, 10_000, 6, 0);
        assertEquals(0, unlimitedTurns.maxTurns());
        for (int seed = 0; seed < 15; seed++) {
            GameEngine engine = new GameEngine(unlimitedTurns, 2, new java.util.Random(seed));
            HexGrid.Coord c0 = engine.player(0).centerCoord();
            HexGrid.Coord c1 = engine.player(1).centerCoord();
            assertTrue(HexGrid.shortestDistance(10, 10, c0.row(), c0.col(), c1.row(), c1.col()) >= 6);
        }
    }

    @Test
    void turnLimitResolvesByRegionsAssetsCenterAndDrawOnTie() {
        GameConfig limit2 = new GameConfig(
                8, 8, 300, 1800, 1000, 100, 100, 1_000_000, 0, true, 10_000, 3, 2);

        // Case 1: Seat 0 owns more regions at end of Round 2
        GameEngine moreRegions = GameEngine.withSpawns(limit2, List.of(
                new HexGrid.Coord(2, 2),
                new HexGrid.Coord(5, 5)
        ));
        moreRegions.startTurn(); // R1 S0
        moreRegions.executeAction(PlanAction.move(Direction.UP));
        moreRegions.executeAction(PlanAction.invest(20)); // Seat 0 now owns 2 regions
        moreRegions.executeAction(PlanAction.done());
        moreRegions.startTurn(); // R1 S1
        moreRegions.executeAction(PlanAction.done());
        moreRegions.startTurn(); // R2 S0
        moreRegions.executeAction(PlanAction.done());
        moreRegions.startTurn(); // R2 S1
        moreRegions.executeAction(PlanAction.done());
        TurnEvent end1 = moreRegions.startTurn();
        assertTrue(moreRegions.isGameOver());
        assertTrue(moreRegions.isEndedByTurnLimit());
        assertEquals(Optional.of(0), moreRegions.winnerSeat());
        assertEquals(TurnEvent.EventType.VICTORY, end1.type());

        // Case 2: Equal regions, Seat 1 has higher total assets (budget + deposits)
        GameEngine moreAssets = GameEngine.withSpawns(limit2, List.of(
                new HexGrid.Coord(2, 2),
                new HexGrid.Coord(5, 5)
        ));
        moreAssets.startTurn(); // R1 S0
        moreAssets.executeAction(PlanAction.move(Direction.UP)); // Seat 0 spends 1 budget
        moreAssets.executeAction(PlanAction.done());
        moreAssets.startTurn(); // R1 S1
        moreAssets.executeAction(PlanAction.done());
        moreAssets.startTurn(); // R2 S0
        moreAssets.executeAction(PlanAction.done());
        moreAssets.startTurn(); // R2 S1
        moreAssets.executeAction(PlanAction.done());
        moreAssets.startTurn();
        assertTrue(moreAssets.isGameOver());
        assertTrue(moreAssets.isEndedByTurnLimit());
        assertEquals(Optional.of(1), moreAssets.winnerSeat());

        // Case 3: Exact tie on regions, assets, and center deposit -> Draw
        GameEngine exactTie = GameEngine.withSpawns(limit2, List.of(
                new HexGrid.Coord(2, 2),
                new HexGrid.Coord(5, 5)
        ));
        exactTie.startTurn(); // R1 S0
        exactTie.executeAction(PlanAction.done());
        exactTie.startTurn(); // R1 S1
        exactTie.executeAction(PlanAction.done());
        exactTie.startTurn(); // R2 S0
        exactTie.executeAction(PlanAction.done());
        exactTie.startTurn(); // R2 S1
        exactTie.executeAction(PlanAction.done());
        TurnEvent drawEvent = exactTie.startTurn();
        assertTrue(exactTie.isGameOver());
        assertTrue(exactTie.isEndedByTurnLimit());
        assertEquals(Optional.empty(), exactTie.winnerSeat());
        assertEquals(TurnEvent.EventType.DONE, drawEvent.type());
    }

    @Test
    void skippedAndFailedActionsReportDetailedNumericReasons() {
        GameConfig config = new GameConfig(6, 6, 300, 1800, 50, 100, 100, 100, 5, true, 10_000);
        GameEngine engine = GameEngine.withSpawns(config, List.of(
                new HexGrid.Coord(2, 2),
                new HexGrid.Coord(5, 5)
        ));
        engine.startTurn();

        // Invest on center already at maxDeposit (100)
        GameEngine.ActionOutcome atMax = engine.executeAction(PlanAction.invest(10));
        assertTrue(atMax.event().message().contains("skipped"));
        assertTrue(atMax.event().message().contains("maxDeposit"));

        // Invest > budget
        GameEngine.ActionOutcome tooExpensive = engine.executeAction(PlanAction.invest(999));
        assertTrue(tooExpensive.event().message().contains("skipped"));
        assertTrue(tooExpensive.event().message().contains("insufficient budget"));

        // Collect > deposit
        GameEngine.ActionOutcome overCollect = engine.executeAction(PlanAction.collect(500));
        assertTrue(overCollect.event().message().contains("skipped"));
        assertTrue(overCollect.event().message().contains("deposit"));

        // Shoot > budget
        GameEngine.ActionOutcome overShoot = engine.executeAction(PlanAction.shoot(Direction.UP, 999));
        assertTrue(overShoot.event().message().contains("skipped"));
        assertTrue(overShoot.event().message().contains("have"));

        // Relocate on neutral tile fails with not owned
        engine.executeAction(PlanAction.move(Direction.UP));
        GameEngine.ActionOutcome badRelocate = engine.executeAction(PlanAction.relocate());
        assertTrue(badRelocate.turnEnded());
        assertTrue(badRelocate.event().message().contains("not owned"));
    }

    @Test
    void canmoveAndBuiltInCenterAndTurnVarsMatchEngineState() throws SyntaxError {
        GameConfig config = new GameConfig(6, 6, 300, 1800, 5000, 100, 100, 1_000_000, 5, true, 10_000);
        GameEngine engine = GameEngine.withSpawns(config, List.of(
                new HexGrid.Coord(0, 0),
                new HexGrid.Coord(1, 0)
        ));

        // Before startTurn(), realTurn is 0
        GameContext preStartCtx = engine.contextForSeat(0);
        assertEquals(0, preStartCtx.turn());
        assertEquals(0, preStartCtx.centerRow());
        assertEquals(0, preStartCtx.centerCol());
        assertEquals(0, preStartCtx.canMove(Direction.UP)); // off-grid
        assertEquals(0, preStartCtx.canMove(Direction.DOWN)); // owned by Seat 1 at (1, 0)
        assertEquals(1, preStartCtx.canMove(Direction.UP_RIGHT)); // neutral (0, 1)

        engine.startTurn(); // round 1, Seat 0
        GameContext turn1Ctx = engine.contextForSeat(0);
        assertEquals(1, turn1Ctx.turn());

        PlanProgram program = PlanParser.parse("""
                if (turn == 1 && !canmove up && !canmove down && canmove upright && centerrow == 0 && centercol == 0) then {
                  move upright
                  x = min(budget, max(10, abs(centerrow - currow) + 25))
                  invest x
                } else done
                """);
        PlanExecutor executor = program.newExecutor(new HashMap<>(), turn1Ctx);
        assertEquals(Optional.of(PlanAction.move(Direction.UP_RIGHT)), executor.nextAction());
        engine.executeAction(PlanAction.move(Direction.UP_RIGHT));
        assertEquals(Optional.of(PlanAction.invest(25)), executor.nextAction());
        engine.executeAction(PlanAction.invest(25));
        assertEquals(Optional.empty(), executor.nextAction());
        assertTrue(executor.runtimeError().isEmpty());

        // Center remains (0, 0) after crew moved to (0, 1)
        assertEquals(0, turn1Ctx.centerRow());
        assertEquals(0, turn1Ctx.centerCol());
        assertEquals(0, turn1Ctx.curRow());
        assertEquals(1, turn1Ctx.curCol());
        assertEquals(1, turn1Ctx.canMove(Direction.DOWN_LEFT)); // self-owned (0, 0)

        engine.executeAction(PlanAction.done());
        engine.startTurn(); // round 1, Seat 1
        engine.executeAction(PlanAction.done());
        engine.startTurn(); // round 2, Seat 0
        assertEquals(2, engine.contextForSeat(0).turn());
    }

    @Test
    void terrainAndFogConfigFieldsDefaultCorrectlyAndSurviveOverloadsAndRequestCopy() throws Exception {
        GameConfig defaults = GameConfig.defaults();
        assertTrue(defaults.enableTerrain());
        assertFalse(defaults.fogOfWar());

        GameConfig legacy11 = new GameConfig(8, 8, 30, 60, 5000, 100, 50, 100000, 5, true, 10000);
        assertFalse(legacy11.enableTerrain());
        assertFalse(legacy11.fogOfWar());
        assertEquals(0, legacy11.maxActionsPerTurn());
        assertEquals(0, legacy11.secondPlayerBudgetBonusPct());

        GameConfig legacy13 = new GameConfig(8, 8, 30, 60, 5000, 100, 50, 100000, 5, true, 10000, 4, 80);
        assertFalse(legacy13.enableTerrain());
        assertFalse(legacy13.fogOfWar());
        assertEquals(0, legacy13.maxActionsPerTurn());
        assertEquals(0, legacy13.secondPlayerBudgetBonusPct());

        GameConfig withTerrainAndFog = new GameConfig(8, 8, 30, 60, 5000, 100, 50, 100000, 5, false, 10000, 4, 80, true, true);
        assertTrue(withTerrainAndFog.enableTerrain());
        assertTrue(withTerrainAndFog.fogOfWar());
        assertEquals(0, withTerrainAndFog.maxActionsPerTurn());
        assertEquals(0, withTerrainAndFog.secondPlayerBudgetBonusPct());

        GameConfig withFullBalance = new GameConfig(
                12, 12, 180, 60, 2_000, 400, 80, 25_000, 3, false, 10_000, 7, 45, true, false, 45, 12, 15);
        com.hexscript.api.dto.CreateRoomRequest req = new com.hexscript.api.dto.CreateRoomRequest(
                com.hexscript.room.GameMode.ONE_PLAYER_BOT,
                "Tester",
                com.hexscript.bot.BotDifficulty.NORMAL,
                withFullBalance,
                true
        );
        GameConfig resolved = req.resolvedConfig();
        assertTrue(resolved.unlimitedTimers());
        assertTrue(resolved.enableTerrain());
        assertFalse(resolved.fogOfWar());
        assertEquals(45, resolved.territoryWinPercent());
        assertEquals(12, resolved.maxActionsPerTurn());
        assertEquals(15, resolved.secondPlayerBudgetBonusPct());

        // TWO_PLAYER_ONLINE enforces fogOfWar=true server-side both with explicit fogOfWar=false and null config
        com.hexscript.api.dto.CreateRoomRequest onlineExplicitFalse = new com.hexscript.api.dto.CreateRoomRequest(
                com.hexscript.room.GameMode.TWO_PLAYER_ONLINE,
                "Host",
                null,
                withFullBalance,
                false
        );
        GameConfig resolvedOnline = onlineExplicitFalse.resolvedConfig();
        assertTrue(resolvedOnline.fogOfWar());
        assertFalse(resolvedOnline.unlimitedTimers());
        assertEquals(12, resolvedOnline.maxActionsPerTurn());
        assertEquals(15, resolvedOnline.secondPlayerBudgetBonusPct());

        com.hexscript.api.dto.CreateRoomRequest onlineDefault = new com.hexscript.api.dto.CreateRoomRequest(
                com.hexscript.room.GameMode.TWO_PLAYER_ONLINE,
                "Host",
                null,
                null,
                false
        );
        GameConfig resolvedOnlineDefault = onlineDefault.resolvedConfig();
        assertTrue(resolvedOnlineDefault.fogOfWar());
        assertFalse(resolvedOnlineDefault.unlimitedTimers());
        assertEquals(10, resolvedOnlineDefault.maxActionsPerTurn());
        assertEquals(10, resolvedOnlineDefault.secondPlayerBudgetBonusPct());

        // Jackson JSON deserialization omitting terrain/fog/new fields resolves defaults cleanly
        tools.jackson.databind.ObjectMapper mapper = new tools.jackson.databind.ObjectMapper();
        GameConfig fromJson = mapper.readValue("""
                {
                  "rows": 8,
                  "cols": 8,
                  "initPlanSeconds": 30,
                  "planRevSeconds": 60,
                  "initBudget": 5000,
                  "initCenterDeposit": 100,
                  "revCost": 50,
                  "maxDeposit": 100000,
                  "interestPct": 5,
                  "unlimitedTimers": true,
                  "maxStatementsPerTurn": 10000
                }
                """, GameConfig.class);
        assertFalse(fromJson.enableTerrain());
        assertFalse(fromJson.fogOfWar());
        assertEquals(GameConfig.DEFAULT_MAX_ACTIONS_PER_TURN, fromJson.maxActionsPerTurn());
        assertEquals(GameConfig.DEFAULT_SECOND_PLAYER_BUDGET_BONUS_PCT, fromJson.secondPlayerBudgetBonusPct());
    }

    @Test
    void goldVeinDoublesRegionInterestRateWhileKeepingMaxDepositCap() {
        Region normal = new Region(0, 0, 10_000, 5);
        normal.claimOrAddDeposit(0, 200);
        Region gold = new Region(0, 1, 10_000, 5);
        gold.setTerrain(Terrain.GOLD_VEIN);
        gold.claimOrAddDeposit(0, 200);

        assertEquals(normal.interestRate(4) * 2.0, gold.interestRate(4), 1e-9);
        double added = gold.applyInterest(4);
        assertTrue(added > 0.0);
        assertTrue(gold.deposit() > 200.0);
    }

    @Test
    void territoryCountOwnedMatchesOwnedCoordsAcrossClaimClearDefeat() {
        GameConfig config = new GameConfig(6, 6, 300, 1800, 1000, 100, 100, 10_000, 5, true, 10_000);
        GameEngine engine = GameEngine.withSpawns(config, List.of(
                new HexGrid.Coord(2, 2),
                new HexGrid.Coord(5, 5)
        ));
        Territory territory = engine.territory();
        assertEquals(1, territory.countOwned(0));
        assertEquals(territory.ownedCoords(0).size(), territory.countOwned(0));

        engine.startTurn();
        engine.executeAction(PlanAction.move(Direction.UP));
        engine.executeAction(PlanAction.invest(50));
        assertEquals(2, territory.countOwned(0));
        assertEquals(territory.ownedCoords(0).size(), territory.countOwned(0));

        territory.clearRegionsOwnedBy(0);
        assertEquals(0, territory.countOwned(0));
        assertEquals(territory.ownedCoords(0).size(), territory.countOwned(0));
    }

    @Test
    void turnLimitWinnerUsesExactBudgetWithoutIntOverflow() {
        GameConfig config = new GameConfig(6, 6, 300, 1800, 100, 100, 100, 10_000_000, 5, true, 10_000, 1, 2, false, false, 0);
        GameEngine engine = GameEngine.withSpawns(config, List.of(
                new HexGrid.Coord(1, 1),
                new HexGrid.Coord(4, 4)
        ));
        engine.player(0).receive(3_000_000_000.0); // > Integer.MAX_VALUE
        engine.player(1).receive(2_500_000_000.0); // > Integer.MAX_VALUE, lower than seat 0
        // Advance through 2 real turns (4 half-turns), then trigger round-end check on 5th startTurn
        for (int i = 0; i < 4; i++) {
            engine.startTurn();
            engine.executeAction(PlanAction.done());
        }
        engine.startTurn();
        assertEquals(Optional.of(0), engine.winnerSeat());
    }

    @Test
    void rejectsZeroPlanTimersWhenTimersEnabled() {
        assertThrows(IllegalArgumentException.class, () ->
                new GameConfig(6, 6, 0, 60, 1000, 100, 50, 10_000, 5, false, 10_000));
        assertThrows(IllegalArgumentException.class, () ->
                new GameConfig(6, 6, 60, 0, 1000, 100, 50, 10_000, 5, false, 10_000));
        org.junit.jupiter.api.Assertions.assertDoesNotThrow(() ->
                new GameConfig(6, 6, 0, 0, 1000, 100, 50, 10_000, 5, true, 10_000));
    }

    @Test
    void investNearMaxDepositWithFractionalInterestDoesNotOverchargeAndOwnedCountsGrowDynamically() {
        GameConfig config = new GameConfig(6, 6, 300, 1800, 1000, 100, 50, 100, 5, true, 10_000);
        GameEngine engine = GameEngine.withSpawns(config, List.of(
                new HexGrid.Coord(2, 2),
                new HexGrid.Coord(5, 5)
        ));
        // Set fractional deposit 99.5 on (2, 2) where maxDeposit = 100 (remaining capacity < 1.0)
        engine.territory().regionAt(2, 2).withdraw(1); // 99.0
        engine.territory().regionAt(2, 2).claimOrAddDeposit(0, 0.5); // 99.5
        double dep = engine.territory().regionAt(2, 2).deposit();
        assertTrue(dep > 99.0 && dep < 100.0, "Expected fractional deposit between 99 and 100, got " + dep);

        engine.startTurn();
        int budgetBefore = engine.player(0).budget();
        engine.executeAction(PlanAction.invest(10));
        // Only the 1-unit action fee is spent; gap = floor(100 - 99.x) = 0 so no invest spend occurs
        assertEquals(budgetBefore - 1, engine.player(0).budget());

        // Territory ownedCounts grows safely for seat indices >= 4
        engine.territory().regionAt(0, 0).claimOrAddDeposit(5, 10);
        assertEquals(1, engine.territory().countOwned(5));
        engine.territory().clearRegionsOwnedBy(5);
        assertEquals(0, engine.territory().countOwned(5));
    }

    @Test
    void pickSpawnOn30x30WithMaxCornerDistanceSatisfiesMinSpawnDistanceQuickly() {
        int maxCornerDist = GameConfig.maxCornerDistance(30, 30);
        GameConfig config = new GameConfig(
                30, 30, 300, 1800, 10_000, 100, 100, 1_000_000, 5, true,
                10_000, maxCornerDist, 100, false, false, 0
        );
        long startNs = System.nanoTime();
        Random rng = new Random(42L);
        for (int i = 0; i < 20; i++) {
            GameEngine engine = new GameEngine(config, 2, rng);
            int dist = HexGrid.shortestDistance(
                    30, 30,
                    engine.player(0).centerRow(), engine.player(0).centerCol(),
                    engine.player(1).centerRow(), engine.player(1).centerCol()
            );
            assertTrue(dist >= maxCornerDist, "Expected dist >= " + maxCornerDist + " but got " + dist);
        }
        long elapsedMs = (System.nanoTime() - startNs) / 1_000_000L;
        assertTrue(elapsedMs < 1_000L, "30x30 max-distance spawns took too long: " + elapsedMs + "ms");
    }

    @Test
    void nonVisionChangingActionsPreserveCachedVisionSetInstance() {
        GameConfig fogConfig = new GameConfig(
                6, 6, 300, 1800, 10_000, 100, 50, 1_000_000, 5, true,
                10_000, 2, 100, false, true, 0
        );
        GameEngine engine = GameEngine.withSpawns(fogConfig, List.of(
                new HexGrid.Coord(2, 2),
                new HexGrid.Coord(5, 5)
        ));
        engine.startTurn();
        var initialVision = engine.cachedVisionSet(0);

        // INVEST on already-owned tile and non-depleting COLLECT preserve cached vision
        engine.executeAction(PlanAction.invest(10));
        org.junit.jupiter.api.Assertions.assertSame(initialVision, engine.cachedVisionSet(0));
        engine.executeAction(PlanAction.collect(5));
        org.junit.jupiter.api.Assertions.assertSame(initialVision, engine.cachedVisionSet(0));

        // MOVE onto unowned tile invalidates cached vision
        engine.executeAction(PlanAction.move(Direction.UP));
        org.junit.jupiter.api.Assertions.assertNotSame(initialVision, engine.cachedVisionSet(0));
    }

    @Test
    void symmetricTwoPlayerSpawnsAre180DegreeMirrorsRespectingMinSpawnDistance() {
        for (int[] dims : new int[][]{{10, 10}, {14, 14}, {14, 12}, {20, 18}}) {
            int rows = dims[0];
            int cols = dims[1];
            GameConfig config = new GameConfig(
                    rows, cols, 180, 60, 2_000, 400, 80, 25_000, 3, true,
                    10_000, null, 45, true, false, 55, 10, 10);
            for (int seed = 1; seed <= 25; seed++) {
                GameEngine engine = new GameEngine(config, 2, new Random(seed * 31L));
                HexGrid.Coord s0 = engine.player(0).centerCoord();
                HexGrid.Coord s1 = engine.player(1).centerCoord();
                assertEquals(rows - 1 - s0.row(), s1.row(), "Row mirror mismatch on " + rows + "x" + cols);
                assertEquals(cols - 1 - s0.col(), s1.col(), "Col mirror mismatch on " + rows + "x" + cols);
                assertNotEquals(s0, s1);
                int dist = HexGrid.shortestDistance(rows, cols, s0.row(), s0.col(), s1.row(), s1.col());
                assertTrue(dist >= config.minSpawnDistance(),
                        "Expected distance >= " + config.minSpawnDistance() + ", got " + dist);
            }
        }
    }

    @Test
    void secondPlayerBudgetBonusAppliesOnlyToSeat1InTwoPlayerMatches() {
        GameConfig withBonus = new GameConfig(
                10, 10, 180, 60, 2_000, 400, 80, 25_000, 3, true,
                10_000, 6, 45, false, false, 0, 10, 10);
        GameEngine twoPlayer = GameEngine.withSpawns(withBonus, List.of(
                new HexGrid.Coord(1, 1),
                new HexGrid.Coord(8, 8)
        ));
        assertEquals(2_000, twoPlayer.player(0).budget());
        assertEquals(2_200, twoPlayer.player(1).budget());

        // 0% bonus leaves both seats identical
        GameConfig zeroBonus = new GameConfig(
                10, 10, 180, 60, 2_000, 400, 80, 25_000, 3, true,
                10_000, 6, 45, false, false, 0, 10, 0);
        GameEngine equalEngine = GameEngine.withSpawns(zeroBonus, List.of(
                new HexGrid.Coord(1, 1),
                new HexGrid.Coord(8, 8)
        ));
        assertEquals(2_000, equalEngine.player(0).budget());
        assertEquals(2_000, equalEngine.player(1).budget());

        // 3-player game does not apply the 2P Seat 1 bonus
        GameEngine threePlayer = GameEngine.withSpawns(withBonus, List.of(
                new HexGrid.Coord(1, 1),
                new HexGrid.Coord(5, 5),
                new HexGrid.Coord(8, 8)
        ));
        assertEquals(2_000, threePlayer.player(0).budget());
        assertEquals(2_000, threePlayer.player(1).budget());
        assertEquals(2_000, threePlayer.player(2).budget());
    }

    @Test
    void maxActionsPerTurnCapsActionsCleanlyResetsEachTurnAndZeroIsUnlimited() {
        GameConfig cappedConfig = new GameConfig(
                8, 8, 180, 60, 2_000, 400, 80, 25_000, 3, true,
                10_000, 4, 45, false, false, 0, 3, 0);
        GameEngine engine = GameEngine.withSpawns(cappedConfig, List.of(
                new HexGrid.Coord(2, 2),
                new HexGrid.Coord(6, 6)
        ));
        engine.startTurn(); // Seat 0 Turn 1

        // 3 actions succeed
        assertFalse(engine.executeAction(PlanAction.invest(10)).turnEnded());
        assertFalse(engine.executeAction(PlanAction.move(Direction.UP)).turnEnded());
        assertFalse(engine.executeAction(PlanAction.invest(10)).turnEnded());

        int budgetAtCap = engine.player(0).budget();
        HexGrid.Coord crewAtCap = engine.player(0).crew().coord();

        // 4th non-DONE action hits the cap cleanly without charging fee or mutating state
        GameEngine.ActionOutcome capped = engine.executeAction(PlanAction.move(Direction.UP));
        assertTrue(capped.turnEnded());
        assertEquals(TurnEvent.EventType.DONE, capped.event().type());
        assertTrue(capped.event().ownerOnly());
        assertTrue(capped.event().message().contains("reached turn action limit (3)"));
        assertEquals(budgetAtCap, engine.player(0).budget());
        assertEquals(crewAtCap, engine.player(0).crew().coord());

        // Seat 1's turn resets the action counter; DONE does not consume an action
        engine.startTurn();
        assertFalse(engine.executeAction(PlanAction.invest(10)).turnEnded());
        assertFalse(engine.executeAction(PlanAction.invest(10)).turnEnded());
        assertFalse(engine.executeAction(PlanAction.invest(10)).turnEnded());
        GameEngine.ActionOutcome cleanDone = engine.executeAction(PlanAction.done());
        assertTrue(cleanDone.turnEnded());
        assertEquals("Seat 1 ended turn", cleanDone.event().message());

        // maxActionsPerTurn == 0 means unlimited actions per turn
        GameConfig unlimitedConfig = new GameConfig(
                8, 8, 180, 60, 2_000, 400, 80, 25_000, 3, true,
                10_000, 4, 45, false, false, 0, 0, 0);
        GameEngine unlimited = GameEngine.withSpawns(unlimitedConfig, List.of(
                new HexGrid.Coord(2, 2),
                new HexGrid.Coord(6, 6)
        ));
        unlimited.startTurn();
        for (int i = 0; i < 15; i++) {
            assertFalse(unlimited.executeAction(PlanAction.invest(1)).turnEnded());
        }
    }

    @Test
    void validatesTerritoryWinPercentActionsCapAndSecondPlayerBonusBounds() {
        // territoryWinPercent: 0 or 40..90
        org.junit.jupiter.api.Assertions.assertDoesNotThrow(() -> new GameConfig(
                10, 10, 180, 60, 2_000, 400, 80, 25_000, 3, true, 10_000, 6, 45, true, false, 0, 10, 10));
        org.junit.jupiter.api.Assertions.assertDoesNotThrow(() -> new GameConfig(
                10, 10, 180, 60, 2_000, 400, 80, 25_000, 3, true, 10_000, 6, 45, true, false, 40, 10, 10));
        org.junit.jupiter.api.Assertions.assertDoesNotThrow(() -> new GameConfig(
                10, 10, 180, 60, 2_000, 400, 80, 25_000, 3, true, 10_000, 6, 45, true, false, 90, 10, 10));
        assertThrows(IllegalArgumentException.class, () -> new GameConfig(
                10, 10, 180, 60, 2_000, 400, 80, 25_000, 3, true, 10_000, 6, 45, true, false, 39, 10, 10));
        assertThrows(IllegalArgumentException.class, () -> new GameConfig(
                10, 10, 180, 60, 2_000, 400, 80, 25_000, 3, true, 10_000, 6, 45, true, false, 91, 10, 10));

        // maxActionsPerTurn: 0..100
        org.junit.jupiter.api.Assertions.assertDoesNotThrow(() -> new GameConfig(
                10, 10, 180, 60, 2_000, 400, 80, 25_000, 3, true, 10_000, 6, 45, true, false, 55, 0, 10));
        org.junit.jupiter.api.Assertions.assertDoesNotThrow(() -> new GameConfig(
                10, 10, 180, 60, 2_000, 400, 80, 25_000, 3, true, 10_000, 6, 45, true, false, 55, 100, 10));
        assertThrows(IllegalArgumentException.class, () -> new GameConfig(
                10, 10, 180, 60, 2_000, 400, 80, 25_000, 3, true, 10_000, 6, 45, true, false, 55, -1, 10));
        assertThrows(IllegalArgumentException.class, () -> new GameConfig(
                10, 10, 180, 60, 2_000, 400, 80, 25_000, 3, true, 10_000, 6, 45, true, false, 55, 101, 10));

        // secondPlayerBudgetBonusPct: 0..50
        org.junit.jupiter.api.Assertions.assertDoesNotThrow(() -> new GameConfig(
                10, 10, 180, 60, 2_000, 400, 80, 25_000, 3, true, 10_000, 6, 45, true, false, 55, 10, 0));
        org.junit.jupiter.api.Assertions.assertDoesNotThrow(() -> new GameConfig(
                10, 10, 180, 60, 2_000, 400, 80, 25_000, 3, true, 10_000, 6, 45, true, false, 55, 10, 50));
        assertThrows(IllegalArgumentException.class, () -> new GameConfig(
                10, 10, 180, 60, 2_000, 400, 80, 25_000, 3, true, 10_000, 6, 45, true, false, 55, 10, -1));
        assertThrows(IllegalArgumentException.class, () -> new GameConfig(
                10, 10, 180, 60, 2_000, 400, 80, 25_000, 3, true, 10_000, 6, 45, true, false, 55, 10, 51));
    }
}
