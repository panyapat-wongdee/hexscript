# HexScript Construction Plan Language Specification

HexScript players control their **City Crew** indirectly by writing a **Construction Plan**—a procedural script compiled into an AST and executed step-by-step inside a metered sandbox on each turn.

```mermaid
flowchart LR
    Src["HexScript Source (<= 32 KiB)"] --> Tok["PlanTokenizer (<= 8,192 tokens)"]
    Tok --> Parse["PlanParser (Recursive Descent, depth <= 32)"]
    Parse -- "Syntax Error" --> Diag["SyntaxDiagnostic[] (line, col, message)"]
    Parse -- "Valid" --> AST["Immutable PlanProgram AST"]
    AST --> Exec["PlanExecutor + Metered GameContext"]
    Exec -- "Statement / Sensor / Expr / Budget Meters" --> Engine["GameEngine (HexGrid + Terrain + Interest)"]
    Engine --> Proj["RoomViewProjection (Fog-of-War Isolation)"]
    Proj --> Out["STOMP /user/queue/state (SNAPSHOT / DELTA)"]
```

---

## 1. Lexical Elements

- **Comments:** `#` starts a single-line comment until the end of the line.
- **Identifiers:** Start with a letter (`a-z`, `A-Z`), followed by letters, digits, or `_`. Variables hold integer values and default to `0` before assignment.
- **Numbers:** Non-negative integer literals (`0`, `25`, `100`).
- **Single-character & Multi-character Symbols:** `+`, `-`, `*`, `/`, `%`, `^`, `!`, `==`, `!=`, `<`, `<=`, `>`, `>=`, `&&`, `||`, `(`, `)`, `{`, `}`, `,`, `=`.

---

## 2. Grammar Summary (from `PlanParser.java`)

```ebnf
Plan           := Statement+
Statement      := Block | IfStatement | WhileStatement | Command
Block          := "{" Statement* "}"
IfStatement    := "if" "(" Expr ")" "then" Statement ("else" Statement)?
WhileStatement := "while" "(" Expr ")" Statement
Command        := Action | Assignment | "log" Expr
Assignment     := Identifier "=" Expr
```

### Control Flow Truthiness
- Any `Expr` evaluating to **greater than `0`** (`> 0`) is treated as truthy (`then` branch or continue `while` loop); `<= 0` is falsy (`else` branch or exit `while`).

---

## 3. Directions & Actions

### Directions (`Dir`)
Hexagonal movement and targeting support 6 directions (`1`–`6`):
`1 = up` | `2 = upright` | `3 = downright` | `4 = down` | `5 = downleft` | `6 = upleft`

### Actions
| Action | Syntax | Cost | Behavior |
| --- | --- | --- | --- |
| **Move** | `move <dir>` / `move(<expr>)` | `1` budget | Moves the City Crew one hex tile in `<dir>` (or direction code `1..6`; out-of-range codes are safe 0-cost no-ops). Blocked by map edges, opponent-owned tiles, or `OBSTACLE` terrain (the `1`-budget fee is still charged). |
| **Invest** | `invest <expr>` | `1 + amount` | Deposits `<expr>` from player budget into the current tile (claims neutral tiles up to `maxdeposit`). |
| **Collect** | `collect <expr>` | `1` budget | Withdraws `<expr>` from the current owned tile's deposit into player budget. Draining a tile to `0` forfeits ownership; draining your own City Center to `0` triggers immediate self-defeat. |
| **Shoot** | `shoot <dir> <expr>` / `shoot(<dirExpr>, <expr>)` | `1 + power` | Attacks the adjacent tile in `<dir>` (or direction code `1..6`; out-of-range codes are safe 0-cost no-ops) with power `<expr>`, reducing its deposit / defeating a City Center. `OBSTACLE` tiles absorb the shot without refund. |
| **Relocate** | `relocate` | `5 * dist + 10` | Moves the player's City Center to the City Crew's current owned position; fails and ends the turn if unowned or unaffordable. |
| **Log** | `log <expr>` | `0` | Emits a `LOG` event (max `10` per turn) visible to the script owner and open observers (opted-in spectators & `GAME_OVER`). |
| **Done** | `done` | `0` | Ends execution for the current turn immediately. |

### Terrain Types (when `enableTerrain` is enabled)
- **`NORMAL` (`0`):** Standard hex tile with baseline compound interest.
- **`GOLD_VEIN` (`1`):** Doubles the effective compound interest rate (`2x`) on that tile.
- **`OBSTACLE` (`2`):** Impassable mountain tile (`canmove <dir>` returns `0`, `move` is blocked after paying the `1`-budget fee, and `shoot` is absorbed without damage). When `fogOfWar` is enabled, radar queries (`opponent`, `nearby`) stop at obstacles; when `fogOfWar` is disabled, radar sees past obstacles.
- **`FORTRESS` (`3`):** Halves incoming `shoot` damage (`max(1, amount / 2)`).
- **`WATCHTOWER` (`4`):** Expands Fog-of-War vision to hex distance `<= 3` around the owned watchtower.
- **`RUIN` (`5`):** Grants a one-time `+500` budget bounty to the first player whose City Crew steps onto it, then reverts to `NORMAL`.

