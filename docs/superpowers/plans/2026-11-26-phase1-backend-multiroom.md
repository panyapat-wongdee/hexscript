# Phase 1: HexScript Multi-Room Backend & Engine Refactoring Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor the single-game legacy UPBEAT backend in `apps/server` into a concurrent, test-verified **HexScript** game server supporting **1P vs Bot** and **2P Online** rooms, per-seat `SeatToken` auth, explicit `GameContext` injection, server-driven `TurnScheduler` (`REVISION` pause / `Auto-Play` / speed control), private Construction Plans + Fog-of-War `/user/queue/state` views, optional timers with fallback, structured syntax diagnostics, and full CI test verification.

**Architecture:** Clean modular package hierarchy under `com.hexscript.*` (`config`, `lang`, `engine`, `bot`, `room`, `api`) replacing legacy packages (`Sever`, `GameProcess`, `AST`, `Parser`, `Tokenizer`, `Graph`, `Exception`). Eliminates all static singletons (`internalOperator.instance()`, `Graph.instance()`) and misplaced `@Component` annotations, introduces stateless `HexGrid` geometry + explicit `GameContext` per session, bounds AST script execution per turn, isolates concurrent matches inside `RoomManager` with per-session `ReentrantLock`, and delivers leak-proof Fog-of-War `PlayerRoomView` snapshots over STOMP `/user/queue/state`.

**Tech Stack:** Java 17, Spring Boot 3.0.4 (`spring-boot-starter-websocket`), Gradle 7.6.1, JUnit 5, Spring `WebSocketStompClient`, Lombok (optional — prefer explicit `record`s / immutable DTOs for clean Jackson serialization).

**Design Spec Reference:** [2026-11-25-upbeat-portfolio-design.md](../../specs/2026-11-25-upbeat-portfolio-design.md)

### Global Constraints

1. **Modes & Room Concurrency (`1A`):** Support concurrent isolated rooms for `ONE_PLAYER_BOT` and `TWO_PLAYER_ONLINE` (6-char `roomId`, cryptographic `seatToken` per seat, per-session `ReentrantLock`, zero static mutable singletons). No 2P Local hot-seat mode.
2. **Server-Driven Turn Lifecycle (`2A`):** Phases `LOBBY -> INIT_PLANNING -> REVISION -> EXECUTING -> GAME_OVER`. Human turns pause at `REVISION` (optional edit costing `revCost` only when script changes; click `Run Turn` with 0 extra cost; optional `autoPlay` toggle). Bot turns auto-execute without `REVISION` pause.
3. **Plan Privacy & Fog of War (`3A`):** Opponent construction plans are NEVER returned to clients in any mode or endpoint. In `TWO_PLAYER_ONLINE`, `/user/queue/state` projects per-seat `visibility` (`OWNED`, `SCOUTED` radius 1 from owned tiles or own crew, `FOG` otherwise) and hides opponent `cityCrew` outside visible tiles; `ONE_PLAYER_BOT` permits full board inspection.
4. **Optional Timers (`4`):** `unlimitedTimers` defaults to `true` in `ONE_PLAYER_BOT`, configurable in `TWO_PLAYER_ONLINE`. When disabled, server enforces `initPlanSeconds` (fallback valid plan) and `planRevSeconds` (auto-start `EXECUTING`).
5. **Compatibility & Hygiene:** Keep `src/test/AllPlanTestFiles/` intact and read-only. Never modify tracked fixture `.txt` files. Exclude legacy student teammate names and personal local paths. On Windows use `.\apps\server\gradlew.bat -p apps/server ...` for Gradle commands.
6. **No Local Docker / Direct Cloud Workflow:** Docker is **not** installed or used on the local machine; run and verify the backend natively with Java 17 + `gradlew.bat`. Docker build checks will run remotely on GitHub Actions CI in Phase 3, and the finished application will be deployed directly to Cloud once all phases are complete.

---

### Audit Summary of Legacy Issues Resolved in This Plan

During pre-plan codebase inspection, running `./gradlew.bat -p apps/server test` produced **24 failures out of 44 tests**, plus several architectural blockers:
1. **`ParserTest` (18 failures):** `PlanParser.parsePlan()` fell back to parsing bare arithmetic expressions and threw `ClassCastException` (`BinaryArithExpr` cannot be cast to `State`). Fixed by keeping strict statement grammar (`Command := Assignment | Action`), exposing `parseExpression()` separately for expression tests, and returning structured `SyntaxError(line, column, message)` on invalid statements.
2. **`ParserSyntaxTest` (4 failures + file truncation hazard):** `Action.doState` threw `NullPointerException` on missing `"Budget"` key during standalone AST tests, and `readFileTest()` opened a `BufferedWriter` that truncated tracked golden files in `src/test/AllPlanTestFiles/`. Fixed by migrating tests to read-only fixture verification.
3. **`PlanTreeTest` (2 failures):** `collect (deposit / 4)` and `opponent` crashed with `NullPointerException` because `internalOperator.instance()` singleton was `null`. Fixed via explicit `GameContext` injection into `PlanProgram.execute` / `EvalContext`.
4. **`ClockTest` (silent ignore):** `@Test` method was `private`. Replaced with deterministic `TurnTimer` tests.
5. **Runtime Engine Bugs:**
   - `PlanTokenizer` ignored only `' '` and `'\n'`, failing on Windows `\r` and `\t`, and lacked line/column tracking.
   - `internalOperator.nearby(direction)` did not advance `node` along the ray (`current = node.getAtDirection(...)`), causing an infinite loop when inspecting empty/self-owned tiles.
   - `Graph.findShortestDistance` mutated shared `GraphNode` state (`dStart`, `isVisit`, `executeList`), unsafe under concurrent rooms.
   - `While` AST node stored mutable `countLoop` directly on the AST instead of per-execution state, and nested loops had no total-step bound against infinite loops.
   - `region.calculateRealInterestRate` lacked guards for `deposit < 1` or `turn < 1` (`Math.log10` / `Math.log` NaN/Infinity risk).
   - Misplaced `@Component` annotations on domain/AST/exception/DTO classes prevented `@SpringBootTest` context startup.

