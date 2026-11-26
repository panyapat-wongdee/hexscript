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
} from "lucide-react";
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

const MATCH_PHASES = [
  {
    phase: "LOBBY",
    summary:
      "Room created. 1P vs Bot advances immediately; 2P Online waits for Seat 2 to join via Room Code or invite link.",
  },
  {
    phase: "INIT_PLANNING",
    summary:
      "Both commanders write and submit their initial HexScript Construction Plan (no revision fee). Optional timer applies if Unlimited Timers is off.",
  },
  {
    phase: "REVISION",
    summary:
      "Before each turn executes, the active player can revise their script (spending revCost budget on edits), re-apply unchanged for 0 cost, or toggle Auto-Play.",
  },
  {
    phase: "EXECUTING",
    summary:
      "The server AST engine steps through the active seat's Construction Plan statement-by-statement at the chosen playback speed (X1, X2, X4, INSTANT).",
  },
  {
    phase: "GAME_OVER",
    summary:
      "Triggered when a player's City Center is destroyed by shoot or drained to 0 via collect, declaring the surviving seat the victor.",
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
    name: "move <dir>",
    cost: "1 budget fee",
    behavior:
      "Moves the City Crew one hex in <dir>. Blocked by grid boundaries or opponent-owned tiles.",
  },
  {
    name: "invest <expr>",
    cost: "1 fee + amount",
    behavior:
      "Deposits <expr> from budget into the current neutral or owned tile, claiming neutral hexes up to maxdeposit.",
  },
  {
    name: "collect <expr>",
    cost: "1 fee (gains amount)",
    behavior:
      "Withdraws <expr> from the current owned tile into budget. Draining your own City Center to 0 defeats you.",
  },
  {
    name: "shoot <dir> <expr>",
    cost: "1 fee + power",
    behavior:
      "Fires at the adjacent hex in <dir> with power <expr>, reducing enemy deposit or destroying an enemy City Center.",
  },
  {
    name: "relocate",
    cost: "5 * distance + 10",
    behavior:
      "Moves your City Center to the City Crew's current owned hex (distance-scaled cost; failure ends the turn).",
  },
  {
    name: "done",
    cost: "0",
    behavior: "Ends execution for the current turn immediately.",
  },
] as const;

const BUILTIN_VARS = [
  { name: "rows", desc: "Configured board height (4–30 rows)." },
  { name: "cols", desc: "Configured board width (4–30 columns)." },
  { name: "currow", desc: "Current 0-based row of your City Crew (0 to rows - 1)." },
  { name: "curcol", desc: "Current 0-based column of your City Crew (0 to cols - 1)." },
  { name: "budget", desc: "Your remaining spendable budget for this match." },
  { name: "deposit", desc: "Deposit stored on the hex your City Crew occupies." },
  { name: "int", desc: "Configured territory interest percentage factor." },
  { name: "maxdeposit", desc: "Maximum deposit capacity allowed on any tile." },
  { name: "random", desc: "Non-negative pseudo-random integer." },
] as const;

const OPERATOR_PRECEDENCE = [
  { level: "1 (Highest)", ops: "( Expr )", notes: "Grouping parentheses" },
  { level: "2", ops: "^", notes: "Exponentiation (right-associative)" },
  {
    level: "3",
    ops: "*  /  %",
    notes: "Multiplication, integer division, modulo (left-associative)",
  },
  { level: "4 (Lowest)", ops: "+  -", notes: "Addition, subtraction (left-associative)" },
] as const;

const SCREENSHOTS = [
  {
    src: "/howToPlay/main.png",
    title: "Main Menu & Arena Entry",
    caption: "Select 1P Bot or 2P Online match entry from the command shell.",
  },
  {
    src: "/howToPlay/configuration.png",
    title: "Match Configuration",
    caption:
      "Tune grid rows/cols, initial budget, center deposit, revision fee, and timers.",
  },
  {
    src: "/howToPlay/constructionPlanP1.png",
    title: "Seat 1 Initial Planning",
    caption: "Author Seat 1's opening Construction Plan before turn 1 begins.",
  },
  {
    src: "/howToPlay/constructionPlanP2.png",
    title: "Seat 2 Initial Planning",
    caption: "Private plan authoring for Seat 2 with syntax validation.",
  },
  {
    src: "/howToPlay/editPlan.png",
    title: "Mid-Match Plan Revision",
    caption:
      "Revise strategies during REVISION phase using live diagnostics and presets.",
  },
  {
    src: "/howToPlay/territory.png",
    title: "Hexagonal Territory Map",
    caption:
      "Flat-top hex grid displaying owned territory, deposits, City Centers, and City Crew.",
  },
  {
    src: "/howToPlay/betweenTurn.png",
    title: "Turn Execution & Events",
    caption:
      "Watch movement, investment, combat shots, and Fog-of-War telemetry unfold.",
  },
  {
    src: "/howToPlay/finish.png",
    title: "Victory & Match Summary",
    caption:
      "Final match resolution once a rival City Center falls and territory counts settle.",
  },
] as const;

