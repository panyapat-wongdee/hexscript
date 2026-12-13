import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Code2,
  Compass,
  EyeOff,
  GitBranch,
  History,
  ImageIcon,
  Mountain,
  Puzzle,
  Radar,
  Swords,
  Target,
} from "lucide-react";
import { CopyCodeBlock } from "@/components/how-to-play/CopyCodeBlock";
import {
  HexDirectionCompassDiagram,
  RadarEncodingDiagram,
  TerrainVisionDiagram,
  TurnLifecycleDiagram,
} from "@/components/how-to-play/GuideDiagrams";
import { GuideSidebar } from "@/components/how-to-play/GuideSidebar";
import { WalkthroughGallery } from "@/components/how-to-play/WalkthroughGallery";
import { EXAMPLE_PLAN } from "@/components/how-to-play/guideData";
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
  alternates: {
    canonical: "/how-to-play",
  },
};

const GUIDE_SECTIONS = [
  { id: "overview", step: "01", label: "Game Overview" },
  { id: "match-flow", step: "02", label: "Match Flow & Rules" },
  { id: "terrain", step: "03", label: "Terrain & Fog of War" },
  { id: "actions", step: "04", label: "Commands & Directions" },
  { id: "syntax", step: "05", label: "Syntax & Grammar" },
  { id: "radar", step: "06", label: "Variables & Radar" },
  { id: "gallery", step: "07", label: "Visual Walkthrough" },
] as const;