---

### Target File Map (`apps/server`)

- **Core App & Security/WS Config (`src/main/java/com/hexscript/`)**
  - `HexScriptApplication.java` — Spring Boot main entry point (`@EnableScheduling` or dedicated scheduler bean)
  - `config/WebSocketConfig.java` — Registers STOMP endpoint `/ws`, message broker (`/queue`, `/topic`), app prefix `/app`, user prefix `/user`, attaches `SeatTokenChannelInterceptor`
  - `config/SeatTokenChannelInterceptor.java` — Authenticates STOMP `CONNECT` via `X-Seat-Token` header (`SeatPrincipal`), verifies `SUBSCRIBE`/`SEND` room ownership
  - `config/CorsConfig.java` — Allows configurable frontend origins (`hexscript.cors.allowed-origins`, defaulting to `http://localhost:3000`)
- **Language Engine (`src/main/java/com/hexscript/lang/`)**
  - `TokenType.java`, `Token.java` — Token with `(type, lexeme, line, column)`
  - `PlanTokenizer.java` — Handles all Unicode/ASCII whitespace (`\r`, `\n`, `\t`, space), `#` comments, operators, keywords, identifiers; throws `LexicalError(line, column, message)`
  - `SyntaxError.java`, `LexicalError.java`, `SyntaxDiagnostic.java` — Structured compile/lint diagnostics (`line`, `column`, `message`)
  - `EvalError.java`, `ExecutionLimitException.java` — Runtime script errors
  - `Direction.java` — Enum (`UP`, `UP_RIGHT`, `DOWN_RIGHT`, `DOWN`, `DOWN_LEFT`, `UP_LEFT`) + direction code mapping (`1..6`)
  - `PlanAction.java` — Immutable sealed/value representation (`DONE`, `RELOCATE`, `MOVE`, `INVEST`, `COLLECT`, `SHOOT`)
  - AST nodes (`AstNode.java`, `Expr.java`, `Statement.java`, `BlockStmt.java`, `AssignStmt.java`, `ActionStmt.java`, `IfStmt.java`, `WhileStmt.java`, `BinaryExpr.java`, `NumberExpr.java`, `IdentifierExpr.java`, `InfoExpr.java`) — Stateless AST, evaluating expressions with `(Map<String, Integer> variables, GameContext ctx)` and returning `GameContext`-driven decisions
  - `PlanParser.java` — Recursive descent parser adhering to `Plan := Statement+`, `Statement := Block | If | While | Command`, `Command := Action | Assignment`
  - `PlanProgram.java`, `PlanExecutor.java` — Compiles source script once into immutable `Statement` list; `PlanExecutor` steps lazily per action during `EXECUTING` using an explicit `ArrayDeque` frame stack + per-turn instruction step budget (`maxStepsPerTurn = 10_000`) and external player variable map
- **Hex Simulation Engine (`src/main/java/com/hexscript/engine/`)**
  - `GameConfig.java` — Validated match parameters (`rows`, `cols`, `initPlanSeconds`, `planRevSeconds`, `initBudget`, `initCenterDeposit`, `revCost`, `maxDeposit`, `interestPct`, `unlimitedTimers`, `maxStatementsPerTurn`)
  - `GameContext.java` — Interface queried by `IdentifierExpr` & `InfoExpr` (`rows()`, `cols()`, `curRow()`, `curCol()`, `budget()`, `deposit()`, `interest()`, `maxDeposit()`, `random()`, `opponent()`, `nearby(Direction)`)
  - `HexGrid.java` — Stateless hex geometry helper (1-step neighbor lookup, parity-accurate `up/upright/downright/down/downleft/upleft`, thread-safe local BFS `shortestDistance`, radius-1 adjacent tiles)
  - `Region.java`, `Territory.java`, `CityCrew.java`, `PlayerState.java` — Encapsulated per-game mutable board state; fixes `nearby` ray advancing and `log10(deposit)`/`ln(turn)` edge guards
  - `TurnEvent.java` — Domain action log item (`turn`, `seatIndex`, `type`, `message`, `coordM`, `coordN`, optional secret flag)
  - `GameEngine.java` — Pure deterministic rules engine per match (initial placement, `startTurn`, `executeAction`, `relocate`, `move`, `invest`, `collect`, `shoot`, `winnerSeat()`)
