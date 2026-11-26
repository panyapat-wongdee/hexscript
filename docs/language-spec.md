# HexScript Construction Plan Language Specification

HexScript players control their **City Crew** indirectly by writing a **Construction Plan**—a procedural script executed step-by-step on each turn.

---

## 1. Lexical Elements

- **Comments:** `#` starts a single-line comment until the end of the line.
- **Identifiers:** Start with a letter (`a-z`, `A-Z`), followed by letters, digits, or `_`. Variables hold integer values and default to `0` before assignment.
- **Numbers:** Non-negative integer literals (`0`, `25`, `100`).
- **Single-character Symbols:** `+`, `-`, `*`, `/`, `%`, `^`, `(`, `)`, `{`, `}`, `=`.

---

## 2. Grammar Summary (from `PlanParser.java`)

```ebnf
Plan           := Statement+
Statement      := Block | IfStatement | WhileStatement | Command
Block          := "{" Statement* "}"
IfStatement    := "if" "(" Expr ")" "then" Statement "else" Statement
WhileStatement := "while" "(" Expr ")" Statement
Command        := Action | Assignment
Assignment     := Identifier "=" Expr
```

### Control Flow Truthiness
- Any `Expr` evaluating to **greater than `0`** (`> 0`) is treated as truthy (`then` branch or continue `while` loop); `<= 0` is falsy (`else` branch or exit `while`).

---

## 3. Directions & Actions

### Directions (`Dir`)
Hexagonal movement and targeting support 6 directions:
`up` | `down` | `upleft` | `upright` | `downleft` | `downright`

### Actions
| Action | Syntax | Behavior |
| --- | --- | --- |
| **Move** | `move <dir>` | Moves the City Crew one hex tile in `<dir>` (costs movement budget). |
| **Invest** | `invest <expr>` | Deposits `<expr>` from player budget into the current tile (claims neutral tiles). |
| **Collect** | `collect <expr>` | Withdraws `<expr>` from the current owned tile's deposit into player budget. |
| **Shoot** | `shoot <dir> <expr>` | Attacks the adjacent tile in `<dir>` with power `<expr>`, reducing its deposit / defeating a City Center. |
| **Relocate** | `relocate` | Moves the player's City Center to the City Crew's current position (distance-scaled cost). |
| **Done** | `done` | Ends execution for the current turn immediately. |

---

## 4. Built-in Read-Only Variables & Info Expressions

### Special Variables (assignments to these are ignored)
| Identifier | Meaning |
| --- | --- |
| `rows`, `cols` | Territory dimensions (`m` rows × `n` columns) |
| `currow`, `curcol` | Current City Crew coordinates |
| `budget` | Current player's remaining budget |
| `deposit` | Deposit on the tile where the City Crew currently stands |
| `int` | Current region interest percentage factor |
| `maxdeposit` | Configured maximum deposit per tile |
| `random` | Non-negative pseudo-random integer |

### Info Expressions
- `opponent`: Encodes distance/direction to the closest visible opponent-owned region (returns `0` if none visible).
- `nearby <dir>`: Inspects the nearest **opponent-owned** region along ray `<dir>` (returns `0` if none exists along that ray).

---

## 5. Arithmetic Operators (Precedence High → Low)

1. `( Expr )` — Grouping
2. `^` — Exponentiation (right-associative)
3. `*`, `/`, `%` — Multiplication, integer division, modulo (left-associative)
4. `+`, `-` — Addition, subtraction (left-associative)

---

## 6. Example Construction Plan (Excerpt)

Excerpt from `apps/server/src/ConstructionPlan.txt` (adjacent-target directions condensed):

```text
t = t + 1  # keeping track of the turn number
m = 0      # number of random moves
while (deposit) { # still our region
  if (deposit - 100)
  then collect (deposit / 4)
  else if (budget - 25) then invest 25
  else {}
  if (budget - 100) then {} else done

  opponentLoc = opponent
  if (opponentLoc / 10 - 1) then
    if (opponentLoc % 10 - 5) then move downleft
    else if (opponentLoc % 10 - 4) then move down
    else if (opponentLoc % 10 - 3) then move downright
    else if (opponentLoc % 10 - 2) then move upleft
    else if (opponentLoc % 10 - 1) then move upright
    else move up
  else if (opponentLoc) then {
    cost = 10 ^ (nearby up % 100 + 1)
    if (budget - cost) then shoot up cost else {}
  } else {
    dir = random % 6
    if (dir - 4) then move upleft
    else if (dir - 3) then move downleft
    else if (dir - 2) then move down
    else if (dir - 1) then move downright
    else if (dir) then move upright
    else move up
    m = m + 1
  }
}
if (budget - 1) then invest 1 else {}
```
