# Phase 5 Design: Rematch, Opponent Script Reveal, Delta WebSocket Sync, Spectator Mode & Social Polish

**Date:** 2026-11-27  
**Status:** Builder-Checked; Pending User Approval  
**Sequence:** Approach 1 — Phase B of 2 (Must follow Phase 4 completion)  
**Prerequisites:** Phase 4 merged on `main` (`BotDifficulty` 4 tiers, `RoomViewResponse` v2 with `myVariables`/`currentExecutingLine`, `POST /api/rooms/{roomId}/bot-fill`, IDE Debugger, Board VFX). The Phase 5 implementation plan builds directly on top of Phase 4's merged interfaces.

---

## 1. Intent & Why

With Phase 4 delivering responsive coding, debugging, and board visuals, the remaining friction sits in match replayability, WebSocket efficiency on Render Free, and multiplayer/community feel:
1. When a match ends (`GAME_OVER`), players must return to `/` and re-create/re-share rooms, losing flow and risking losing their slot under the 3-room cap, while never seeing match stats or what script the opponent/bot actually ran.
2. Every `EXECUTING` step (`150ms` at `X4`) broadcasts the full `RoomViewResponse` (`rows * cols` up to 900 tiles + 100 events), wasting Render CPU and client mobile bandwidth.
3. Non-players on the Room Browser cannot watch ongoing matches, `2P Online` has no quick tactical emotes, and `/` does not refresh room status smoothly unless manually clicked.

Phase 5 completes the multiplayer loop while keeping Render Free CPU/memory usage minimal and Fog-of-War airtight.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **In-Room Rematch:** Reset an active `GAME_OVER` room cleanly (`POST /api/rooms/{roomId}/rematch`) without consuming an extra slot, preserving seats/players/bot config, regenerating separated spawns/fresh budget, and preserving each human's latest `planSource` as an editable draft in `INIT_PLANNING` (requiring fresh initial submission).
- **Post-Match Stats & Opponent Script Reveal:** Track per-match combat/economy metrics (`shotsFired`, `totalDamageDealt`, `totalInvested`, `totalCollected`, `peakOwnedRegions`, `peakBudget`) and reveal both seats' final `planSource` strictly after `phase == TurnPhase.GAME_OVER`.
- **Delta / Incremental WebSocket Sync:** Add monotonic `long stateSeq` per room; push compact `RoomDeltaEvent` patches during `EXECUTING` ticks (changed tiles, player summaries, new events since previous seq, executing line, `myVariables`) instead of re-sending all 900 tiles, with automatic client `/app/rooms/{roomId}/sync` fallback if a sequence gap occurs.
- **Fog-Safe Spectator Mode:** Allow read-only Spectating from `RoomBrowser` for all `ONE_PLAYER_BOT` matches, plus `TWO_PLAYER_ONLINE` matches **only when** host opted into `allowSpectators: true` at room creation (default `false`). Spectators receive a read-only `SPECTATOR` token, see neutral/non-plan view (with `ONE_PLAYER_BOT` open map or `2P Online` full observer map since `allowSpectators` is explicit opt-in), and cannot execute plans, alter playback, or view live plans until `GAME_OVER`.
- **2P Quick Emotes & Smart Room Browser Refresh:** Add preset tactical emotes via STOMP (`/app/rooms/{roomId}/emote` -> ephemeral toast/badge in `MatchHeader`/HUD) and pause-aware lobby refresh (`document.visibilityState === "visible"` + explicit server-already-awake guard so sleeping Render is never auto-woken in the background).

### Non-Goals
- Persistent SQL/Redis database, user accounts, or cross-restart match history.
- Free-text unrestricted chat moderation system (preset tactical emotes keep UX clean and safe).
- Changing the HexScript language spec or 3-room server capacity limit.