- **AI Bot (`src/main/java/com/hexscript/bot/`)**
  - `BotDifficulty.java` — `BALANCED`, `AGGRESSIVE`, `DEFENSIVE`
  - `BotPlanLibrary.java` — Preset valid UPBEAT/HexScript construction plans per difficulty, verified to compile cleanly through `PlanParser`
- **Multi-Room & Scheduling (`src/main/java/com/hexscript/room/`)**
  - `GameMode.java` (`ONE_PLAYER_BOT`, `TWO_PLAYER_ONLINE`), `TurnPhase.java` (`LOBBY`, `INIT_PLANNING`, `REVISION`, `EXECUTING`, `GAME_OVER`), `PlaybackSpeed.java` (`X1`, `X2`, `X4`, `INSTANT`)
  - `PlayerSeat.java` — Per-seat metadata (`seatIndex`, `displayName`, `seatToken`, `bot`, `submittedInitialPlan`, `planSource`, `compiledPlan`, `executor`, `autoPlay`)
  - `RoomViewProjection.java` — Builds leak-proof per-seat `PlayerRoomView` (own plan + Fog-of-War territory in `2P_ONLINE` / full board inspection in `1P_BOT` / redacted opponent log lines; NEVER includes opponent script!)
  - `GameSession.java` — Thread-safe (`ReentrantLock`) state machine orchestrating `LOBBY -> INIT_PLANNING -> REVISION -> EXECUTING -> GAME_OVER`, optional `phaseDeadlineEpochMs`, revision cost charging only on modified plan during `REVISION`, action-by-action ticking, and bot fast-forward/step execution
  - `RoomManager.java` — Concurrent room registry (`ConcurrentHashMap<String, GameSession>`), 6-character alphanumeric room IDs, seat token lookup index, stale room eviction
  - `TurnScheduler.java` — Background executor ticking `EXECUTING` sessions according to `PlaybackSpeed` and enforcing non-unlimited `phaseDeadlineEpochMs` timeouts
- **REST & STOMP API (`src/main/java/com/hexscript/api/`)**
  - `dto/*.java` — Clean request/response records (`CreateRoomRequest`, `CreateRoomResponse`, `JoinRoomRequest`, `RoomViewResponse`, `TileView`, `PlayerView`, `SyntaxCheckRequest`, `SyntaxCheckResponse`, `PlanSubmitRequest`, `PlaybackRequest`, `AutoPlayRequest`, `ApiErrorResponse`)
  - `RoomRestController.java` — `/api/rooms`, `/api/rooms/{roomId}/join`, `/api/rooms/{roomId}`, `/api/plans/validate`
  - `RoomWebSocketController.java` — `@MessageMapping` handlers for `/rooms/{roomId}/plan`, `/rooms/{roomId}/turn/execute`, `/rooms/{roomId}/turn/auto-play`, `/rooms/{roomId}/playback`, `/rooms/{roomId}/sync` + `/user/queue/state` publisher
- **Cleanup & CI**
  - Delete all legacy classes under `src/main/java/{AST,Exception,GameProcess,Graph,Parser,Sever,Tokenizer}` and broken stub/legacy tests under `src/test/java/*.java` (after porting all test cases + `AllPlanTestFiles` checks into `src/test/java/com/hexscript/**`)
  - Update `apps/server/src/main/resources/application.properties` and `.github/workflows/ci.yml`
  - Update `docs/language-spec.md` (`WhileStatement` naming alignment + `nearby <dir>` opponent-only behavior)

---

### Task 1: Workspace Prep, `HexScriptApplication` Entry & Smoke Test

**Files:**
- Modify: `apps/server/src/main/resources/application.properties`
- Create: `apps/server/src/main/java/com/hexscript/HexScriptApplication.java`
- Create: `apps/server/src/test/java/com/hexscript/HexScriptApplicationTests.java`
- Note: Keep legacy packages (`Sever`, `GameProcess`, `AST`, `Parser`, `Tokenizer`, `Graph`, `Exception`) untouched during Tasks 1–4 while building `com.hexscript.*` cleanly alongside; Task 5 deletes all legacy packages and old root tests once `com.hexscript.*` replaces them cleanly.

- [ ] **Step 1: Verify working directly on `main` (per user authorization)**
  Confirm clean `main` branch (`git branch --show-current` -> `main`). Do not create a separate feature branch.

- [ ] **Step 2: Configure `apps/server/src/main/resources/application.properties`**
  ```properties
  spring.application.name=hexscript-server
  server.port=${PORT:8080}
  hexscript.cors.allowed-origins=${CORS_ALLOWED_ORIGINS:http://localhost:3000}
  hexscript.scheduler.tick-ms=100
  ```

