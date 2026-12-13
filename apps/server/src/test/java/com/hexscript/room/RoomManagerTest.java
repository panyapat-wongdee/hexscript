package com.hexscript.room;

import com.hexscript.api.dto.CreateRoomRequest;
import com.hexscript.api.dto.CreateRoomResponse;
import com.hexscript.api.dto.JoinRoomRequest;
import com.hexscript.api.dto.JoinRoomResponse;
import com.hexscript.api.dto.RoomBrowserResponse;
import com.hexscript.bot.BotDifficulty;
import com.hexscript.engine.GameConfig;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.HashSet;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RoomManagerTest {

    private static final class MutableClock extends Clock {
        private final AtomicLong millis;

        MutableClock(long initialMillis) {
            this.millis = new AtomicLong(initialMillis);
        }

        void advanceMillis(long delta) {
            millis.addAndGet(delta);
        }

        @Override
        public ZoneOffset getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(java.time.ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return Instant.ofEpochMilli(millis.get());
        }

        @Override
        public long millis() {
            return millis.get();
        }
    }

    @Test
    void createConcurrentRoomsProducesUniqueSixCharCodesAndSeatTokens() {
        MutableClock clock = new MutableClock(1_000_000L);
        RoomManager manager = new RoomManager(clock, 64);

        Set<String> roomIds = new HashSet<>();
        Set<String> tokens = new HashSet<>();

        for (int i = 0; i < 20; i++) {
            GameMode mode = (i % 2 == 0) ? GameMode.ONE_PLAYER_BOT : GameMode.TWO_PLAYER_ONLINE;
            CreateRoomResponse created = manager.createRoom(new CreateRoomRequest(
                    mode,
                    "Player-" + i,
                    BotDifficulty.NORMAL,
                    GameConfig.defaults(),
                    true
            ));
            assertNotNull(created.roomId());
            assertTrue(created.roomId().matches("^[A-Z0-9]{6}$"),
                    () -> "Expected 6-char uppercase alphanumeric roomId, got: " + created.roomId());
            assertNotNull(created.seatToken());
            assertTrue(created.seatToken().length() >= 20, "Seat token should have cryptographic length");
            assertEquals(0, created.seatIndex());
            assertEquals(mode, created.mode());
            assertEquals(mode == GameMode.ONE_PLAYER_BOT ? TurnPhase.INIT_PLANNING : TurnPhase.LOBBY, created.phase());

            assertTrue(roomIds.add(created.roomId()));
            assertTrue(tokens.add(created.seatToken()));
        }

        assertEquals(20, manager.activeSessions().size());
    }

    @Test
    void joinRoomLifecycleAndValidationRules() {
        MutableClock clock = new MutableClock(10_000L);
        RoomManager manager = new RoomManager(clock);

        CreateRoomResponse onlineRoom = manager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE,
                "Alice",
                null,
                GameConfig.defaults(),
                true
        ));
        CreateRoomResponse botRoom = manager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT,
                "Solo",
                BotDifficulty.HARD,
                GameConfig.defaults(),
                true
        ));

        JoinRoomResponse joined = manager.joinRoom(onlineRoom.roomId(), new JoinRoomRequest("Bob"));
        assertEquals(onlineRoom.roomId(), joined.roomId());
        assertEquals(1, joined.seatIndex());
        assertEquals(GameMode.TWO_PLAYER_ONLINE, joined.mode());
        assertEquals(TurnPhase.INIT_PLANNING, joined.phase());
        assertNotNull(joined.seatToken());
        assertNotEquals(onlineRoom.seatToken(), joined.seatToken());

        // 3rd join rejected
        assertThrows(RoomJoinException.class, () -> manager.joinRoom(onlineRoom.roomId(), "Charlie"));

        // Joining 1P_BOT room rejected
        assertThrows(RoomJoinException.class, () -> manager.joinRoom(botRoom.roomId(), "Intruder"));

        // Unknown room rejected
        assertThrows(RoomNotFoundException.class, () -> manager.joinRoom("ZZZZZZ", "Bob"));
    }

    @Test
    void seatAuthorizationAndResolutionEnforcesRoomIsolation() {
        MutableClock clock = new MutableClock(10_000L);
        RoomManager manager = new RoomManager(clock);

        CreateRoomResponse roomA = manager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "Alice", null, GameConfig.defaults(), true));
        JoinRoomResponse roomASeat1 = manager.joinRoom(roomA.roomId(), "Bob");
        CreateRoomResponse roomB = manager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Eve", BotDifficulty.EASY, GameConfig.defaults(), true));

        Optional<SeatPrincipal> p0 = manager.resolveSeat(roomA.seatToken());
        assertTrue(p0.isPresent());
        assertEquals(roomA.roomId(), p0.get().roomId());
        assertEquals(0, p0.get().seatIndex());
        assertEquals(roomA.seatToken(), p0.get().getName());

        Optional<SeatPrincipal> p1 = manager.resolveSeat(roomASeat1.seatToken());
        assertTrue(p1.isPresent());
        assertEquals(1, p1.get().seatIndex());

        assertTrue(manager.resolveSeat("invalid-token").isEmpty());
        assertTrue(manager.resolveSeat(null).isEmpty());
        assertTrue(manager.resolveSeat("  ").isEmpty());

        RoomManager.AuthorizedSession authA0 = manager.getAuthorizedSession(roomA.roomId(), roomA.seatToken());
        assertEquals(0, authA0.principal().seatIndex());
        assertEquals(roomA.roomId(), authA0.session().roomId());

        RoomManager.AuthorizedSession authA1 = manager.getAuthorizedSession(roomA.roomId(), roomASeat1.seatToken());
        assertEquals(1, authA1.principal().seatIndex());

        // Invalid token -> 403
        assertThrows(RoomAccessDeniedException.class,
                () -> manager.getAuthorizedSession(roomA.roomId(), "bad-token"));
        assertThrows(RoomAccessDeniedException.class,
                () -> manager.getAuthorizedSession(roomA.roomId(), null));

        // Cross-room valid token -> 403
        assertThrows(RoomAccessDeniedException.class,
                () -> manager.getAuthorizedSession(roomA.roomId(), roomB.seatToken()));

        // Unknown room -> 404
        assertThrows(RoomNotFoundException.class,
                () -> manager.getAuthorizedSession("NOPE99", roomA.seatToken()));
    }

    @Test
    void evictIdleRoomsRemovesStaleRoomsAndInvalidatesTheirSeatTokens() {
        MutableClock clock = new MutableClock(1_000L);
        RoomManager manager = new RoomManager(clock);

        CreateRoomResponse stale = manager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "Stale0", null, GameConfig.defaults(), true));
        JoinRoomResponse staleSeat1 = manager.joinRoom(stale.roomId(), "Stale1");

        clock.advanceMillis(5_000L); // t = 6000
        CreateRoomResponse fresh = manager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Fresh0", BotDifficulty.NORMAL, GameConfig.defaults(), true));

        int evicted = manager.evictIdleRooms(3_000L);
        assertEquals(1, evicted);
        assertEquals(1, manager.activeSessions().size());
        assertTrue(manager.findSession(stale.roomId()).isEmpty());
        assertTrue(manager.findSession(fresh.roomId()).isPresent());

        // Seat tokens belonging to evicted room are invalidated
        assertTrue(manager.resolveSeat(stale.seatToken()).isEmpty());
        assertTrue(manager.resolveSeat(staleSeat1.seatToken()).isEmpty());
        assertFalse(manager.resolveSeat(fresh.seatToken()).isEmpty());

        assertThrows(RoomNotFoundException.class,
                () -> manager.getAuthorizedSession(stale.roomId(), stale.seatToken()));
    }

    @Test
    void concurrentRoomCreationAndJoinsAreIsolatedAndThreadSafe() throws Exception {
        MutableClock clock = new MutableClock(5_000L);
        RoomManager manager = new RoomManager(clock, 64);
        ExecutorService pool = Executors.newFixedThreadPool(8);
        Set<String> roomIds = ConcurrentHashMap.newKeySet();
        Set<String> tokens = ConcurrentHashMap.newKeySet();

        try {
            java.util.List<Callable<Void>> tasks = new java.util.ArrayList<>();
            for (int i = 0; i < 24; i++) {
                final int idx = i;
                tasks.add(() -> {
                    CreateRoomResponse room = manager.createRoom(new CreateRoomRequest(
                            GameMode.TWO_PLAYER_ONLINE, "Host-" + idx, null, GameConfig.defaults(), true));
                    assertTrue(roomIds.add(room.roomId()));
                    assertTrue(tokens.add(room.seatToken()));
                    JoinRoomResponse joined = manager.joinRoom(room.roomId(), "Guest-" + idx);
                    assertTrue(tokens.add(joined.seatToken()));
                    return null;
                });
            }
            for (Future<Void> future : pool.invokeAll(tasks)) {
                future.get();
            }
        } finally {
            pool.shutdown();
        }

        assertEquals(24, manager.activeSessions().size());
        assertEquals(24, roomIds.size());
        assertEquals(48, tokens.size());
    }

    @Test
    void joinRoomOnAlreadyEvictedRoomThrowsRoomNotFoundAndLeavesZeroOrphanedTokens() {
        MutableClock clock = new MutableClock(1_000L);
        RoomManager manager = new RoomManager(clock);

        CreateRoomResponse room = manager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "Alice", null, GameConfig.defaults(), true));
        assertEquals(1, manager.seatTokenCount());

        assertEquals(1, manager.evictIdleRooms(2_000L));
        assertTrue(manager.activeSessions().isEmpty());
        assertEquals(0, manager.seatTokenCount());

        assertThrows(RoomNotFoundException.class, () -> manager.joinRoom(room.roomId(), "Bob"));
        assertTrue(manager.activeSessions().isEmpty());
        assertEquals(0, manager.seatTokenCount());
    }

    @Test
    void concurrentJoinAndEvictIdleRoomsNeverReturnsTokenForEvictedRoomOrLeaksTokens() throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            for (int round = 0; round < 50; round++) {
                MutableClock clock = new MutableClock(1_000L);
                RoomManager manager = new RoomManager(clock);
                CreateRoomResponse room = manager.createRoom(new CreateRoomRequest(
                        GameMode.TWO_PLAYER_ONLINE, "Alice", null, GameConfig.defaults(), true));

                // Advance wall clock beyond eviction cutoff while session lastActivity remains 1_000L
                clock.advanceMillis(9_000L); // clock = 10_000L, cutoff = 5_000L
                CyclicBarrier barrier = new CyclicBarrier(2);

                Future<JoinRoomResponse> joinFuture = pool.submit(() -> {
                    barrier.await();
                    try {
                        return manager.joinRoom(room.roomId(), "Bob");
                    } catch (RoomNotFoundException notFound) {
                        return null;
                    }
                });
                Future<Integer> evictFuture = pool.submit(() -> {
                    barrier.await();
                    return manager.evictIdleRooms(5_000L);
                });

                JoinRoomResponse joined = joinFuture.get();
                int evicted = evictFuture.get();

                if (joined == null) {
                    assertEquals(1, evicted);
                    assertTrue(manager.findSession(room.roomId()).isEmpty());
                    assertTrue(manager.resolveSeat(room.seatToken()).isEmpty());
                    assertEquals(0, manager.seatTokenCount());
                } else if (evicted == 1) {
                    // Guest join does not reset owner's idle timestamp, so concurrent eviction still cleans up both tokens
                    assertTrue(manager.findSession(room.roomId()).isEmpty());
                    assertTrue(manager.resolveSeat(room.seatToken()).isEmpty());
                    assertTrue(manager.resolveSeat(joined.seatToken()).isEmpty());
                    assertEquals(0, manager.seatTokenCount());
                } else {
                    assertEquals(0, evicted);
                    assertTrue(manager.findSession(room.roomId()).isPresent());
                    assertTrue(manager.resolveSeat(room.seatToken()).isPresent());
                    assertTrue(manager.resolveSeat(joined.seatToken()).isPresent());
                    assertEquals(2, manager.seatTokenCount());

                    assertEquals(1, manager.evictIdleRooms(Long.MAX_VALUE));
                    assertEquals(0, manager.seatTokenCount());
                }
            }
        } finally {
            pool.shutdown();
        }
    }

    @Test
    void enforcesDefaultThreeRoomCapAutoEvictsExpiredRoomsListsSortedSummariesAndClosesRooms() {
        MutableClock clock = new MutableClock(1_000L);
        RoomManager manager = new RoomManager(clock);
        assertEquals(RoomManager.DEFAULT_MAX_ACTIVE_ROOMS, manager.maxActiveRooms());

        CreateRoomResponse r1 = manager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "BotHost", BotDifficulty.NORMAL, GameConfig.defaults(), true));
        clock.advanceMillis(100L);
        CreateRoomResponse r2 = manager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "WaitHost", null, GameConfig.defaults(), true));
        clock.advanceMillis(100L);
        CreateRoomResponse r3 = manager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "ActiveHost", null, GameConfig.defaults(), true));
        manager.joinRoom(r3.roomId(), "ActiveGuest");
        clock.advanceMillis(100L);
        manager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "BotHost2", BotDifficulty.NORMAL, GameConfig.defaults(), true));
        clock.advanceMillis(100L);
        manager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "BotHost3", BotDifficulty.NORMAL, GameConfig.defaults(), true));

        assertThrows(RoomCapacityException.class, () -> manager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Overflow", BotDifficulty.EASY, GameConfig.defaults(), true)));

        // listRoomSummaries sorts waiting LOBBY first, then active matches, then GAME_OVER
        RoomBrowserResponse browser = manager.listRoomSummaries();
        assertEquals(5, browser.activeCount());
        assertEquals(5, browser.maxRooms());
        assertEquals(r2.roomId(), browser.rooms().get(0).roomId());
        assertEquals(TurnPhase.LOBBY, browser.rooms().get(0).phase());

        // Close room r1 manually -> invalidates token and frees slot
        assertThrows(RoomAccessDeniedException.class, () -> manager.closeRoom(r1.roomId(), r2.seatToken()));
        manager.closeRoom(r1.roomId(), r1.seatToken());
        assertTrue(manager.findSession(r1.roomId()).isEmpty());
        assertTrue(manager.resolveSeat(r1.seatToken()).isEmpty());

        CreateRoomResponse r4 = manager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Replacement", BotDifficulty.HARD, GameConfig.defaults(), true));
        assertEquals(5, manager.activeSessions().size());

        // Advancing clock past 10m idle lets createRoom auto-evict expired slots immediately even between scheduler ticks
        clock.advanceMillis(600_000L);
        CreateRoomResponse r5 = manager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "FreshHost", null, GameConfig.defaults(), true));
        assertTrue(manager.findSession(r5.roomId()).isPresent());
        assertEquals(1, manager.activeSessions().size());
        assertTrue(manager.findSession(r4.roomId()).isEmpty());
    }

    @Test
    void onlyRoomOwnerCanCloseRoomAndGuestActivityDoesNotResetOwnerIdleTimer() {
        MutableClock clock = new MutableClock(10_000L);
        RoomManager manager = new RoomManager(clock);

        CreateRoomResponse room = manager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "Owner", null, GameConfig.defaults(), true));
        clock.advanceMillis(300_000L); // +5 min
        JoinRoomResponse guest = manager.joinRoom(room.roomId(), "Guest");

        // Guest (seat 1) cannot close the room
        assertThrows(RoomAccessDeniedException.class, () -> manager.closeRoom(room.roomId(), guest.seatToken()));
        assertTrue(manager.findSession(room.roomId()).isPresent());

        // Guest submits plan at +8 min -> does NOT reset owner's 10m idle timer
        clock.advanceMillis(180_000L); // +8 min total since owner created room
        GameSession session = manager.findSession(room.roomId()).orElseThrow();
        session.submitPlan(1, "done", clock.millis());
        assertEquals(10_000L, session.ownerLastActivityEpochMs());

        // Advancing another 2 min (10 min total since owner's last action) evicts the room
        clock.advanceMillis(120_000L);
        assertEquals(1, manager.evictExpiredRooms(clock.millis()));
        assertTrue(manager.findSession(room.roomId()).isEmpty());
    }

    @Test
    void ownerActionResetsIdleEvictionTimer() {
        MutableClock clock = new MutableClock(10_000L);
        RoomManager manager = new RoomManager(clock);

        CreateRoomResponse room = manager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "Owner", null, GameConfig.defaults(), true));
        manager.joinRoom(room.roomId(), "Guest");

        clock.advanceMillis(540_000L); // +9 min
        GameSession session = manager.findSession(room.roomId()).orElseThrow();
        session.submitPlan(0, "done", clock.millis());
        assertEquals(550_000L, session.ownerLastActivityEpochMs());

        // +5 min more (14 min since creation, but only 5 min since owner's action) -> still alive
        clock.advanceMillis(300_000L);
        assertEquals(0, manager.evictExpiredRooms(clock.millis()));
        assertTrue(manager.findSession(room.roomId()).isPresent());

        // Owner can close the room
        manager.closeRoom(room.roomId(), room.seatToken());
        assertTrue(manager.findSession(room.roomId()).isEmpty());
    }

    @Test
    void spectatorJoiningCapLeaveAndRoomCloseTokenCleanupAreEnforced() {
        MutableClock clock = new MutableClock(10_000L);
        RoomManager manager = new RoomManager(clock);

        CreateRoomResponse private2p = manager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "HostPrivate", null, GameConfig.defaults(), true));
        assertThrows(RoomAccessDeniedException.class,
                () -> manager.spectateRoom(private2p.roomId(), "Spy"));

        CreateRoomResponse public2p = manager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "HostPublic", null, GameConfig.defaults(), true, true));
        manager.joinRoom(public2p.roomId(), "Guest");

        java.util.List<String> specTokens = new java.util.ArrayList<>();
        for (int i = 0; i < 3; i++) {
            var spec = manager.spectateRoom(public2p.roomId(), "Watcher-" + i);
            assertEquals(SeatPrincipal.SPECTATOR_SEAT, spec.seatIndex());
            assertEquals(public2p.roomId(), spec.roomId());
            specTokens.add(spec.spectatorToken());
        }
        assertThrows(RoomJoinException.class, () -> manager.spectateRoom(public2p.roomId(), "Overflow"));
        assertEquals(3, manager.findSession(public2p.roomId()).orElseThrow().summaryView().spectatorCount());

        // Spectator leaving decrements count and removes only its token
        manager.leaveSpectate(public2p.roomId(), specTokens.get(0));
        assertTrue(manager.resolveSeat(specTokens.get(0)).isEmpty());
        assertEquals(2, manager.findSession(public2p.roomId()).orElseThrow().summaryView().spectatorCount());

        // Spectator cannot close or rematch or bot-fill
        assertThrows(RoomAccessDeniedException.class, () -> manager.closeRoom(public2p.roomId(), specTokens.get(1)));
        assertThrows(RoomAccessDeniedException.class, () -> manager.rematchRoom(public2p.roomId(), specTokens.get(1)));

        // Closing room cleans up remaining spectator tokens too
        manager.closeRoom(public2p.roomId(), public2p.seatToken());
        for (String tok : specTokens) {
            assertTrue(manager.resolveSeat(tok).isEmpty());
        }
    }

    @Test
    void spectatorDisconnectGraceIs10SecondsAndExplicitLeaveIsImmediate() {
        MutableClock clock = new MutableClock(10_000L);
        RoomManager manager = new RoomManager(clock);

        CreateRoomResponse room = manager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "Host", null, GameConfig.defaults(), true, true));
        var spec = manager.spectateRoom(room.roomId(), "Watcher");
        SeatPrincipal specPrincipal = new SeatPrincipal(room.roomId(), SeatPrincipal.SPECTATOR_SEAT, spec.spectatorToken());

        manager.onPrincipalConnected(specPrincipal, clock.millis());
        clock.advanceMillis(1_000L);
        manager.onPrincipalDisconnected(specPrincipal, clock.millis());

        GameSession session = manager.findSession(room.roomId()).orElseThrow();
        clock.advanceMillis(9_999L);
        assertFalse(manager.processRoomPresence(session, clock.millis()));
        assertEquals(1, session.summaryView().spectatorCount());
        assertTrue(manager.resolveSeat(spec.spectatorToken()).isPresent());

        clock.advanceMillis(1L);
        assertTrue(manager.processRoomPresence(session, clock.millis()));
        assertEquals(0, session.summaryView().spectatorCount());
        assertTrue(manager.resolveSeat(spec.spectatorToken()).isEmpty());

        // Explicit leave removes immediately (0s)
        var spec2 = manager.spectateRoom(room.roomId(), "Watcher2");
        manager.leaveSpectate(room.roomId(), spec2.spectatorToken());
        assertEquals(0, session.summaryView().spectatorCount());
        assertTrue(manager.resolveSeat(spec2.spectatorToken()).isEmpty());
    }

    @Test
    void abandonedRoomEvictsAfter60SecondsWhenAllHumansDisconnectAndPreservesRestOnlyIdleTtl() {
        MutableClock clock = new MutableClock(10_000L);
        RoomManager manager = new RoomManager(clock);

        CreateRoomResponse room = manager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Alice", BotDifficulty.NORMAL, GameConfig.defaults(), true));
        GameSession session = manager.findSession(room.roomId()).orElseThrow();

        // Freshly created REST room starts connected == true -> 10m idle TTL still holds
        assertTrue(session.seat(0).isConnected());
        assertNull(session.evictionDeadlineEpochMs(600_000L, 60_000L));

        SeatPrincipal hostPrincipal = new SeatPrincipal(room.roomId(), 0, room.seatToken());
        manager.onPrincipalConnected(hostPrincipal, clock.millis());
        clock.advanceMillis(1_000L);
        manager.onPrincipalDisconnected(hostPrincipal, clock.millis());

        assertEquals(clock.millis() + 60_000L, session.evictionDeadlineEpochMs(600_000L, 60_000L));
        assertEquals("ABANDONED", session.evictionReason(600_000L, 60_000L));

        clock.advanceMillis(59_999L);
        assertEquals(0, manager.evictExpiredRooms(clock.millis()));

        clock.advanceMillis(1L);
        assertEquals(1, manager.evictExpiredRooms(clock.millis()));
        assertTrue(manager.findSession(room.roomId()).isEmpty());
    }

    @Test
    void seat1CanCloseRoomAfterContinueVsBot() {
        MutableClock clock = new MutableClock(10_000L);
        RoomManager manager = new RoomManager(clock);

        CreateRoomResponse created = manager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "Alice", null, GameConfig.defaults(true), true, false));
        JoinRoomResponse joined = manager.joinRoom(created.roomId(), "Bob");
        GameSession session = manager.findSession(created.roomId()).orElseThrow();
        session.submitPlan(0, "done", clock.millis());
        session.submitPlan(1, "done", clock.millis());

        manager.onPrincipalDisconnected(new SeatPrincipal(created.roomId(), 0, created.seatToken()), clock.millis());
        clock.advanceMillis(60_000L);
        manager.processRoomPresence(session, clock.millis());
        manager.continueVsBot(created.roomId(), joined.seatToken(), BotDifficulty.NORMAL);

        manager.closeRoom(created.roomId(), joined.seatToken());
        assertTrue(manager.findSession(created.roomId()).isEmpty());
    }

    @Test
    void listRoomSummariesEvictsExpiredRoomsLazilyBeforeReturning() {
        MutableClock clock = new MutableClock(10_000L);
        RoomManager manager = new RoomManager(clock);

        CreateRoomResponse room = manager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Alice", BotDifficulty.EASY, GameConfig.defaults(), true));
        assertEquals(1, manager.listRoomSummaries().activeCount());

        clock.advanceMillis(600_000L);
        var browser = manager.listRoomSummaries();
        assertEquals(0, browser.activeCount());
        assertTrue(browser.rooms().isEmpty());
        assertTrue(manager.findSession(room.roomId()).isEmpty());
    }

    @Test
    void activeAutoPlayMatchNotEvictedWhenSeat1IsActive() {
        MutableClock clock = new MutableClock(10_000L);
        RoomManager manager = new RoomManager(clock);

        CreateRoomResponse created = manager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "Alice", null, GameConfig.defaults(), true, false));
        JoinRoomResponse joined = manager.joinRoom(created.roomId(), "Bob");
        GameSession session = manager.findSession(created.roomId()).orElseThrow();

        session.submitPlan(0, "done", clock.millis());
        session.setAutoPlay(0, true, clock.millis());

        // Seat 1 submits 5 minutes later; Seat 0 has not manually acted for > 10 minutes
        clock.advanceMillis(400_000L);
        session.submitPlan(1, "done", clock.millis());
        clock.advanceMillis(250_000L); // ownerLastActivityEpochMs is 650s old (>600s), lastActivityEpochMs is 250s old

        assertEquals(0, manager.evictExpiredRooms(clock.millis()));
        assertTrue(manager.findSession(created.roomId()).isPresent());
        assertNotNull(joined.seatToken());
    }

    @Test
    void closeRoomAndEvictRoomsBroadcastPushErrorToAllViewers() {
        MutableClock clock = new MutableClock(10_000L);
        RoomManager manager = new RoomManager(clock);
        RoomBroadcaster broadcaster = org.mockito.Mockito.mock(RoomBroadcaster.class);
        manager.setRoomBroadcaster(broadcaster);

        CreateRoomResponse created = manager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "Alice", null, GameConfig.defaults(), true, false));
        GameSession session = manager.findSession(created.roomId()).orElseThrow();

        manager.closeRoom(created.roomId(), created.seatToken());
        org.mockito.Mockito.verify(broadcaster).broadcastRoomClosed(
                org.mockito.ArgumentMatchers.eq(session),
                org.mockito.ArgumentMatchers.eq("ROOM_CLOSED"),
                org.mockito.ArgumentMatchers.anyString()
        );

        CreateRoomResponse room2 = manager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Alice", BotDifficulty.EASY, GameConfig.defaults(), true));
        GameSession session2 = manager.findSession(room2.roomId()).orElseThrow();
        clock.advanceMillis(600_000L);
        assertEquals(1, manager.evictExpiredRooms(clock.millis()));
        org.mockito.Mockito.verify(broadcaster).broadcastRoomClosed(
                org.mockito.ArgumentMatchers.eq(session2),
                org.mockito.ArgumentMatchers.eq("ROOM_EXPIRED"),
                org.mockito.ArgumentMatchers.anyString()
        );
    }

    @Test
    void quickPlaySkipsExpiredLobbyAndFallsBackWhenCandidateIsAlreadyFull() {
        MutableClock clock = new MutableClock(10_000L);
        RoomManager manager = new RoomManager(clock, 10);

        CreateRoomResponse stale = manager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "StaleHost", null, GameConfig.defaults(), true));
        clock.advanceMillis(600_000L);

        // Quick play should evict the expired lobby and create a fresh room instead of joining the stale one.
        JoinRoomResponse joinedFresh = manager.quickPlay("QuickOne");
        assertEquals(0, joinedFresh.seatIndex());
        assertNotEquals(stale.roomId(), joinedFresh.roomId());
        var quickSession = manager.findSession(joinedFresh.roomId()).orElseThrow();
        var quickView = quickSession.viewForSeat(0);
        assertFalse(quickView.config().unlimitedTimers());
        assertEquals(180, quickView.config().initPlanSeconds());
        assertEquals(60, quickView.config().planRevSeconds());
        assertTrue(Boolean.TRUE.equals(quickView.config().fogOfWar()));
        assertTrue(Boolean.TRUE.equals(quickView.config().enableTerrain()));
        assertEquals(55, quickView.config().territoryWinPercent());
        assertEquals(10, quickView.config().maxActionsPerTurn());
        assertEquals(10, quickView.config().secondPlayerBudgetBonusPct());
        assertFalse(quickView.allowSpectators());
        assertThrows(RoomAccessDeniedException.class, () -> manager.spectateRoom(joinedFresh.roomId(), "Ghost"));

        // Second quickPlay joins QuickOne's room cleanly.
        JoinRoomResponse joinedSecond = manager.quickPlay("QuickTwo");
        assertEquals(joinedFresh.roomId(), joinedSecond.roomId());
        assertEquals(1, joinedSecond.seatIndex());
    }

    @Test
    void listRoomSummariesReportsIdleEvictionWithinTwoMinutesAndEnforcesConfigUpperBounds() {
        MutableClock clock = new MutableClock(10_000L);
        RoomManager manager = new RoomManager(clock, 10, 600_000L, 60_000L);

        CreateRoomResponse created = manager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Alice\u0000\u0007", BotDifficulty.EASY, GameConfig.defaults(), true));
        assertEquals("Alice", manager.findSession(created.roomId()).orElseThrow().seat(0).displayName());
        manager.onPrincipalConnected(new SeatPrincipal(created.roomId(), 0, created.seatToken()), 10_500L);

        // Advance to 9m (1m left before 10m idle TTL -> < 120s threshold)
        clock.advanceMillis(540_000L);
        var summary = manager.listRoomSummaries().rooms().stream()
                .filter(r -> r.roomId().equals(created.roomId()))
                .findFirst()
                .orElseThrow();
        assertEquals("IDLE", summary.evictionReason());
        assertEquals(610_000L, summary.evictionDeadlineEpochMs());

        assertThrows(IllegalArgumentException.class, () -> new GameConfig(
                10, 10, 30, 60, 2_000_000, 100, 100, 1_000_000, 5, true, 10_000));
    }

    @Test
    void quickPlayDoesNotJoinCustomNonQuickPlayLobby() {
        MutableClock clock = new MutableClock(10_000L);
        RoomManager manager = new RoomManager(clock, 10, 600_000L, 60_000L);

        // Custom 2P room with allowSpectators=false and fogOfWar=false should NOT be hijacked by quickPlay
        GameConfig customCfg = new GameConfig(6, 6, 30, 60, 1000, 100, 50, 10_000, 5, true, 10_000, 2, 50, false, false, 0);
        CreateRoomResponse custom = manager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "CustomHost", null, customCfg, false));

        JoinRoomResponse qp1 = manager.quickPlay("QP1");
        assertNotEquals(custom.roomId(), qp1.roomId());
        assertEquals(0, qp1.seatIndex());

        JoinRoomResponse qp2 = manager.quickPlay("QP2");
        assertEquals(qp1.roomId(), qp2.roomId());
        assertEquals(1, qp2.seatIndex());
    }

    @Test
    void concurrentQuickPlayAndCreateRoomRespectCapacityAndNoDoubleJoin() throws Exception {
        MutableClock clock = new MutableClock(10_000L);
        RoomManager manager = new RoomManager(clock, 8, 600_000L, 60_000L);
        int threads = 8;
        java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newFixedThreadPool(threads);
        java.util.List<java.util.concurrent.Future<JoinRoomResponse>> futures = new java.util.ArrayList<>();
        for (int i = 0; i < threads; i++) {
            final int idx = i;
            futures.add(pool.submit(() -> manager.quickPlay("Player" + idx)));
        }
        java.util.Map<String, Integer> seatCounts = new java.util.HashMap<>();
        for (var f : futures) {
            JoinRoomResponse res = f.get();
            seatCounts.merge(res.roomId(), 1, Integer::sum);
        }
        pool.shutdown();
        for (int count : seatCounts.values()) {
            assertTrue(count >= 1 && count <= 2);
        }
    }

    @Test
    void twoConcurrentQuickPlayCallersDeterministicallyPairIntoOneRoom() throws Exception {
        MutableClock clock = new MutableClock(10_000L);
        RoomManager manager = new RoomManager(clock, 3, 600_000L, 60_000L);
        java.util.concurrent.CountDownLatch startGate = new java.util.concurrent.CountDownLatch(1);
        java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newFixedThreadPool(2);
        var f1 = pool.submit(() -> {
            startGate.await();
            return manager.quickPlay("QuickA");
        });
        var f2 = pool.submit(() -> {
            startGate.await();
            return manager.quickPlay("QuickB");
        });
        startGate.countDown();
        JoinRoomResponse r1 = f1.get();
        JoinRoomResponse r2 = f2.get();
        pool.shutdown();

        assertEquals(r1.roomId(), r2.roomId());
        assertEquals(1, manager.activeSessions().size());
        assertEquals(1, r1.seatIndex() + r2.seatIndex());
    }

    @Test
    void joinRoomRejectsAndEvictsExpiredAbandonedLobbyImmediately() {
        MutableClock clock = new MutableClock(10_000L);
        RoomManager manager = new RoomManager(clock);
        CreateRoomResponse room = manager.createRoom(new CreateRoomRequest(
                GameMode.TWO_PLAYER_ONLINE, "GhostHost", null, GameConfig.defaults(), true));
        SeatPrincipal host = new SeatPrincipal(room.roomId(), 0, room.seatToken());
        manager.onPrincipalConnected(host, clock.millis());
        clock.advanceMillis(1_000L);
        manager.onPrincipalDisconnected(host, clock.millis());

        // Advance past 60s abandoned grace WITHOUT running evictExpiredRooms()
        clock.advanceMillis(61_000L);
        assertThrows(RoomNotFoundException.class, () -> manager.joinRoom(room.roomId(), "LateJoiner"));
        assertTrue(manager.findSession(room.roomId()).isEmpty());
        assertTrue(manager.resolveSeat(room.seatToken()).isEmpty());
    }

    @Test
    void spectateRoomRejectsAndEvictsExpiredRoom() {
        MutableClock clock = new MutableClock(10_000L);
        RoomManager manager = new RoomManager(clock);
        CreateRoomResponse room = manager.createRoom(new CreateRoomRequest(
                GameMode.ONE_PLAYER_BOT, "Host", BotDifficulty.NORMAL, GameConfig.defaults(true), true, true));
        SeatPrincipal host = new SeatPrincipal(room.roomId(), 0, room.seatToken());
        manager.onPrincipalConnected(host, clock.millis());
        clock.advanceMillis(1_000L);
        manager.onPrincipalDisconnected(host, clock.millis());

        clock.advanceMillis(61_000L);
        assertThrows(RoomNotFoundException.class, () -> manager.spectateRoom(room.roomId(), "LateSpec"));
        assertTrue(manager.findSession(room.roomId()).isEmpty());
    }
}