const MATCH_PHASES = [
  {
    label: "Waiting",
    phase: "LOBBY",
    summary:
      "Room is open. Solo Bot matches start right away; 2P Online waits for a second player to join.",
  },
  {
    label: "Initial Plan",
    phase: "INIT_PLANNING",
    summary:
      "Both players write and submit their opening script for free (0 revision cost) before Turn 1 starts.",
  },
  {
    label: "Revision",
    phase: "REVISION",
    summary:
      "Before your turn runs, tweak your script (costs revCost budget), keep it as-is for free, or turn on Auto-Play.",
  },
  {
    label: "Executing",
    phase: "EXECUTING",
    summary:
      "Your script runs step-by-step on the board at your chosen playback speed (X1, X2, X4, or INSTANT).",
  },
  {
    label: "Game Over",
    phase: "GAME_OVER",
    summary:
      "Ends when a City Center hits 0 deposit, a player holds Territory Control for 2 consecutive rounds (Turn 6+), or Turn Limit is reached.",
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
      "Moves your City Crew 1 hex in <dir> (or direction code 1..6). Blocked by map edges, enemy tiles, or OBSTACLE terrain. Moving onto an unclaimed RUIN grants +500 bounty once.",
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

const OPERATOR_PRECEDENCE: readonly {
  level: string;
  tag?: string;
  ops: readonly string[];
  notes: string;
}[] = [
  {
    level: "1",
    tag: "Highest",
    ops: ["( Expr )", "min(a, b)", "max(a, b)", "abs(a)"],
    notes: "Parentheses and math helpers",
  },
  { level: "2", ops: ["^"], notes: "Power / exponent (right-to-left)" },
  {
    level: "3",
    ops: ["!", "-"],
    notes: "Logical NOT (1 if <= 0, else 0) and unary negation (-x)",
  },
  {
    level: "4",
    ops: ["*", "/", "%"],
    notes: "Multiply, integer divide, remainder (left-to-right)",
  },
  { level: "5", ops: ["+", "-"], notes: "Add, subtract (left-to-right)" },
  {
    level: "6",
    ops: ["<", "<=", ">", ">="],
    notes: "Relational comparisons (1 or 0)",
  },
  {
    level: "7",
    ops: ["==", "!="],
    notes: "Equality comparisons (1 or 0)",
  },
  { level: "8", ops: ["&&"], notes: "Short-circuit logical AND" },
  {
    level: "9",
    tag: "Lowest",
    ops: ["||"],
    notes: "Short-circuit logical OR",
  },
];

const GRAMMAR_SPEC = `Plan           := Statement+
Statement      := Block | IfStatement | WhileStatement | Command
Block          := "{" Statement* "}"
IfStatement    := "if" "(" Expr ")" "then" Statement ("else" Statement)?
WhileStatement := "while" "(" Expr ")" Statement
Command        := Action | Assignment | "log" Expr
Assignment     := Identifier "=" Expr`;

export default function HowToPlayPage() {
  return (
    <div className="min-h-dvh bg-[var(--surface-canvas)]">
      <main id="main-content" className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <Link
              href="/"
              aria-label="HexScript Lobby"
              title="HexScript Lobby"
              className="shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/icon.svg"
                alt=""
                aria-hidden="true"
                width={36}
                height={36}
                className="h-9 w-9 rounded-md border border-border bg-[var(--surface-panel)] p-0.5"
              />
            </Link>
            <div className="min-w-0">
              <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                <BookOpen className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                <span className="truncate">How to Play HexScript</span>
              </h1>
              <p className="truncate text-xs text-muted-foreground">
                Complete HexScript v2 language reference, terrain rules, Fog of War guide, and match lifecycle.
              </p>
            </div>
          </div>

          <nav aria-label="Guide navigation" className="flex shrink-0 flex-wrap items-center gap-2">
            <Link
              href="/puzzles"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              <Puzzle className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              Puzzles
            </Link>
            <Link
              href="/replay"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              <History className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              Replays
            </Link>
            <Link
              href="/"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Lobby
            </Link>
          </nav>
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
                <Card className="border-border bg-[var(--surface-panel)] shadow-none">
                  <CardHeader className="pb-2">
                    <CardTitle as="h3" className="text-base">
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

                <Card className="border-border bg-[var(--surface-panel)] shadow-none">
                  <CardHeader className="pb-2">
                    <CardTitle as="h3" className="text-base">
                      Base &amp; Crew
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Your{" "}
                      <strong className="text-foreground">City Center</strong>{" "}
                      is your main base. Your{" "}
                      <strong className="text-foreground">City Crew</strong>{" "}
                      resets to it at the start of every turn and explores the
                      hex map to claim land, farm deposits, and attack enemies.
                    </p>
                  </CardContent>
                </Card>

                <Card className="border-border bg-[var(--surface-panel)] shadow-none">
                  <CardHeader className="pb-2">
                    <CardTitle as="h3" className="text-base">Win Condition</CardTitle>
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
                      tie-breaker (Regions → Total Assets → Center Deposit).
                    </p>
                  </CardContent>
                </Card>
              </div>
            </section>

            <section
              id="match-flow"
              className="scroll-mt-8 space-y-5 border-t border-border/60 pt-8"
            >
              <div className="flex items-center gap-2">
                <GitBranch className="h-5 w-5 text-primary" />
                <h2 className="text-xl font-semibold tracking-tight">
                  2. Match Flow &amp; Rules
                </h2>
              </div>

              <TurnLifecycleDiagram />

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {MATCH_PHASES.map((item, idx) => (
                  <Card key={item.phase} className="min-w-0 border-border bg-[var(--surface-panel)] shadow-none">
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground">
                          {item.label}
                        </span>
                        <span className="font-mono text-xs text-muted-foreground">
                          0{idx + 1}
                        </span>
                      </div>
                      <Badge
                        variant="outline"
                        className="w-fit font-mono text-[10px] text-primary"
                      >
                        {item.phase}
                      </Badge>
                    </CardHeader>
                    <CardContent>
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {item.summary}
                      </p>
                    </CardContent>
                  </Card>
                ))}
              </div>

              <Card className="border-border bg-[var(--surface-panel)] shadow-none">
                <CardHeader>
                  <CardTitle as="h3" className="text-base">
                    Turn Mechanics &amp; Match Balance
                  </CardTitle>
                  <CardDescription>
                    Rules applied automatically every round across all match presets.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4 text-xs text-muted-foreground md:grid-cols-3">
                  <div className="min-w-0 space-y-1.5 break-words rounded-lg border border-border bg-[var(--surface-canvas)] p-3.5">
                    <p className="font-semibold text-foreground">
                      Turn Start: Interest &amp; Crew Reset
                    </p>
                    <p className="leading-relaxed">
                      Before your script runs, owned tiles compound interest at{" "}
                      <code className="break-all">interestPct × log₁₀(deposit) × ln(turn)</code>{" "}
                      (<strong>2×</strong> on <code>GOLD_VEIN</code>), and your{" "}
                      <strong className="text-foreground">City Crew resets to your City Center</strong>.
                    </p>
                  </div>
                  <div className="min-w-0 space-y-1.5 break-words rounded-lg border border-border bg-[var(--surface-canvas)] p-3.5">
                    <p className="font-semibold text-foreground">
                      Action &amp; Statement Caps
                    </p>
                    <p className="leading-relaxed">
                      Each turn executes up to{" "}
                      <code className="break-all">maxStatementsPerTurn</code> (default <code>10,000</code>)
                      statements and up to{" "}
                      <code className="break-all">maxActionsPerTurn</code> (default <code>10</code>)
                      board actions (<code>move</code>, <code>invest</code>,{" "}
                      <code>collect</code>, <code>shoot</code>, <code>relocate</code>).
                    </p>
                  </div>
                  <div className="min-w-0 space-y-1.5 break-words rounded-lg border border-border bg-[var(--surface-canvas)] p-3.5">
                    <p className="font-semibold text-foreground">
                      2nd-Player Bonus &amp; Tie-Breaker
                    </p>
                    <p className="leading-relaxed">
                      Seat 2 starts with <code>+10%</code> extra budget (configurable via{" "}
                      <code className="break-all">secondPlayerBudgetBonusPct</code>). At <code>maxTurns</code>{" "}
                      (default <code>45</code>), winner is decided by{" "}
                      <strong className="text-foreground">
                        Owned Regions → Total Assets → Center Deposit
                      </strong>{" "}
                      (else Draw).
                    </p>
                  </div>
                </CardContent>
              </Card>
            </section>

            <section
              id="terrain"
              className="scroll-mt-8 space-y-5 border-t border-border/60 pt-8"
            >
              <div className="flex items-center gap-2">
                <Mountain className="h-5 w-5 text-primary" />
                <h2 className="text-xl font-semibold tracking-tight">
                  3. Map Terrain &amp; Fog-of-War
                </h2>
              </div>

              <Card className="border-border bg-[var(--surface-panel)] shadow-none">
                <CardHeader>
                  <CardTitle as="h3" className="text-base">
                    Symmetric Special Terrain
                  </CardTitle>
                  <CardDescription>
                    When Map Terrain is enabled, mirrored terrain tiles spawn fairly for both seats. Inspect the active tile code anytime via the built-in <code>terrain</code> variable (<code>0–5</code>).
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <TerrainVisionDiagram />
                </CardContent>
              </Card>

              <Card className="border-border bg-[var(--surface-panel)] shadow-none">
                <CardHeader>
                  <CardTitle as="h3" className="flex items-center gap-2 text-base">
                    <EyeOff className="h-4 w-4 text-primary" />
                    Fog-of-War &amp; Privacy Rules
                  </CardTitle>
                  <CardDescription>
                    What you can see on the battlefield depends on the game
                    mode.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4 text-xs text-muted-foreground md:grid-cols-3">
                  <div className="min-w-0 space-y-1 break-words rounded-lg border border-border bg-[var(--surface-canvas)] p-3.5">
                    <p className="font-semibold text-foreground">
                      1P vs Bot (Open Map or Fog Practice)
                    </p>
                    <p className="leading-relaxed">
                      Open map by default so you can tune scripts against AI
                      bots, with an optional <strong>Fog of War (Practice)</strong>{" "}
                      toggle to rehearse 2P scouting solo.
                    </p>
                  </div>
                  <div className="min-w-0 space-y-1 break-words rounded-lg border border-border bg-[var(--surface-canvas)] p-3.5">
                    <p className="font-semibold text-foreground">
                      2P Online Vision
                    </p>
                    <p className="leading-relaxed">
                      You only see tiles you own plus hexes right next to your
                      territory or City Crew (expanded to radius 3 around owned{" "}
                      <code>WATCHTOWER</code> tiles). Unscouted areas appear as{" "}
                      <code>FOG</code> / <code>HIDDEN</code>. Opted-in{" "}
                      <strong>Spectator Mode</strong> rooms allow open-observer
                      viewing while keeping scripts private until Game Over.
                    </p>
                  </div>
                  <div className="min-w-0 space-y-1 break-words rounded-lg border border-border bg-[var(--surface-canvas)] p-3.5">
                    <p className="font-semibold text-foreground">
                      Hidden Rival Info
                    </p>
                    <p className="leading-relaxed">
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
                  4. Commands &amp; Hex Directions
                </h2>
              </div>

              <Card className="border-border bg-[var(--surface-panel)] shadow-none">
                <CardHeader>
                  <CardTitle as="h3" className="text-base">6 Hex Directions</CardTitle>
                  <CardDescription>
                    Used by <code>move</code>, <code>shoot</code>, and{" "}
                    <code>nearby</code>, and returned as codes <code>1–6</code>{" "}
                    by <code>opponent</code>.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4 xl:grid-cols-[300px_1fr] xl:items-center">
                  <HexDirectionCompassDiagram />
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {DIRECTIONS.map((dir) => (
                      <div
                        key={dir.keyword}
                        className="flex min-w-0 flex-col gap-1 rounded-md border border-border bg-[var(--surface-canvas)] px-3 py-2.5 text-xs"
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

              <Card className="border-border bg-[var(--surface-panel)] shadow-none">
                <CardHeader>
                  <CardTitle as="h3" className="text-base">
                    Actions &amp; Costs
                  </CardTitle>
                  <CardDescription>
                    Every move, economy action, or shot spends budget and counts toward <code>maxActionsPerTurn</code> (except <code>log</code> and <code>done</code>).
                  </CardDescription>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-muted-foreground">
                        <th scope="col" className="py-2 pr-4 font-medium">Command</th>
                        <th scope="col" className="py-2 pr-4 font-medium">Cost</th>
                        <th scope="col" className="py-2 font-medium">What it does</th>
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
                  5. HexScript Syntax &amp; Grammar
                </h2>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <Card className="min-w-0 border-border bg-[var(--surface-panel)] shadow-none">
                  <CardHeader>
                    <CardTitle as="h3" className="text-base">
                      Grammar &amp; Control Flow
                    </CardTitle>
                    <CardDescription>
                      Runs top-to-bottom each turn up to{" "}
                      <code>maxStatementsPerTurn</code>.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="min-w-0 space-y-3">
                    <CopyCodeBlock code={GRAMMAR_SPEC} title="HexScript Grammar" />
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

                <Card className="min-w-0 border-border bg-[var(--surface-panel)] shadow-none">
                  <CardHeader>
                    <CardTitle as="h3" className="text-base">
                      Operators &amp; Precedence (High → Low)
                    </CardTitle>
                    <CardDescription>
                      Whole-number math (integer division drops decimals).
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="min-w-0">
                    <div className="min-w-0 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-border text-muted-foreground">
                            <th scope="col" className="py-2 pr-3 text-center font-medium">Priority</th>
                            <th scope="col" className="py-2 pr-3 font-medium">Operators</th>
                            <th scope="col" className="py-2 font-medium">Notes</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {OPERATOR_PRECEDENCE.map((row) => (
                            <tr key={row.level}>
                              <td className="whitespace-nowrap py-2.5 pr-3 text-center align-top font-medium text-foreground">
                                <span>{row.level}</span>
                                {row.tag && (
                                  <span className="block text-[10px] font-normal text-muted-foreground">
                                    ({row.tag})
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 pr-3 align-top">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {row.ops.map((op) => (
                                    <code
                                      key={op}
                                      className="whitespace-nowrap rounded border border-border/70 bg-[var(--surface-canvas)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-primary"
                                    >
                                      {op}
                                    </code>
                                  ))}
                                </div>
                              </td>
                              <td className="py-2.5 align-top text-muted-foreground">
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
                  6. Built-in Variables &amp; Radar
                </h2>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className="min-w-0 space-y-4">
                  <Card className="min-w-0 border-border bg-[var(--surface-panel)] shadow-none">
                    <CardHeader>
                      <CardTitle as="h3" className="flex items-center gap-2 text-base">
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
                          className="min-w-0 break-words rounded-md border border-border bg-[var(--surface-canvas)] p-2.5"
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

                  <div className="grid gap-4 sm:grid-cols-2">
                    <Card className="min-w-0 border-border bg-[var(--surface-panel)] shadow-none">
                      <CardHeader className="pb-2">
                        <CardTitle as="h3" className="text-sm">
                          Math Helpers
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="space-y-2 text-xs text-muted-foreground">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {["min(a, b)", "max(a, b)", "abs(a)"].map((fn) => (
                            <code
                              key={fn}
                              className="whitespace-nowrap rounded border border-border/70 bg-[var(--surface-canvas)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-primary"
                            >
                              {fn}
                            </code>
                          ))}
                        </div>
                        <p className="leading-relaxed">
                          32-bit signed integer helpers for capping investment
                          amounts, clamping values, or measuring deltas.
                        </p>
                      </CardContent>
                    </Card>

                    <Card className="min-w-0 border-cyan-500/40 bg-cyan-950/15 shadow-none">
                      <CardHeader className="pb-2">
                        <CardTitle as="h3" className="text-sm text-cyan-300">
                          Dry-Run Simulator
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="text-xs leading-relaxed text-muted-foreground">
                        Click <strong>Simulate</strong> in the Construction Plan
                        IDE to preview your next turn&apos;s trajectory, action
                        steps, and budget delta locally on the board without
                        leaking Fog-of-War tiles.
                      </CardContent>
                    </Card>
                  </div>
                </div>

                <Card className="min-w-0 border-border bg-[var(--surface-panel)] shadow-none">
                  <CardHeader>
                    <CardTitle as="h3" className="flex items-center gap-2 text-base">
                      <Radar className="h-4 w-4 text-primary" />
                      Radar Sensors &amp; Starter Script
                    </CardTitle>
                    <CardDescription>
                      Scan for enemies in all 6 directions using{" "}
                      <code>opponent</code>, <code>nearby &lt;dir&gt;</code>, and{" "}
                      <code>canmove &lt;dir&gt;</code>.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="min-w-0 space-y-4 text-xs">
                    <RadarEncodingDiagram />

                    <div className="space-y-1.5 rounded-lg border border-border bg-[var(--surface-canvas)] p-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <code className="whitespace-nowrap rounded border border-border/70 bg-[var(--surface-panel)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-primary">
                          canmove &lt;dir&gt;
                        </code>
                        <code className="whitespace-nowrap rounded border border-border/70 bg-[var(--surface-panel)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-primary">
                          canmove(&lt;expr&gt;)
                        </code>
                      </div>
                      <p className="leading-relaxed text-muted-foreground">
                        Returns <code>1</code> if the adjacent hex in{" "}
                        <code>&lt;dir&gt;</code> is in-bounds, not an{" "}
                        <code>OBSTACLE</code>, and not owned by an opponent, or{" "}
                        <code>0</code> otherwise.
                      </p>
                    </div>

                    <div className="space-y-1.5 rounded-lg border border-border bg-[var(--surface-canvas)] p-3">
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

                    <div className="space-y-1.5 rounded-lg border border-border bg-[var(--surface-canvas)] p-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <code className="whitespace-nowrap rounded border border-border/70 bg-[var(--surface-panel)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-primary">
                          nearby &lt;dir&gt;
                        </code>
                        <code className="whitespace-nowrap rounded border border-border/70 bg-[var(--surface-panel)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-primary">
                          nearby(&lt;expr&gt;)
                        </code>
                      </div>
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

                    <CopyCodeBlock
                      code={EXAMPLE_PLAN}
                      title="HexScript v2 Starter Plan"
                    />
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
                  7. Interactive Match Walkthrough
                </h2>
              </div>
              <WalkthroughGallery />
            </section>

            <section
              aria-label="Get started"
              className="flex flex-col gap-4 rounded-lg border border-primary/30 bg-[var(--surface-panel)] p-5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <h2 className="text-base font-semibold text-foreground">
                  Ready to command the hex grid?
                </h2>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Practice with deterministic Puzzle Missions or launch an instant Bot duel in the Lobby.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                <Link
                  href="/puzzles"
                  className={cn(buttonVariants({ size: "sm" }))}
                >
                  <Puzzle className="h-3.5 w-3.5" aria-hidden="true" />
                  Explore Puzzles
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
                <Link
                  href="/"
                  className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                >
                  <Swords className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  Go to Lobby
                </Link>
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