- [ ] **Step 3: Create `com.hexscript.HexScriptApplication` and `HexScriptApplicationTests`**
  `HexScriptApplication.java`:
  ```java
  package com.hexscript;

  import org.springframework.boot.SpringApplication;
  import org.springframework.boot.autoconfigure.SpringBootApplication;
  import org.springframework.scheduling.annotation.EnableScheduling;

  @SpringBootApplication
  @EnableScheduling
  public class HexScriptApplication {
      public static void main(String[] args) {
          SpringApplication.run(HexScriptApplication.class, args);
      }
  }
  ```
  `HexScriptApplicationTests.java`:
  ```java
  package com.hexscript;

  import org.junit.jupiter.api.Test;
  import org.springframework.boot.test.context.SpringBootTest;
  import org.springframework.context.ApplicationContext;

  import static org.junit.jupiter.api.Assertions.assertNotNull;

  @SpringBootTest(classes = HexScriptApplication.class)
  class HexScriptApplicationTests {
      @Test
      void contextLoads(ApplicationContext context) {
          assertNotNull(context);
      }
  }
  ```

- [ ] **Step 4: Verify compilation and Spring Boot context test**
  Run: `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.HexScriptApplicationTests --no-daemon`
  Expected: `BUILD SUCCESSFUL` with 1 passing test (`HexScriptApplicationTests > contextLoads`).

---

### Task 2: Language Pipeline (`com.hexscript.lang`) — TDD

**Files:**
- Create:
  - `apps/server/src/main/java/com/hexscript/lang/TokenType.java`
  - `apps/server/src/main/java/com/hexscript/lang/Token.java`
  - `apps/server/src/main/java/com/hexscript/lang/LexicalError.java`
  - `apps/server/src/main/java/com/hexscript/lang/SyntaxError.java`
  - `apps/server/src/main/java/com/hexscript/lang/SyntaxDiagnostic.java`
  - `apps/server/src/main/java/com/hexscript/lang/EvalError.java`
  - `apps/server/src/main/java/com/hexscript/lang/ExecutionLimitException.java`
  - `apps/server/src/main/java/com/hexscript/lang/Direction.java`
  - `apps/server/src/main/java/com/hexscript/lang/PlanAction.java`
  - `apps/server/src/main/java/com/hexscript/lang/PlanTokenizer.java`
  - `apps/server/src/main/java/com/hexscript/engine/GameContext.java` (interface needed by `IdentifierExpr` / `InfoExpr`)
  - `apps/server/src/main/java/com/hexscript/lang/ast/*.java` (`AstNode`, `Expr`, `Statement`, `BlockStmt`, `AssignStmt`, `ActionStmt`, `IfStmt`, `WhileStmt`, `BinaryExpr`, `NumberExpr`, `IdentifierExpr`, `InfoExpr`)
  - `apps/server/src/main/java/com/hexscript/lang/PlanParser.java`
  - `apps/server/src/main/java/com/hexscript/lang/PlanProgram.java`
  - `apps/server/src/main/java/com/hexscript/lang/PlanExecutor.java`
- Create Tests:
  - `apps/server/src/test/java/com/hexscript/lang/PlanTokenizerTest.java`
  - `apps/server/src/test/java/com/hexscript/lang/PlanParserTest.java`
  - `apps/server/src/test/java/com/hexscript/lang/PlanExecutorTest.java`

- [ ] **Step 1 (RED): Write failing unit tests for `PlanTokenizerTest` and `PlanParserTest`**
  Cover:
  - CRLF (`\r\n`), tabs (`\t`), `#` comments until EOL, multi-line `line`/`column` accuracy
  - Identifiers match `[A-Za-z][A-Za-z0-9_]*` (supporting underscored config identifiers like `init_plan_min` and `init_budget` in `AllPlanTestFiles`), while invalid symbols (`~`, `!`, etc.) throw `LexicalError(line, column, message)`
  - Reserved word as variable (`if = 1`, `done = 2`, `up = 3`) -> `SyntaxError` with exact line & column
  - Strict command grammar: bare expressions like `"123"` or `"a + b"` rejected by `parsePlan()` with `SyntaxError` (NO `ClassCastException`!), while `parseExpression()` evaluates arithmetic precedence (`^` right-assoc, `* / %` left-assoc, `+ -` left-assoc, `()` grouping)
  - All golden fixture files under `src/test/AllPlanTestFiles/` (`examplePlan.txt`, `IfTestFiles/ifPlan*.txt`, `WhileTestFiles/whilePlan1..5.txt`, `whileFinalPlan.txt`, `callVariableTestFiles/variable1..7.txt`, `runningPlans/plan1.txt`, `src/ConstructionPlan.txt`) parsed in **read-only** mode with zero modifications to files on disk.

  Run targeted test: `.\apps\server\gradlew.bat -p apps/server test --tests com.hexscript.lang.PlanTokenizerTest --no-daemon` -> fails (class missing).