const EXAMPLE_PLAN = `t = t + 1  # track turn number
while (deposit) { # while standing on our region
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
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <Badge>Field Manual</Badge>
              <Badge variant="outline">HexScript Specification</Badge>
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-foreground">
              How to Play HexScript
            </h1>
            <p className="max-w-2xl text-sm text-muted-foreground">
              Master the match phases, Construction Plan AST grammar, radar
              encodings, and Fog-of-War reconnaissance rules.
            </p>
          </div>

          <Link
            href="/"
            className={cn(buttonVariants({ variant: "outline" }))}
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Lobby
          </Link>
        </header>

        <nav
          aria-label="Guide sections"
          className="flex flex-wrap gap-2"
        >
          <a
            href="#lifecycle"
            className="rounded-md border border-border bg-card/80 px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            Match Lifecycle
          </a>
          <a
            href="#syntax"
            className="rounded-md border border-border bg-card/80 px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            Syntax &amp; Grammar
          </a>
          <a
            href="#radar"
            className="rounded-md border border-border bg-card/80 px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            Radar &amp; Built-ins
          </a>
          <a
            href="#fog-of-war"
            className="rounded-md border border-border bg-card/80 px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            Fog-of-War
          </a>
          <a
            href="#gallery"
            className="rounded-md border border-border bg-card/80 px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            Visual Guide
          </a>
        </nav>

        <section id="lifecycle" className="space-y-4">
          <div className="flex items-center gap-2">
            <GitBranch className="h-5 w-5 text-primary" />
            <h2 className="text-xl font-semibold tracking-tight">
              Match Lifecycle
            </h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {MATCH_PHASES.map((item, idx) => (
              <Card key={item.phase} className="bg-card/85">
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <Badge variant="outline" className="font-mono text-[11px]">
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
        </section>

        <section id="syntax" className="space-y-4">
          <div className="flex items-center gap-2">
            <Code2 className="h-5 w-5 text-primary" />
            <h2 className="text-xl font-semibold tracking-tight">
              HexScript Syntax &amp; Grammar
            </h2>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="bg-card/85">
              <CardHeader>
                <CardTitle className="text-base">
                  EBNF Grammar &amp; Lexical Rules
                </CardTitle>
                <CardDescription>
                  Statements execute sequentially up to maxStatementsPerTurn.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <pre className="overflow-x-auto rounded-lg border border-border bg-background/80 p-3 font-mono text-xs leading-relaxed text-foreground">
{`Plan           := Statement+
Statement      := Block | IfStatement | WhileStatement | Command
Block          := "{" Statement* "}"
IfStatement    := "if" "(" Expr ")" "then" Statement "else" Statement
WhileStatement := "while" "(" Expr ")" Statement
Command        := Action | Assignment
Assignment     := Identifier "=" Expr`}
                </pre>
                <ul className="space-y-1.5 text-xs text-muted-foreground">
                  <li>
                    <strong className="text-foreground">Truthiness:</strong>{" "}
                    Expressions evaluating to <code>&gt; 0</code> are truthy (
                    <code>then</code> / loop continues); <code>&lt;= 0</code>{" "}
                    is falsy (<code>else</code> / exit loop).
                  </li>
                  <li>
                    <strong className="text-foreground">Comments:</strong>{" "}
                    <code>#</code> starts a single-line comment.
                  </li>
                  <li>
                    <strong className="text-foreground">Variables:</strong>{" "}
                    Integer-valued identifiers default to <code>0</code> before
                    assignment.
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
                  Integer arithmetic including right-associative exponentiation.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-muted-foreground">
                        <th className="py-2 pr-3 font-medium">Precedence</th>
                        <th className="py-2 pr-3 font-medium">Operators</th>
                        <th className="py-2 font-medium">Behavior</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {OPERATOR_PRECEDENCE.map((row) => (
                        <tr key={row.level}>
                          <td className="py-2 pr-3 font-medium text-foreground">
                            {row.level}
                          </td>
                          <td className="py-2 pr-3 font-mono text-primary">
                            {row.ops}
                          </td>
                          <td className="py-2 text-muted-foreground">
                            {row.notes}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <Compass className="h-3.5 w-3.5 text-primary" />6 Hex
                    Directions
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {DIRECTIONS.map((dir) => (
                      <div
                        key={dir.keyword}
                        className="flex items-center justify-between rounded-md border border-border bg-background/60 px-2.5 py-1.5 text-xs"
                      >
                        <code className="font-mono text-primary">
                          {dir.keyword}
                        </code>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          #{dir.code} ({dir.delta})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className="bg-card/85">
            <CardHeader>
              <CardTitle className="text-base">Actions &amp; Costs</CardTitle>
              <CardDescription>
                Every movement, economy, and combat command deducts its cost
                from your budget.
              </CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">Syntax</th>
                    <th className="py-2 pr-4 font-medium">Cost</th>
                    <th className="py-2 font-medium">Effect</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {ACTIONS.map((action) => (
                    <tr key={action.name}>
                      <td className="py-2.5 pr-4 font-mono text-primary whitespace-nowrap">
                        {action.name}
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-foreground whitespace-nowrap">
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

        <section id="radar" className="grid gap-4 lg:grid-cols-2">
          <Card className="bg-card/85">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <BookOpen className="h-4 w-4 text-primary" />
                Built-in Read-Only Variables
              </CardTitle>
              <CardDescription>
                Assignments to these reserved identifiers are ignored by the
                runtime.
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
                Info Expressions &amp; Radar Encoding
              </CardTitle>
              <CardDescription>
                Query surrounding hexes across the 6 hex directions with{" "}
                <code>opponent</code> and <code>nearby &lt;dir&gt;</code>.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="rounded-lg border border-border bg-background/60 p-3 space-y-1.5">
                <code className="font-mono font-semibold text-primary">
                  opponent
                </code>
                <p className="text-muted-foreground leading-relaxed">
                  Scans outward along all 6 hex rays for the closest
                  opponent-owned region and returns{" "}
                  <code>10 * distance + dirCode</code> (where{" "}
                  <code>dirCode</code> is <code>1..6</code> for{" "}
                  <code>up..upleft</code>), or <code>0</code> if none exists.
                  Use <code>opponent / 10</code> for distance and{" "}
                  <code>opponent % 10</code> for direction.
                </p>
              </div>

              <div className="rounded-lg border border-border bg-background/60 p-3 space-y-1.5">
                <code className="font-mono font-semibold text-primary">
                  nearby &lt;dir&gt;
                </code>
                <p className="text-muted-foreground leading-relaxed">
                  Inspects the nearest opponent-owned region along ray{" "}
                  <code>&lt;dir&gt;</code> using a compact integer encoding{" "}
                  <code>100 * distance + floor(log10(max(1, deposit)))</code>{" "}
                  (typically 3–4 digits, or <code>0</code> if clear). Extract
                  distance via <code>nearby dir / 100</code>, base-10 deposit
                  magnitude via <code>nearby dir % 100</code>, and the next
                  power-of-10 upper bound for a lethal shot via{" "}
                  <code>10 ^ (nearby dir % 100 + 1)</code>.
                </p>
              </div>

              <pre className="overflow-x-auto rounded-lg border border-border bg-background/80 p-3 font-mono text-[11px] leading-relaxed text-foreground">
                {EXAMPLE_PLAN}
              </pre>
            </CardContent>
          </Card>
        </section>

        <section id="fog-of-war">
          <Card className="bg-card/85">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <EyeOff className="h-4 w-4 text-primary" />
                Fog-of-War &amp; Privacy Rules
              </CardTitle>
              <CardDescription>
                Server-enforced per-seat state projection guarantees fair
                play in online duels.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-3 text-xs text-muted-foreground">
              <div className="rounded-lg border border-border bg-background/60 p-3 space-y-1">
                <p className="font-semibold text-foreground">
                  1P vs Bot (Open Board)
                </p>
                <p>
                  All owned, enemy, and neutral hexes plus crew coordinates are
                  visible so you can study and benchmark your script behavior.
                </p>
              </div>
              <div className="rounded-lg border border-border bg-background/60 p-3 space-y-1">
                <p className="font-semibold text-foreground">
                  2P Online Vision Set
                </p>
                <p>
                  You see every tile you own, every hex adjacent to your
                  territory, and every hex adjacent to your active City Crew.
                  Unscouted tiles render as <code>FOG</code> /{" "}
                  <code>HIDDEN</code>.
                </p>
              </div>
              <div className="rounded-lg border border-border bg-background/60 p-3 space-y-1">
                <p className="font-semibold text-foreground">
                  Redacted Events &amp; Plans
                </p>
                <p>
                  Opponent scripts, budgets, and off-vision actions are never
                  sent to your browser; unseen turn logs appear redacted until
                  spotted.
                </p>
              </div>
            </CardContent>
          </Card>
        </section>

        <section id="gallery" className="space-y-4">
          <div className="flex items-center gap-2">
            <ImageIcon className="h-5 w-5 text-primary" />
            <h2 className="text-xl font-semibold tracking-tight">
              Visual Match Walkthrough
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
      </main>
    </div>
  );
}
