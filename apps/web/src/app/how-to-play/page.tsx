import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowLeft,
  BookOpen,
  Code2,
  Compass,
  EyeOff,
  GitBranch,
  ImageIcon,
  Radar,
  Target,
} from "lucide-react";
import { GuideSidebar } from "@/components/how-to-play/GuideSidebar";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "How to Play & HexScript Reference",
  description: "Complete HexScript v2 language reference, terrain rules, Fog of War guide, and match lifecycle.",
};

const GUIDE_SECTIONS = [
  { id: "overview", step: "01", label: "Game Overview" },
  { id: "match-flow", step: "02", label: "Match Flow & Fog" },
  { id: "actions", step: "03", label: "Commands & Directions" },
  { id: "syntax", step: "04", label: "Syntax & Grammar" },
  { id: "radar", step: "05", label: "Variables & Radar" },
  { id: "gallery", step: "06", label: "Visual Walkthrough" },
] as const;

const MATCH_PHASES = [
  {
    phase: "LOBBY",
    summary:
      "Room is open. Solo Bot matches start right away; 2P Online waits for a second player to join.",
  },
  {
    phase: "INIT_PLANNING",
    summary:
      "Both players write and submit their opening script for free (0 revision cost) before Turn 1 starts.",
  },
  {
    phase: "REVISION",
    summary:
      "Before your turn runs, tweak your script (costs revCost budget), keep it as-is for free, or turn on Auto-Play.",
  },
  {
    phase: "EXECUTING",
    summary:
      "Your script runs step-by-step on the board at your chosen playback speed (X1, X2, X4, or INSTANT).",
  },
  {
    phase: "GAME_OVER",
    summary:
      "The match ends when a City Center hits 0 deposit, a player holds Territory Control for 2 consecutive rounds (from Turn 6+), or the Turn Limit is reached.",
  },
] as const;

const DIRECTIONS = [
  { keyword: "up", code: 1, delta: "North" },
  { keyword: "upright", code: 2, delta: "North-East" },
  { keyword: "downright", code: 3, delta: "South-East" },
  { keyword: "down", code: 4, delta: "South" },
  { keyword: "downleft", code: 5, delta: "South-West" },
  { keyword: "upleft", code: 6, delta: "North-West" },
] as const;

const ACTIONS = [
  {
    name: "move <dir> / move(d)",
    cost: "1 budget",
    behavior:
      "Moves your City Crew 1 hex in <dir> (or direction code 1..6). Blocked by map edges, enemy tiles, or OBSTACLE terrain.",
  },
  {
    name: "invest <expr>",
    cost: "1 + amount",
    behavior:
      "Spends <expr> budget to boost the current tile's deposit (up to maxdeposit) and claims neutral tiles.",
  },
  {
    name: "collect <expr>",
    cost: "1 (gains amount)",
    behavior:
      "Pulls <expr> deposit from your current tile into your budget. Don't drain your own City Center to 0!",
  },
  {
    name: "shoot <dir> <expr> / shoot(d, expr)",
    cost: "1 + power",
    behavior:
      "Blasts the adjacent hex in <dir> (or direction code 1..6) with <expr> damage, weakening enemy territory (halved on FORTRESS) or destroying their City Center.",
  },
  {
    name: "relocate",
    cost: "5 * distance + 10",
    behavior:
      "Moves your City Center to your City Crew's current owned tile. Ends your turn if unowned or unaffordable.",
  },
  {
    name: "log <expr>",
    cost: "0",
    behavior:
      "Emits a LOG event (max 10/turn) visible to you and open observers (opted-in spectators & Game Over) in the Action Feed.",
  },
  {
    name: "done",
    cost: "0",
    behavior: "Ends your turn immediately.",
  },
] as const;