- [ ] **Step 2 (GREEN): Implement `Token`, `LexicalError`, `SyntaxError`, `SyntaxDiagnostic`, `Direction`, `PlanTokenizer`**
  Key details for `PlanTokenizer`:
  - Track `line` (1-based) and `column` (1-based) on every token (`pos`, `line`, `col`).
  - Skip any whitespace (`' '`, `'\t'`, `'\r'`, `'\n'`), incrementing `line` on `'\n'` and resetting `col = 1`.
  - `#` skips until `'\n'` or EOF.
  - Numbers: digits `[0-9]+`. Identifiers: `[A-Za-z][A-Za-z0-9_]*`. Symbols: `+ - * / % ^ ( ) { } =`. Anything else throws `LexicalError(line, col, "Unexpected character: ...")`.
  - Expose `static List<SyntaxDiagnostic> validate(String source)` helper on `PlanParser` catching `LexicalError`/`SyntaxError` into `SyntaxDiagnostic(line, column, message)` + handling empty/blank plans cleanly (`SyntaxDiagnostic(1, 1, "Construction plan cannot be empty")`).

- [ ] **Step 3 (GREEN): Implement stateless AST + `PlanParser` + `PlanProgram` + `PlanExecutor`**
  Key invariants:
  - **Zero static singletons** in AST: `Expr.eval(Map<String, Integer> vars, GameContext ctx)` receives `GameContext` explicitly.
  - **Stateless AST nodes:** `WhileStmt` has NO mutable counter field! Execution frames (`Frame` for statement list, `WhileFrame` tracking per-loop counter) live in `PlanExecutor`.
  - **Instruction step bound:** Each `PlanExecutor` turn call (`nextAction()`) tracks `stepsEvaluatedThisTurn`. If `stepsEvaluatedThisTurn >= maxStepsPerTurn` (default `10_000`) without hitting an action, throws/stops cleanly as `PlanAction.done()` and records a warning flag (`stepLimitExceeded`) so infinite arithmetic loops (`while (1) { x = x + 1 }`) can never freeze the server thread!
  - **Special read-only variable guard:** `AssignStmt` ignores assignments to special variables (`rows`, `cols`, `currow`, `curcol`, `budget`, `deposit`, `int`, `maxdeposit`, `random`) without mutating `variables`, matching UPBEAT spec.
  - **`PlanAction` value object:** Immutable record `(Type type, Direction direction, int value)` supporting `done`, `relocate`, `move(dir)`, `invest(val)`, `collect(val)`, `shoot(dir, val)`.

- [ ] **Step 4 (RED -> GREEN): Write `PlanExecutorTest` verifying loop isolation, special variable read-only semantics, arithmetic `/ 0`, step limit guard, and real action sequence replay**
  Verify with a fake/stub `GameContext` in `PlanExecutorTest`:
  - `while (i) { ... }` terminates cleanly after `10_000` outer iterations OR hits `maxStepsPerTurn` without corrupting subsequent turns
  - `collect (deposit / 4)` reads `ctx.deposit()` cleanly
  - `ConstructionPlan.txt` executes multiple actions cleanly against mock `GameContext`

  Run: `.\apps\server\gradlew.bat -p apps/server test --tests "com.hexscript.lang.*" --no-daemon`
  Expected: All `com.hexscript.lang.*` tests PASS.

---

### Task 3: Stateless Hex Engine (`com.hexscript.engine`) — TDD

**Files:**
- Create:
  - `apps/server/src/main/java/com/hexscript/engine/GameConfig.java`
  - `apps/server/src/main/java/com/hexscript/engine/HexGrid.java`
  - `apps/server/src/main/java/com/hexscript/engine/Region.java`
  - `apps/server/src/main/java/com/hexscript/engine/Territory.java`
  - `apps/server/src/main/java/com/hexscript/engine/CityCrew.java`
  - `apps/server/src/main/java/com/hexscript/engine/PlayerState.java`
  - `apps/server/src/main/java/com/hexscript/engine/TurnEvent.java`
  - `apps/server/src/main/java/com/hexscript/engine/GameEngine.java`

- [ ] **Step 1 (RED): Write failing `GameEngineTest` and `HexGridTest` (`apps/server/src/test/java/com/hexscript/engine/`)**
  Cover:
  - `HexGrid`: symmetry invariants across odd/even columns (`step(r, c, UP).down == (r, c)`, `step(r, c, UP_RIGHT).downLeft == (r, c)`, etc.), out-of-bounds returns empty, local thread-safe BFS `shortestDistance` (adjacent = 1, same tile = 0, distant tiles accurate across concurrent calls)
  - `Region` interest growth: turn 1 (`ln(1) == 0` -> 0 interest), turn 2+ growth capped by `maxDeposit`, zero-deposit guard (no `NaN` or `-Infinity`)
  - `nearby(Direction)` ray progression: MUST advance step-by-step past neutral (`owner == -1`) and friendly tiles to find an opponent tile at distance `d >= 2` (verifying the legacy infinite-loop bug is fixed!) and return `0` when reaching board edge without finding an opponent
  - `opponent()`: nearest BFS-ring/ray opponent lookup returning `distance * 10 + dirCode` (`1..6`) or `0`
  - Actions:
    - `move`: deducts 1 budget, cannot step onto opponent territory or off-grid (still spends movement budget 1 if affordable, ends turn via `done` if budget `< 1`)
    - `invest`: deducts `1` action fee + `min(amount, gap)` capped by `maxDeposit`; claims neutral tile; rejects if budget `< 1` or cannot afford
    - `collect`: deducts `1` fee, withdraws up to `deposit`; losing City Center via full withdraw triggers player defeat and clears all owned regions
    - `shoot`: deducts `1` fee + `amount` if budget suffices, reduces adjacent target deposit (`< 1` returns region to neutral; destroying opponent City Center defeats opponent & clears all their regions -> detects winner)
    - `relocate`: computes shortest hex distance `d`, cost `5 * d + 10`, requires owning crew's current tile and sufficient budget, moves City Center designation cleanly preserving fractional-safe deposit