### Territory Control, Turn Pacing & Script Safety Limits
- **Territory Control Win:** When `territoryWinPercent` (`40..90`, default `55` in Standard) is configured, owning at least that percentage of non-obstacle tiles at the end of `2` consecutive full rounds starting from `turn >= 6` wins the match (`TERRITORY_CONTROL`).
- **Turn Action Cap (`maxActionsPerTurn`):** Limits crew actions (`move`, `invest`, `collect`, `shoot`, `relocate`) per turn (default `10`, range `1..100`, or `0` for unlimited). `done` and `log` do not consume an action. Reaching the per-turn quota cleanly ends the turn with a `DONE` event.
- **2-Player Fairness:** 2-player matches generate 180° point-symmetric spawns (`(r, c)` vs `(rows - 1 - r, cols - 1 - c)`) and grant Seat 2 (`seatIndex = 1`) a configurable starting budget bonus (`secondPlayerBudgetBonusPct`, default `10%`, range `0..50%`) to offset first-player advantage.
- **Safety Limits:** Scripts are capped at `32,768` characters, `8,192` tokens, `128` chained binary operators, `32` AST nesting depth, `128` distinct user variables per seat, `5,000` sensor evaluations (`opponent`, `nearby`, `canmove`, `random`, `ownedcount`) per action (`25,000` per turn), and `50,000` AST expression evaluations per action (`250,000` per turn).

---

## 4. Built-in Read-Only Variables & Info Expressions

### Special Variables (assignments to these are ignored)
| Identifier | Meaning |
| --- | --- |
| `rows`, `cols` | Territory dimensions (`m` rows × `n` columns) |
| `currow`, `curcol` | Current City Crew coordinates |
| `budget` | Current player's remaining budget |
| `deposit` | Deposit on the tile where the City Crew currently stands |
| `int` | Integer-truncated effective interest rate (%) on the City Crew's current tile for the current `turn` (`0` if `deposit < 1` or `turn < 1`; doubled on `GOLD_VEIN`) |
| `maxdeposit` | Configured maximum deposit per tile |
| `random` | Non-negative pseudo-random integer |
| `turn` | Current 1-based match round (`0` before first turn) |
| `centerrow`, `centercol` | Current 0-based coordinates of your City Center |
| `terrain` | Terrain code at current crew tile (`0`=NORMAL, `1`=GOLD_VEIN, `2`=OBSTACLE, `3`=FORTRESS, `4`=WATCHTOWER, `5`=RUIN) |
| `owner` | Owner code at current crew tile (`0`=unowned, `1`=you, `2`=enemy) |
| `centerdeposit` | Current deposit (HP) of your City Center |
| `ownedcount` | Total number of tiles you currently own |

### Info Expressions & Math Helpers
- `opponent`: Encodes distance and direction to the closest opponent-owned region as `10 * distance + dirCode` (`dirCode` in `1..6`; returns `0` if none exists). When `fogOfWar` is enabled, rays stop at `OBSTACLE` tiles and only detect opponent regions inside the viewer's vision set (owned + adjacent + Watchtower radius 3 + crew + neighbors).
- `nearby <dir>` / `nearby(<expr>)`: Inspects the nearest **opponent-owned** region along ray `<dir>` and returns `100 * distance + floor(log10(max(1, deposit)))` (returns `0` if none exists along that ray; when `fogOfWar` is enabled, respects vision and stops at `OBSTACLE` tiles).
- `canmove <dir>` / `canmove(<expr>)`: Returns `1` if stepping 1 hex in `<dir>` is in-bounds, not an `OBSTACLE`, and not owned by an opponent; otherwise `0`.
- Prefix `-<expr>`: Unary negation (`-Integer.MIN_VALUE` throws `EvalError`).
- `min(a, b)`, `max(a, b)`, `abs(a)`: 32-bit integer math helpers (`abs(Integer.MIN_VALUE)` throws `EvalError`).

---

## 5. Operators (Precedence High → Low)

1. `( Expr )`, `min(a, b)`, `max(a, b)`, `abs(a)` — Grouping & math functions
2. `^` — Exponentiation (right-associative)
3. `!`, `-` — Logical NOT (`1` if `<= 0`, else `0`) and unary negation (`-expr`)
4. `*`, `/`, `%` — Multiplication, integer division, modulo (left-associative)
5. `+`, `-` — Addition, subtraction (left-associative)
6. `<`, `<=`, `>`, `>=` — Relational comparisons (`1` or `0`)
7. `==`, `!=` — Equality comparisons (`1` or `0`)
8. `&&` — Short-circuit logical AND (`left <= 0 ? 0 : right > 0 ? 1 : 0`)
9. `||` — Short-circuit logical OR (`left > 0 ? 1 : right > 0 ? 1 : 0`)

---

## 6. Example Construction Plan

```text
# Idiomatic HexScript v2 starter: compound economy + dynamic radar hunter
t = t + 1
if (deposit > 120) then collect (deposit / 4)
else if (budget >= 40 && deposit < maxdeposit) then invest min(budget - 1, 40)

opp = opponent
if (opp > 0) then {
  dist = opp / 10
  dir = opp % 10
  if (dist == 1) then {
    scan = nearby(dir)
    dmg = 10 ^ (scan % 100 + 1)
    if (budget > dmg) then {
      log dmg
      shoot(dir, dmg)
    }
  } else if (canmove(dir) && budget >= 20) then {
    move(dir)
    if (deposit == 0 && budget >= 30) then invest 25
  }
} else {
  dir = (random % 6) + 1
  if (canmove(dir) && budget >= 30) then {
    move(dir)
    invest min(budget - 1, 25)
  } else done
}
```