const BUILTIN_VARS = [
  { name: "rows", desc: "Map height in hexes (4–30)." },
  { name: "cols", desc: "Map width in hexes (4–30)." },
  {
    name: "currow",
    desc: "Current 0-based row of your City Crew (0 to rows - 1).",
  },
  {
    name: "curcol",
    desc: "Current 0-based column of your City Crew (0 to cols - 1).",
  },
  { name: "budget", desc: "Your spendable gold/budget left." },
  { name: "deposit", desc: "Deposit on the hex your City Crew is standing on." },
  {
    name: "int",
    desc: "Integer-truncated effective interest rate (%) on your Crew's current hex for this turn (doubled on GOLD_VEIN; 0 on turn < 1 or deposit < 1).",
  },
  { name: "maxdeposit", desc: "Max deposit cap allowed on any hex." },
  { name: "random", desc: "Random non-negative integer." },
  { name: "turn", desc: "Current match round number (starts at 1; 0 before match start)." },
  { name: "centerrow", desc: "0-based row of your City Center." },
  { name: "centercol", desc: "0-based column of your City Center." },
  { name: "terrain", desc: "Terrain code at current crew hex (0=NORMAL, 1=GOLD_VEIN, 2=OBSTACLE, 3=FORTRESS, 4=WATCHTOWER, 5=RUIN)." },
  { name: "owner", desc: "Owner code at current crew hex (0=unowned, 1=you, 2=enemy)." },
  { name: "centerdeposit", desc: "Current deposit (HP) of your City Center." },
  { name: "ownedcount", desc: "Total number of tiles you currently own." },
] as const;

const OPERATOR_PRECEDENCE = [
  { level: "1 (Highest)", ops: "( Expr ) · min(a, b) · max(a, b) · abs(a)", notes: "Parentheses and math helpers" },
  { level: "2", ops: "^", notes: "Power / exponent (right-to-left)" },
  { level: "3", ops: "!  -", notes: "Logical NOT (1 if <= 0, else 0) and unary negation (-x)" },
  {
    level: "4",
    ops: "*  /  %",
    notes: "Multiply, integer divide, remainder (left-to-right)",
  },
  { level: "5", ops: "+  -", notes: "Add, subtract (left-to-right)" },
  { level: "6", ops: "<  <=  >  >=", notes: "Relational comparisons (1 or 0)" },
  { level: "7", ops: "==  !=", notes: "Equality comparisons (1 or 0)" },
  { level: "8", ops: "&&", notes: "Short-circuit logical AND" },
  { level: "9 (Lowest)", ops: "||", notes: "Short-circuit logical OR" },
] as const;

const SCREENSHOTS = [
  {
    src: "/howToPlay/main.png",
    title: "Arena Entry",
    caption: "Choose 1P vs Bot or 2P Online from the lobby.",
  },
  {
    src: "/howToPlay/configuration.png",
    title: "Match Rules",
    caption: "Customize map size, starting budget, interest, and turn timers.",
  },
  {
    src: "/howToPlay/constructionPlanP1.png",
    title: "Player 1 Setup",
    caption: "Write Player 1's opening script before Turn 1 begins.",
  },
  {
    src: "/howToPlay/constructionPlanP2.png",
    title: "Player 2 Setup",
    caption: "Private script editor for Player 2 with live error checks.",
  },
  {
    src: "/howToPlay/editPlan.png",
    title: "Turn Revision",
    caption: "Update your strategy mid-game using presets and diagnostics.",
  },
  {
    src: "/howToPlay/territory.png",
    title: "Hex Territory Map",
    caption: "View owned tiles, deposits, City Centers, and your City Crew.",
  },
  {
    src: "/howToPlay/betweenTurn.png",
    title: "Live Combat & Feed",
    caption: "Watch moves, investments, and attacks unfold in real time.",
  },
  {
    src: "/howToPlay/finish.png",
    title: "Victory Screen",
    caption: "Match summary once an enemy City Center falls.",
  },
] as const;

const EXAMPLE_PLAN = `t = t + 1  # track turn number
while (deposit) { # while standing on our tile
  if (deposit - 100)
  then collect (deposit / 4)
  else if (budget - 25) then invest 25
  else {}
  if (budget - 100) then {} else done

  opponentLoc = opponent
  if (opponentLoc / 10 - 1) then
    if (opponentLoc % 10 - 5) then move upleft
    else if (opponentLoc % 10 - 4) then move downleft
    else if (opponentLoc % 10 - 3) then move down
    else if (opponentLoc % 10 - 2) then move downright
    else if (opponentLoc % 10 - 1) then move upright
    else move up
  else if (opponentLoc) then {
    cost = 10 ^ (nearby up % 100 + 1)
    if (budget - cost) then shoot up cost else {}
  } else done
}`;