- [ ] **Step 2 (GREEN): Implement `GameConfig`, `HexGrid`, `Region`, `Territory`, `CityCrew`, `PlayerState`, `TurnEvent`, `GameEngine`**
  Ensure `GameConfig.defaults()` matches legacy `ConfigurationFile.txt` defaults (`m=20, n=15, initPlanSeconds=300, planRevSeconds=1800, initBudget=10000, initCenterDeposit=100, revCost=100, maxDeposit=1000000, interestPct=5`) plus validation bounds (`rows` 4..30, `cols` 4..30, non-negative budgets/costs, `maxStatementsPerTurn` default `10_000`).
  Ensure `GameEngine.contextForSeat(int seatIndex)` creates a `GameContext` scoped to that engine instance & active seat (NO static singleton!).
  Port `callVariableTest` (`variable1..7.txt`, `runningPlans/plan1.txt`, `ConstructionPlan.txt`) scenarios into `GameEngineExecutionTest`.

- [ ] **Step 3: Run engine tests**
  Run: `.\apps\server\gradlew.bat -p apps/server test --tests "com.hexscript.engine.*" --no-daemon`
  Expected: All engine tests PASS.

---

### Task 4: Bot Library, Multi-Room Registry, Fog-of-War & `GameSession` (`com.hexscript.bot`, `com.hexscript.room`) — TDD

**Files:**
- Create:
  - `apps/server/src/main/java/com/hexscript/bot/BotDifficulty.java`
  - `apps/server/src/main/java/com/hexscript/bot/BotPlanLibrary.java`
  - `apps/server/src/main/java/com/hexscript/room/GameMode.java`
  - `apps/server/src/main/java/com/hexscript/room/TurnPhase.java`
  - `apps/server/src/main/java/com/hexscript/room/PlaybackSpeed.java`
  - `apps/server/src/main/java/com/hexscript/room/PlayerSeat.java`
  - `apps/server/src/main/java/com/hexscript/api/dto/*.java` (View/Response/Request records shared by `RoomViewProjection` & controllers)
  - `apps/server/src/main/java/com/hexscript/room/RoomViewProjection.java`
  - `apps/server/src/main/java/com/hexscript/room/GameSession.java`
  - `apps/server/src/main/java/com/hexscript/room/RoomManager.java`
- Create Tests:
  - `apps/server/src/test/java/com/hexscript/bot/BotPlanLibraryTest.java`
  - `apps/server/src/test/java/com/hexscript/room/GameSessionTest.java`
  - `apps/server/src/test/java/com/hexscript/room/RoomManagerTest.java`

- [ ] **Step 1 (RED): Write failing tests for `BotPlanLibraryTest`, `GameSessionTest`, `RoomManagerTest`**
  Cover:
  - `BotPlanLibrary`: every `BotDifficulty` (`BALANCED`, `AGGRESSIVE`, `DEFENSIVE`) compiles with zero syntax errors via `PlanParser` and runs valid actions against `GameEngine`
  - `RoomManager`:
    - Creating multiple concurrent rooms (`1P_BOT` and `2P_ONLINE`) gives unique 6-character codes + unique cryptographic `seatToken` per seat
    - Joining a `2P_ONLINE` room succeeds once for Seat 1, rejects a 3rd join, rejects joining a `1P_BOT` room, rejects unknown `roomId`
    - Invalid `seatToken` fails authorization cleanly (`401/403`)
  - `GameSession` Lifecycle & Turn Control (`1A`, `2A`, `3A`, `4`):
    - `1P_BOT`: starts in `INIT_PLANNING` (Bot already has valid pre-assigned initial plan); once Human submits valid initial plan, enters `REVISION` for Seat 0
    - `2P_ONLINE`: starts in `LOBBY`, transitions to `INIT_PLANNING` once Seat 1 joins; enters `REVISION` (Seat 0) once both submit valid initial plans
    - `REVISION` phase: Human can edit plan (deducting `revCost` only if script text differs and budget >= `revCost`; rejects edit with clear error if insufficient budget!), or click `Run Turn` (`REVISION -> EXECUTING`) with 0 extra cost, or toggle `autoPlay`
    - `EXECUTING`: `stepAction()` executes one AST action per tick until `done`/exhausted/win, then advances turn; if next seat is Bot -> starts `EXECUTING` immediately without `REVISION` pause; if next seat is Human with `autoPlay == false` -> pauses in `REVISION`; if `autoPlay == true` -> enters `EXECUTING` automatically
    - `3A` **Fog of War & Plan Privacy:**
      - `RoomViewProjection.project(session, seatIndex)`:
        - `myPlan` is ALWAYS present for `viewerSeat`; opponent's plan NEVER exists anywhere in the DTO!
        - In `2P_ONLINE`: tiles owned by `viewerSeat` or adjacent (hex distance <= 1) to any owned tile OR `viewerSeat`'s `cityCrew` show real `ownerSeat`/`type`/`deposit` (`OWNED` / `SCOUTED`); all distant tiles return `visibility = "FOG"`, `ownerSeat = null`, `deposit = null`, `type = "HIDDEN"`. Opponent `cityCrew` is hidden (`null`) unless currently on a visible (`OWNED` / `SCOUTED`) hex. Event log messages mentioning opponent coordinates outside vision are redacted!
        - In `1P_BOT`: full board inspection (`OWNED` / `ENEMY` / `NEUTRAL`) is visible while opponent/bot script stays hidden (Wait: or let UI hide bot plan by default per `3A`).
    - `4` **Optional Timers:**
      - `unlimitedTimers = true` -> `phaseDeadlineEpochMs == null`, deadline checker does nothing
      - `unlimitedTimers = false` -> `checkDeadline(nowMs)` after `initPlanSeconds` auto-fills a fallback valid plan (`done` / starter script) for any non-submitted human seat; after `planRevSeconds` in `REVISION` auto-starts `EXECUTING` with player's saved plan