### Anti-Goals
- **Fog-of-War Cheat via Spectator Tab:** `TWO_PLAYER_ONLINE` rooms default `allowSpectators = false` so a player cannot secretly open an incognito tab to spy on the opponent's hidden tiles.
- **Plan Leak Before `GAME_OVER`:** Opponent and Bot plans remain strictly `null` / withheld for players and spectators until `phase == TurnPhase.GAME_OVER`.
- **Auto-Waking Sleeping Render from Background Lobby Tabs:** Smart lobby auto-refresh must only poll while `/` is visible **and** only after an initial successful response or manual wake has established the server is active (with stop-on-disconnect/idle timeout so tabs don't defeat Render sleep).

---

## 3. Approaches Considered

1. **Incremental Patch Messages Alongside Full Snapshot Envelope (Chosen):** Wrap `/user/queue/state` messages (or introduce a typed discriminator `kind: "SNAPSHOT" | "DELTA"` with `stateSeq`) so `GET /api/rooms/{roomId}` and `/sync` return a full `SNAPSHOT` while `TurnScheduler` `EXECUTING` ticks send lightweight `DELTA` patches. Trades simple client merge logic in `gameStore.ts` for ~80–95% reduction in JSON/WS bytes during fast `X2`/`X4` execution.
2. **Keep Full Snapshots Only (Rejected):** Leaves 900-tile serialization overhead on every 150ms `X4` tick, hurting Render Free CPU headroom and mobile smoothness.
3. **Public Unauthenticated `/topic` Broadcasts for Spectators (Rejected):** Risks leaking per-seat `myVariables` or violating `SeatTokenChannelInterceptor` per-user isolation; issuing lightweight `spectatorToken` principals reuses the exact same `RoomBroadcaster` + `SeatTokenChannelInterceptor` trust boundary.

---

## 4. Detailed Architecture & Design

### 4.1 In-Room Rematch & Post-Match Stats / Script Reveal
- **Match Statistics (`GameSession` + `GameEngine`):**
  - Maintain per-seat telemetry counters inside `GameSession` / `PlayerSummaryView` (`MatchStatsView`: `shotsFired`, `totalDamageDealt`, `totalInvested`, `totalCollected`, `peakOwnedRegions`, `peakBudget`), updated deterministically on each `ActionOutcome` & `startTurn()`.
  - Keep memory tiny: single `int[2]` / record snapshot projected in `RoomViewResponse` (`MatchSummaryView postMatchStats`, non-null only when `phase == GAME_OVER`) alongside `Map<Integer, String> revealedPlans` (`null` in all phases except `GAME_OVER`!).
- **Rematch Flow (`POST /api/rooms/{roomId}/rematch`):**
  - Authorized for either joined human seat (`X-Seat-Token`), allowed only when `phase == TurnPhase.GAME_OVER`.
  - Under `session.lock`:
    - Re-instantiates `GameEngine(config, 2)` with fresh separated spawns.
    - Resets both `PlayerSeat` instances: clears `variables`, clears `activeExecutor`, sets `submittedInitialPlan = (seat.isBot())` (keeps human `planSource` as initial draft buffer so they can review/edit, still requiring submit in `INIT_PLANNING` unless rematch policy specifies re-submit — keeping explicit `INIT_PLANNING` prevents accidental instant execution!).
    - Resets `eventLog`, `finishedEpochMs = null`, resets match stats, sets `phase = TurnPhase.INIT_PLANNING`, initializes `phaseDeadlineEpochMs` (if timed), touches `lastActivityEpochMs = nowMs` (so the 1-minute `GAME_OVER` eviction timer cancels immediately!).
    - Calls `broadcaster.broadcastRoomState(session)` so both players (and active spectators) transition seamlessly together to `INIT_PLANNING`.
  - Frontend adds **"Rematch (Keep Room)"** primary action inside `GameOverOverlay` alongside `Close Room` and `New Match`, plus a **Post-Match Breakdown & Script Reveal** tab/panel showing opponent stats & read-only Monaco/code preview of opponent/bot code.

### 4.2 WebSocket Delta Sync (`SNAPSHOT` + `DELTA` with `stateSeq`)
- **Versioning (`GameSession`):**
  - Increment `private long stateSeq = 0;` on every state mutation (`joinSecondPlayer`, `convertToBot`, `submitPlan`, `setAutoPlay`, `setPlayback`, `checkDeadline`, `stepExecutionLocked`, `rematch`).
  - Maintain a compact dirty-tile set per tick (`Set<HexGrid.Coord> dirtyCoords` populated inside `GameEngine` / `GameSession` from moved crew vision changes, invest/collect/shoot target tiles, and clear-defeated tiles) OR track last-projected snapshot state per step!
- **DTO Envelope:**
  - `RoomViewResponse` gains `long stateSeq` (`GET /api/rooms/{roomId}` and `/sync` always return full `RoomViewResponse`).
  - Introduce `RoomDeltaMessage` (pushed on `/user/queue/state` exclusively during routine `TurnPhase.EXECUTING` action steps, identified cleanly by `kind: "DELTA"` vs full `RoomViewResponse` having `kind: "SNAPSHOT"`):
    - Contains `kind: "DELTA"`, `roomId`, `stateSeq`, `baseSeq`, `phase`, `realTurn`, `totalTurn`, `activeSeatIndex`, `winnerSeat`, `paused`, `speed`, `phaseDeadlineEpochMs`, `players` (2 items), `changedTiles` (only dirty/vision-changed `TileView` entries), `appendedEvents` (only new `TurnEventView` entries since `baseSeq`), `myVariables`, `currentExecutingLine`, and (if transitioned to `GAME_OVER`) `revealedPlans` + `postMatchStats`.
  - **Client Merge & Safety (`stompClient.ts` + `gameStore.ts`):**
    - Accept both `SNAPSHOT` and `DELTA`.
    - When `DELTA` arrives: verify `delta.baseSeq === store.room.stateSeq`. Merge `changedTiles` by `row,col` key, append `appendedEvents` (clamping to 100), update scalar fields.
    - If `delta.baseSeq !== store.room.stateSeq` (missed packet / reconnect race): drop patch and immediately publish `/app/rooms/{roomId}/sync` to recover full `SNAPSHOT` cleanly!

### 4.3 Fog-Safe Spectator Mode
- **Room Opt-In Config (`CreateRoomRequest`, `GameSession`, `RoomSummaryItem`):**
  - Add `boolean allowSpectators` (default `false` for `TWO_PLAYER_ONLINE`, always `true` for `ONE_PLAYER_BOT`) exposed as a toggle in `CreateRoomForm` when `2P Online` is selected, and shown in `RoomSummaryItem` (`boolean allowSpectators`, `int spectatorCount`).
- **Read-Only Spectator Principal & Token:**
  - `POST /api/rooms/{roomId}/spectate` (optional `{ viewerName }`) -> checks `allowSpectators == true` (returning `403` otherwise) and caps active spectators at `maxSpectatorsPerRoom = 6` (`409` when full), issuing a `spectatorToken` registered in `RoomManager` with `SeatPrincipal(roomId, SeatPrincipal.SPECTATOR_SEAT, token)` (`SPECTATOR_SEAT = -1`).
  - `SeatTokenChannelInterceptor` authenticates spectator tokens for `/user/queue/state` and `/user/queue/errors` + `/app/rooms/{roomId}/sync` ONLY (rejects `/plan`, `/turn/execute`, `/turn/auto-play`, `/playback`, `/emote`, `/bot-fill`, `/rematch`, and `DELETE /api/rooms/{roomId}` with `403`).
  - `RoomViewProjection` for `SPECTATOR_SEAT` (builder-confirmed call): because both `1P vs Bot` and `allowSpectators: true` `2P Online` are explicit open-observer matches, spectators receive full observer telemetry (`tiles` without `FOG`, both seats' `budget`, `cityCenter`, and `crew` coordinates, and unredacted `recentEvents`) so the match is watchable, while `myPlan = ""`, `myVariables = {}`, `currentExecutingLine = null`, and opponent/bot scripts (`revealedPlans`) remain strictly hidden until `GAME_OVER`.
- **Frontend Spectator Entry & Workspace:**
  - `RoomBrowser` renders a **"Spectate"** button on eligible active rooms (`ONE_PLAYER_BOT` or `allowSpectators === true` in non-`LOBBY` phase), calling `POST /api/rooms/{roomId}/spectate`, saving the `SPECTATOR` session in `localStorage`, and navigating to `/play/{roomId}`.
  - `JoinRoomGate` (for direct `/play/{roomId}` share links with no local session, including `?spectate=1`) also renders a **"Watch as Spectator"** action calling `POST /api/rooms/{roomId}/spectate` alongside **"Join Match"**, surfacing any `403`/`409` message cleanly if spectators are disabled or full.
  - `PlayWorkspace` handles `viewerSeat === -1`: hides `HexScriptEditor` submit/edit controls and `PlaybackControls` (shows read-only `"Spectator Mode"` badge and `"Leave Spectate"` button that clears only the local spectator token without closing the room!).

### 4.4 2P Quick Emotes & Smart Room Browser Refresh
- **2P Quick Emotes (`RoomWebSocketController` + `MatchHeader`):**
  - Predefined whitelist enum `EmoteType { GLHF, NICE_MOVE, GOOD_SHOT, THINKING, GG, CLOSE_CALL }`.
  - STOMP `@MessageMapping("/rooms/{roomId}/emote")` sends `EmoteEvent(seatIndex, emote, sentEpochMs)` to both joined seats via `/user/queue/emotes` (throttled per seat e.g. 1.5s cooldown; never accepted from spectators).
  - Frontend shows a lightweight floating emote toast in HUD for ~3 seconds with quick-react buttons (`GLHF`, `Nice!`, `GG`, `Thinking...`).
- **Smart Room Browser Refresh (`LobbyClient.tsx`):**
  - Track `hasServerResponded = true` once an interactive wake/load succeeds cleanly.
  - Only while `hasServerResponded === true` AND `document.visibilityState === "visible"`, run an explicit manual-pauseable interval (e.g. every `12s` for max `5 minutes` of inactivity on `/`, stopping immediately when no rooms are active or tab hides!) calling `fetchRooms` **without** `executeWithServerWakeup` overlay so background tabs never unexpectedly spin up a sleeping Render instance.

---

## 5. What's Left to the Builder

- Exact per-seat dirty-tile tracking mechanism (`GameSession` comparing `RoomViewProjection` per tick vs `GameEngine` dirty coord accumulator — note: `GameSession` diffing projected tiles against the seat's previous `TileView[]` is trivial, bug-free for 900 tiles, and automatically respects `2P Online` Fog-of-War radius changes when crews move!).
- Exact Spectator token cleanup when closing/evicting rooms (`RoomManager` stores spectator tokens alongside `seatTokens` so room close/eviction cleans up all tokens).
- Exact UI visual layout for Emote picker popover and Post-Match stats cards (`Owned Peak`, `Shots`, `Total Damage`, `Script Diff/Preview`).