export default function HowToPlayPage() {
  return (
    <div className="hex-tactical-bg min-h-screen">
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-6 py-10">
        <header className="flex flex-col gap-4 border-b border-border/80 pb-6 sm:flex-row sm:items-center sm:justify-between">
          <h1 className="text-3xl font-bold tracking-tight text-foreground">
            How to Play HexScript
          </h1>

          <div className="flex items-center gap-2">
            <Link
              href="/puzzles"
              className={cn(buttonVariants({ variant: "outline" }))}
            >
              Puzzles
            </Link>
            <Link
              href="/"
              className={cn(buttonVariants({ variant: "outline" }))}
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Lobby
            </Link>
          </div>
        </header>

        <div className="grid gap-8 lg:grid-cols-[240px_1fr] lg:items-start">
          <GuideSidebar sections={GUIDE_SECTIONS} />

          <div className="min-w-0 space-y-10">
            <section id="overview" className="scroll-mt-8 space-y-4">
              <div className="flex items-center gap-2">
                <Target className="h-5 w-5 text-primary" />
                <h2 className="text-xl font-semibold tracking-tight">
                  1. Game Overview &amp; Objective
                </h2>
              </div>

              <div className="grid gap-4 md:grid-cols-3">
                <Card className="bg-card/85">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">
                      Program Your Strategy
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Instead of clicking moves manually each turn, you write a{" "}
                      <strong className="text-foreground">
                        Construction Plan
                      </strong>{" "}
                      script. Every turn, your script commands your City Crew
                      automatically.
                    </p>
                  </CardContent>
                </Card>

                <Card className="bg-card/85">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">
                      Base &amp; Crew
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Your{" "}
                      <strong className="text-foreground">City Center</strong>{" "}
                      is your main base. Your{" "}
                      <strong className="text-foreground">City Crew</strong>{" "}
                      starts there and explores the hex map to claim land, farm
                      deposits, and attack enemies.
                    </p>
                  </CardContent>
                </Card>

                <Card className="bg-card/85">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">Win Condition</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Destroy the enemy{" "}
                      <strong className="text-foreground">City Center</strong>{" "}
                      by knocking its deposit down to <code>0</code> with{" "}
                      <code>shoot</code>—or win via{" "}
                      <strong className="text-foreground">Territory Control</strong>{" "}
                      (holding the configured % for 2 rounds from Turn 6) or{" "}
                      <strong className="text-foreground">Turn Limit</strong>{" "}
                      tie-breaker.
                    </p>
                  </CardContent>
                </Card>
              </div>
            </section>

            <section
              id="match-flow"
              className="scroll-mt-8 space-y-6 border-t border-border/60 pt-8"
            >
              <div className="flex items-center gap-2">
                <GitBranch className="h-5 w-5 text-primary" />
                <h2 className="text-xl font-semibold tracking-tight">
                  2. Match Flow &amp; Fog-of-War
                </h2>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                {MATCH_PHASES.map((item, idx) => (
                  <Card key={item.phase} className="bg-card/85">
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between">
                        <Badge
                          variant="outline"
                          className="font-mono text-[11px]"
                        >
                          {item.phase}
                        </Badge>
                        <span className="font-mono text-xs text-muted-foreground">
                          0{idx + 1}
                        </span>
                      </div>
                    </CardHeader>
                    <CardContent>
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {item.summary}
                      </p>
                    </CardContent>
                  </Card>
                ))}
              </div>

              <Card className="bg-card/85">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <EyeOff className="h-4 w-4 text-primary" />
                    Fog-of-War &amp; Privacy Rules
                  </CardTitle>
                  <CardDescription>
                    What you can see on the battlefield depends on the game
                    mode.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4 text-xs text-muted-foreground md:grid-cols-3">
                  <div className="space-y-1 rounded-lg border border-border bg-background/60 p-3">
                    <p className="font-semibold text-foreground">
                      1P vs Bot (Open Map or Fog Practice)
                    </p>
                    <p>
                      Open map by default so you can tune scripts against AI
                      bots, with an optional <strong>Fog of War (Practice)</strong>{" "}
                      toggle to rehearse 2P scouting solo.
                    </p>
                  </div>
                  <div className="space-y-1 rounded-lg border border-border bg-background/60 p-3">
                    <p className="font-semibold text-foreground">
                      2P Online Vision
                    </p>
                    <p>
                      You only see tiles you own plus hexes right next to your
                      territory or City Crew (expanded to radius 3 around owned{" "}
                      <code>WATCHTOWER</code> tiles). Unscouted areas appear as{" "}
                      <code>FOG</code> / <code>HIDDEN</code>. Opted-in{" "}
                      <strong>Spectator Mode</strong> rooms allow open-observer
                      viewing while keeping scripts private until Game Over.
                    </p>
                  </div>
                  <div className="space-y-1 rounded-lg border border-border bg-background/60 p-3">
                    <p className="font-semibold text-foreground">
                      Hidden Rival Info
                    </p>
                    <p>
                      Enemy scripts, budgets, and moves in the fog stay hidden
                      until your scouts spot them.
                    </p>
                  </div>
                </CardContent>
              </Card>
            </section>

            <section
              id="actions"
              className="scroll-mt-8 space-y-4 border-t border-border/60 pt-8"
            >
              <div className="flex items-center gap-2">
                <Compass className="h-5 w-5 text-primary" />
                <h2 className="text-xl font-semibold tracking-tight">
                  3. Commands &amp; Hex Directions
                </h2>
              </div>

              <Card className="bg-card/85">
                <CardHeader>
                  <CardTitle className="text-base">6 Hex Directions</CardTitle>
                  <CardDescription>
                    Used by <code>move</code>, <code>shoot</code>, and{" "}
                    <code>nearby</code>, and returned as codes <code>1–6</code>{" "}
                    by <code>opponent</code>.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                    {DIRECTIONS.map((dir) => (
                      <div
                        key={dir.keyword}
                        className="flex flex-col gap-1 rounded-md border border-border bg-background/60 px-3 py-2 text-xs"
                      >
                        <code className="font-mono font-semibold text-primary">
                          {dir.keyword}
                        </code>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          #{dir.code} · {dir.delta}
                        </span>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              <Card className="bg-card/85">
                <CardHeader>
                  <CardTitle className="text-base">
                    Actions &amp; Costs
                  </CardTitle>
                  <CardDescription>
                    Every move, economy action, or shot spends budget.
                  </CardDescription>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-muted-foreground">
                        <th className="py-2 pr-4 font-medium">Command</th>
                        <th className="py-2 pr-4 font-medium">Cost</th>
                        <th className="py-2 font-medium">What it does</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {ACTIONS.map((action) => (
                        <tr key={action.name}>
                          <td className="whitespace-nowrap py-2.5 pr-4 font-mono text-primary">
                            {action.name}
                          </td>
                          <td className="whitespace-nowrap py-2.5 pr-4 font-mono text-foreground">
                            {action.cost}
                          </td>
                          <td className="py-2.5 text-muted-foreground">
                            {action.behavior}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </CardContent>
              </Card>
            </section>

            <section
              id="syntax"
              className="scroll-mt-8 space-y-4 border-t border-border/60 pt-8"
            >
              <div className="flex items-center gap-2">
                <Code2 className="h-5 w-5 text-primary" />
                <h2 className="text-xl font-semibold tracking-tight">
                  4. HexScript Syntax &amp; Grammar
                </h2>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <Card className="bg-card/85">
                  <CardHeader>
                    <CardTitle className="text-base">
                      Grammar &amp; Control Flow
                    </CardTitle>
                    <CardDescription>
                      Runs top-to-bottom each turn up to{" "}
                      <code>maxStatementsPerTurn</code>.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <pre className="overflow-x-auto rounded-lg border border-border bg-background/80 p-3 font-mono text-xs leading-relaxed text-foreground">
{`Plan           := Statement+
Statement      := Block | IfStatement | WhileStatement | Command
Block          := "{" Statement* "}"
IfStatement    := "if" "(" Expr ")" "then" Statement ("else" Statement)?
WhileStatement := "while" "(" Expr ")" Statement
Command        := Action | Assignment | "log" Expr
Assignment     := Identifier "=" Expr`}
                    </pre>
                    <ul className="space-y-1.5 text-xs text-muted-foreground">
                      <li>
                        <strong className="text-foreground">
                          True / False:
                        </strong>{" "}
                        Values <code>&gt; 0</code> are true (runs{" "}
                        <code>then</code> / keeps looping); <code>&lt;= 0</code>{" "}
                        is false (runs <code>else</code> / exits loop).
                      </li>
                      <li>
                        <strong className="text-foreground">if / else:</strong>{" "}
                        <code>then</code> is required; <code>else</code> is
                        optional in HexScript v2! Also supports dynamic
                        direction expressions (<code>move(d)</code>,{" "}
                        <code>shoot(d, amt)</code>, <code>nearby(d)</code>,{" "}
                        <code>canmove(d)</code>) and private <code>log x</code>.
                      </li>
                      <li>
                        <strong className="text-foreground">Comments:</strong>{" "}
                        <code>#</code> starts a single-line comment.
                      </li>
                      <li>
                        <strong className="text-foreground">Variables:</strong>{" "}
                        Start at <code>0</code> and keep their value across
                        turns.
                      </li>
                    </ul>
                  </CardContent>
                </Card>

                <Card className="bg-card/85">
                  <CardHeader>
                    <CardTitle className="text-base">
                      Operators &amp; Precedence (High → Low)
                    </CardTitle>
                    <CardDescription>
                      Whole-number math (integer division drops decimals).
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-border text-muted-foreground">
                            <th className="py-2 pr-3 font-medium">Priority</th>
                            <th className="py-2 pr-3 font-medium">Operators</th>
                            <th className="py-2 font-medium">Notes</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {OPERATOR_PRECEDENCE.map((row) => (
                            <tr key={row.level}>
                              <td className="py-2.5 pr-3 font-medium text-foreground">
                                {row.level}
                              </td>
                              <td className="py-2.5 pr-3 font-mono text-primary">
                                {row.ops}
                              </td>
                              <td className="py-2.5 text-muted-foreground">
                                {row.notes}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </section>

            <section
              id="radar"
              className="scroll-mt-8 space-y-4 border-t border-border/60 pt-8"
            >
              <div className="flex items-center gap-2">
                <Radar className="h-5 w-5 text-primary" />
                <h2 className="text-xl font-semibold tracking-tight">
                  5. Built-in Variables &amp; Radar
                </h2>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <Card className="bg-card/85">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <BookOpen className="h-4 w-4 text-primary" />
                      Built-in Read-Only Variables
                    </CardTitle>
                    <CardDescription>
                      Live match stats you can read anytime (writes are ignored).
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="grid gap-2 sm:grid-cols-2">
                    {BUILTIN_VARS.map((variable) => (
                      <div
                        key={variable.name}
                        className="rounded-md border border-border bg-background/60 p-2.5"
                      >
                        <code className="font-mono text-xs font-semibold text-primary">
                          {variable.name}
                        </code>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {variable.desc}
                        </p>
                      </div>
                    ))}
                  </CardContent>
                </Card>

                <Card className="bg-card/85">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Radar className="h-4 w-4 text-primary" />
                      Radar &amp; Starter Script
                    </CardTitle>
                    <CardDescription>
                      Scan for enemies in all 6 directions using{" "}
                      <code>opponent</code> and <code>nearby &lt;dir&gt;</code>.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4 text-xs">
                    <div className="space-y-1.5 rounded-lg border border-border bg-background/60 p-3">
                      <code className="font-mono font-semibold text-primary">
                        canmove &lt;dir&gt; · canmove(&lt;expr&gt;)
                      </code>
                      <p className="leading-relaxed text-muted-foreground">
                        Returns <code>1</code> if the adjacent hex in{" "}
                        <code>&lt;dir&gt;</code> is in-bounds, not an{" "}
                        <code>OBSTACLE</code>, and not owned by an opponent, or{" "}
                        <code>0</code> otherwise.
                      </p>
                    </div>

                    <div className="space-y-1.5 rounded-lg border border-amber-500/40 bg-amber-950/15 p-3">
                      <strong className="font-semibold text-amber-300">
                        Map Terrain: Gold Vein, Obstacle, Fortress, Watchtower &amp; Ruin
                      </strong>
                      <p className="leading-relaxed text-muted-foreground">
                        When Map Terrain is enabled, <code>GOLD_VEIN</code>{" "}
                        earns <strong>2×</strong> interest, <code>OBSTACLE</code>{" "}
                        blocks <code>move</code>/<code>shoot</code> (and stops
                        radar rays when Fog of War is active),{" "}
                        <code>FORTRESS</code> halves incoming{" "}
                        <code>shoot</code> damage, <code>WATCHTOWER</code>{" "}
                        expands Fog vision to radius 3, and <code>RUIN</code>{" "}
                        grants a one-time +500 bounty.
                      </p>
                    </div>

                    <div className="space-y-1.5 rounded-lg border border-border bg-background/60 p-3">
                      <strong className="font-semibold text-foreground">
                        Math Helpers: <code>min(a, b)</code> ·{" "}
                        <code>max(a, b)</code> · <code>abs(a)</code>
                      </strong>
                      <p className="leading-relaxed text-muted-foreground">
                        32-bit signed integer helpers for capping investment
                        amounts, clamping values, or measuring coordinate deltas.
                      </p>
                    </div>

                    <div className="space-y-1.5 rounded-lg border border-cyan-500/40 bg-cyan-950/20 p-3">
                      <strong className="font-semibold text-cyan-300">
                        Dry-Run Simulator
                      </strong>
                      <p className="leading-relaxed text-muted-foreground">
                        Click <strong>Simulate</strong> in the Construction Plan
                        IDE to preview your next turn&apos;s trajectory, action
                        steps, and budget delta locally on the board without
                        leaking Fog-of-War tiles.
                      </p>
                    </div>

                    <div className="space-y-1.5 rounded-lg border border-border bg-background/60 p-3">
                      <code className="font-mono font-semibold text-primary">
                        opponent
                      </code>
                      <p className="leading-relaxed text-muted-foreground">
                        Finds the closest enemy tile (within Fog-of-War vision and
                        stopping at Obstacles when Fog of War is enabled) and
                        returns <code>10 * distance + dirCode</code> (<code>1..6</code>{" "}
                        for <code>up..upleft</code>), or <code>0</code> if none
                        in range. Use <code>opponent / 10</code> for distance
                        and <code>opponent % 10</code> for direction.
                      </p>
                    </div>

                    <div className="space-y-1.5 rounded-lg border border-border bg-background/60 p-3">
                      <code className="font-mono font-semibold text-primary">
                        nearby &lt;dir&gt; · nearby(&lt;expr&gt;)
                      </code>
                      <p className="leading-relaxed text-muted-foreground">
                        Checks the closest enemy tile along{" "}
                        <code>&lt;dir&gt;</code> (when Fog of War is enabled,
                        respects vision and stops at Obstacles) and returns{" "}
                        <code>
                          100 * distance + floor(log10(max(1, deposit)))
                        </code>{" "}
                        (or <code>0</code> if clear). Read distance with{" "}
                        <code>nearby dir / 100</code>, deposit digits with{" "}
                        <code>nearby dir % 100</code>, and the next power-of-10
                        upper bound for a lethal shot with{" "}
                        <code>10 ^ (nearby dir % 100 + 1)</code>.
                      </p>
                    </div>

                    <pre className="overflow-x-auto rounded-lg border border-border bg-background/80 p-3 font-mono text-[11px] leading-relaxed text-foreground">
                      {EXAMPLE_PLAN}
                    </pre>
                  </CardContent>
                </Card>
              </div>
            </section>

            <section
              id="gallery"
              className="scroll-mt-8 space-y-4 border-t border-border/60 pt-8"
            >
              <div className="flex items-center gap-2">
                <ImageIcon className="h-5 w-5 text-primary" />
                <h2 className="text-xl font-semibold tracking-tight">
                  6. Visual Match Walkthrough
                </h2>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {SCREENSHOTS.map((shot) => (
                  <Card key={shot.src} className="overflow-hidden bg-card/85">
                    <div className="relative aspect-video w-full border-b border-border bg-background/80">
                      <Image
                        src={shot.src}
                        alt={shot.title}
                        fill
                        className="object-cover"
                      />
                    </div>
                    <CardHeader className="p-4 pb-1">
                      <CardTitle className="text-sm">{shot.title}</CardTitle>
                    </CardHeader>
                    <CardContent className="p-4 pt-1">
                      <p className="text-xs text-muted-foreground">
                        {shot.caption}
                      </p>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