- [ ] **Step 2 (GREEN): Implement `BotPlanLibrary`, DTOs, `RoomViewProjection`, `GameSession`, `RoomManager`**

- [ ] **Step 3: Run bot & room tests**
  Run: `.\apps\server\gradlew.bat -p apps/server test --tests "com.hexscript.bot.*" --tests "com.hexscript.room.*" --no-daemon`
  Expected: All bot and room unit tests PASS.

---

### Task 5: REST + STOMP WebSocket API, Channel Security, `TurnScheduler` & Legacy Package Removal

**Files:**
- Create:
  - `apps/server/src/main/java/com/hexscript/config/SeatTokenChannelInterceptor.java`
  - `apps/server/src/main/java/com/hexscript/config/WebSocketConfig.java`
  - `apps/server/src/main/java/com/hexscript/config/CorsConfig.java`
  - `apps/server/src/main/java/com/hexscript/room/TurnScheduler.java`
  - `apps/server/src/main/java/com/hexscript/api/RoomRestController.java`
  - `apps/server/src/main/java/com/hexscript/api/RoomWebSocketController.java`
  - `apps/server/src/main/java/com/hexscript/api/GlobalExceptionHandler.java`
- Delete Legacy Packages & Old Stubs:
  - Remove `apps/server/src/main/java/{AST,Exception,GameProcess,Graph,Parser,Sever,Tokenizer}`
  - Remove old root-package test files in `apps/server/src/test/java/*.java` (now fully replaced by `com.hexscript.*` suites!)

- [ ] **Step 1 (GREEN): Implement `SeatTokenChannelInterceptor`, `WebSocketConfig`, `CorsConfig`**
  - STOMP `CONNECT`: reads `X-Seat-Token` native header -> calls `roomManager.resolveSeat(token)` -> sets `Principal` (`SeatPrincipal(roomId, seatIndex, token)`) on STOMP session accessor; rejects connection (`IllegalArgumentException` / `MessagingException`) if missing or invalid token!
  - STOMP `SEND`: checks `destination` matches `/app/rooms/{roomId}/...` for the authenticated `Principal`'s `roomId`.
  - STOMP `SUBSCRIBE`: permits `/user/queue/state` and `/user/queue/errors`; blocks subscribing to another room's destination.

- [ ] **Step 2 (GREEN): Implement `RoomRestController`, `RoomWebSocketController`, `GlobalExceptionHandler`, `TurnScheduler`**
  - REST endpoints (`RoomRestController`):
    - `POST /api/rooms` -> creates room (`1P_BOT` or `2P_ONLINE`, `GameConfig`, `botDifficulty`), returns `{ roomId, seatToken, seatIndex: 0, mode, phase }` (`201 Created`)
    - `POST /api/rooms/{roomId}/join` -> joins `2P_ONLINE` room as Seat 1, pushes updated `PlayerRoomView` to connected players, returns `{ roomId, seatToken, seatIndex: 1, mode, phase }`
    - `GET /api/rooms/{roomId}` (header `X-Seat-Token`) -> returns `PlayerRoomView` (401/403 on bad token, 404 on unknown room)
    - `POST /api/plans/validate` (`{ script }`) -> returns `SyntaxCheckResponse(boolean valid, List<SyntaxDiagnostic> diagnostics)` (`200 OK`)
  - WebSocket STOMP `@MessageMapping` (`RoomWebSocketController`):
    - `/rooms/{roomId}/plan` (`PlanSubmitRequest { script }`) -> validates & applies initial plan or revision plan; on error sends `SyntaxCheckResponse` / error message only to `/user/queue/errors` of caller; on success broadcasts per-seat `PlayerRoomView` to each connected seat via `/user/queue/state`
    - `/rooms/{roomId}/turn/execute` -> starts executing human turn if in `REVISION`, broadcasts state
    - `/rooms/{roomId}/turn/auto-play` -> updates caller's `autoPlay`, broadcasts state
    - `/rooms/{roomId}/playback` -> updates room `paused` / `speed`, broadcasts state
    - `/rooms/{roomId}/sync` -> pushes current `PlayerRoomView` to caller via `/user/queue/state`
  - `TurnScheduler`:
    - Scheduled fixed-delay task (`100ms`) iterating active rooms in `RoomManager`:
      - Checks `session.checkDeadline(System.currentTimeMillis())` when `unlimitedTimers == false`
      - If `phase == EXECUTING` and not `paused` and `now - lastTickMs >= speed.intervalMs()`: calls `session.stepExecution()` and pushes updated `PlayerRoomView` via `SimpMessagingTemplate.convertAndSendToUser` to both seats' `seatToken` principals! (When `speed == INSTANT`, loops bounded actions in one tick.)

- [ ] **Step 3: Remove legacy packages (`Sever`, `GameProcess`, `AST`, `Parser`, `Tokenizer`, `Graph`, `Exception`) and old broken test classes**
  Verify every test case from `PlanTokenizerTest`, `ParserTest`, `ParserSyntaxTest`, `PlanTreeTest`, `callVariableTest` has been ported to `src/test/java/com/hexscript/**` first, then remove legacy folders.

- [ ] **Step 4: Compile & run all existing tests**
  Run: `.\apps\server\gradlew.bat -p apps/server test bootJar --no-daemon`
  Expected: `BUILD SUCCESSFUL` with 0 failures.

---

### Task 6: Spring Boot + STOMP Integration Tests, CI Upgrade & Spec Sync

**Files:**
- Create:
  - `apps/server/src/test/java/com/hexscript/api/RoomRestControllerTest.java`
  - `apps/server/src/test/java/com/hexscript/api/StompMultiRoomIntegrationTest.java`
- Modify:
  - `.github/workflows/ci.yml`
  - `docs/language-spec.md`

- [ ] **Step 1 (RED -> GREEN): Write `RoomRestControllerTest` (`MockMvc` / `@SpringBootTest`) and `StompMultiRoomIntegrationTest` (`@SpringBootTest(webEnvironment = RANDOM_PORT)`)**
  Test end-to-end over real WebSocket STOMP frames (`WebSocketStompClient`):
  1. **1P vs Bot lifecycle:** `POST /api/rooms` (`ONE_PLAYER_BOT`), connect STOMP with `X-Seat-Token`, subscribe `/user/queue/state`, submit initial plan over `/app/rooms/{roomId}/plan`, click execute `/app/rooms/{roomId}/turn/execute`, verify human & bot turns progress and `PlayerRoomView` updates arrive on `/user/queue/state` with Bot's plan NEVER exposed.
  2. **2P Online Fog-of-War & Plan Privacy:** Create room (`TWO_PLAYER_ONLINE`), join Seat 1, connect two independent STOMP clients (Seat 0 and Seat 1), subscribe both to `/user/queue/state`, submit distinct secret scripts (`secretVar0 = 111; done`, `secretVar1 = 222; done`), verify Seat 0 NEVER receives Seat 1's script OR distant un-scouted opponent tiles (`visibility == "FOG"`, `deposit == null`), and vice versa.
  3. **Security Isolation:** Verify STOMP `CONNECT` with invalid `X-Seat-Token` fails, REST `GET /api/rooms/{roomId}` rejects wrong `X-Seat-Token` with 403/401, and Seat 0 cannot submit plans to another room.
  4. **Syntax Validation Diagnostics:** `POST /api/plans/validate` and WebSocket plan submission return exact `line`/`column` diagnostics on malformed script without mutating game state.
  5. **Timer Fallback (`unlimitedTimers = false`):** Short timer (`initPlanSeconds = 1`, `planRevSeconds = 1`) auto-submits fallback plan / auto-executes turn without deadlock.

- [ ] **Step 2: Fix minor documentation drift in `docs/language-spec.md`**
  - Align `WhileStatement` rule name consistently between `Statement` and rule definition.
  - Clarify `nearby <dir>` inspects the nearest **opponent-owned** region along `<dir>`.
  - Label the shortened `ConstructionPlan.txt` excerpt explicitly as an excerpt.

- [ ] **Step 3: Upgrade `.github/workflows/ci.yml`**
  - Replace the Phase 0 subset `--tests` commands with full gate:
    `./gradlew test bootJar --no-daemon`
  - Rename `server-baseline` job cleanly (e.g., `server-ci`: `Backend Build, Full Test Suite & Packaging`).

- [ ] **Step 4: Run Full Verification Gate**
  Run: `.\apps\server\gradlew.bat -p apps/server clean test bootJar --no-daemon`
  Expected: 100% tests pass (0 failed, 0 skipped), `bootJar` succeeds, `git status` shows clean tracked changes (and zero modifications to `AllPlanTestFiles/*.txt`).

---

### Execution Handoff Note
After plan approval: implement strictly task-by-task on `main` (user-authorized) with TDD (`RED -> GREEN -> REFACTOR`), run final code review and full `./gradlew clean test bootJar --no-daemon` verification before pushing `main` to GitHub (`gh` CI check green).
