"use client";

import { useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Code2,
  Compass,
  Crown,
  EyeOff,
  Film,
  FlaskConical,
  Mountain,
  Play,
  SlidersHorizontal,
  Sparkles,
  Swords,
  Trophy,
  Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface WalkthroughStep {
  id: string;
  stepNumber: string;
  title: string;
  subtitle: string;
  caption: string;
  highlights: readonly string[];
}

const WALKTHROUGH_STEPS: readonly WalkthroughStep[] = [
  {
    id: "lobby",
    stepNumber: "01",
    title: "Arena Lobby & Matchmaking",
    subtitle: "Launch solo bot duels, private 2P rooms, Quick Play, Puzzles, or Replays",
    caption:
      "Choose instant Quick Play (Fog-of-War 2P), challenge 5 adaptive Bot personalities in 1P mode, or train on 10 deterministic tactical puzzles.",
    highlights: [
      "Quick Play pairs two players automatically into a private Fog-of-War duel",
      "1P vs Bot supports Easy–Expert difficulties and 5 personalities",
      "Room Browser shows active open rooms, resume tokens, and spectate links",
    ],
  },
  {
    id: "rules",
    stepNumber: "02",
    title: "Match Rules & Archetypes",
    subtitle: "Pick a balanced preset or fine-tune map size, economy, and Fog of War",
    caption:
      "Start from Quick Duel, Standard, Gold Rush Frontier, or Grand Arena presets, then customize grid dimensions (4×4 to 30×30), timers, terrain, and Territory Control win %.",
    highlights: [
      "4 one-click archetypes tune grid size, budget, turn cap, and Fog",
      "Toggle Unlimited Timers or enforce per-turn planning countdowns",
      "Control Spectators opt-in and Territory Control domination threshold",
    ],
  },
  {
    id: "editor",
    stepNumber: "03",
    title: "Monaco IDE & Dry-Run Simulator",
    subtitle: "Write HexScript v2 with live diagnostics and 1-turn preview before committing",
    caption:
      "Syntax errors and read-only built-in warnings appear inline while you type. Click Simulate to preview your exact movement path and budget impact for free.",
    highlights: [
      "Live autocomplete and hover reference for all 16 built-ins & sensors",
      "Dry-Run Simulator overlays numbered steps on the board with zero cost",
      "Opening plan is free (0 revCost); mid-match edits spend revCost only if modified",
    ],
  },
  {
    id: "board",
    stepNumber: "04",
    title: "Tactical Hex Board & Terrain",
    subtitle: "Master City Centers, Gold Veins, Watchtowers, Ruins, Obstacles & Fog",
    caption:
      "Your City Crew moves across an offset hex grid. Hold Gold Veins for 2× compound interest, defend Fortresses (½ shoot dmg), capture Watchtowers for Radius 3 vision, and claim Ruins (+500).",
    highlights: [
      "City Center (Crown) must stay above deposit 0 — losing it means instant defeat",
      "Watchtowers expand Fog vision radius; Mountains block movement and radar rays",
      "Click any tile to inspect exact deposit, terrain bonus, and relocate cost",
    ],
  },
  {
    id: "execution",
    stepNumber: "05",
    title: "Live Execution & Action Feed",
    subtitle: "Watch scripts step through turns in real time with full telemetry",
    caption:
      "During EXECUTING, each statement executes deterministically at X1, X2, X4, or INSTANT speed while the Action Feed logs moves, shots, and fog-redacted rival activity.",
    highlights: [
      "Playback speed controls (X1 / X2 / X4 / INSTANT) plus Pause & Single-Step",
      "Current executing line highlights live inside the Monaco editor",
      "Click any coordinate chip in the Action Feed to jump and inspect that hex",
    ],
  },
  {
    id: "victory",
    stepNumber: "06",
    title: "Victory, Script Reveal & Replay",
    subtitle: "Review match stats, inspect both final scripts, and scrub turn-by-turn",
    caption:
      "When a match ends, HexScript reveals both players' construction plans, summarizes combat/economy stats, and saves a shareable replay to Replay Theater.",
    highlights: [
      "Side-by-side Final Script reveal lets you study your opponent's strategy",
      "Matches auto-save locally to /replay with timeline scrubbing and URL sharing",
      "One-click Rematch resets the arena immediately with both seats ready",
    ],
  },
];

function StepPreviewDiagram({ stepId }: { stepId: string }) {
  switch (stepId) {
    case "lobby":
      return (
        <div
          className="grid gap-3 rounded-lg border border-border/80 bg-[var(--surface-canvas)] p-4 font-sans"
          data-testid="walkthrough-diagram-lobby"
        >
          <div className="flex items-center justify-between border-b border-border/60 pb-2.5">
            <div className="flex items-center gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/icon.svg"
                alt=""
                aria-hidden="true"
                width={20}
                height={20}
                className="h-5 w-5 rounded-xs"
              />
              <span className="text-sm font-semibold text-foreground">HexScript Arena</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Badge variant="outline" className="border-emerald-500/40 text-[10px] text-emerald-300">
                Puzzles (10)
              </Badge>
              <Badge variant="outline" className="border-cyan-500/40 text-[10px] text-cyan-300">
                Replays
              </Badge>
            </div>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-3">
            <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                <Zap className="h-3.5 w-3.5" />
                Quick Play
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Instant 2P Fog Duel · Auto-pair
              </p>
            </div>
            <div className="rounded-md border border-cyan-500/40 bg-cyan-500/10 p-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
                <Swords className="h-3.5 w-3.5" />
                1P vs Bot
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">
                5 Personalities · Easy → Expert
              </p>
            </div>
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                <Compass className="h-3.5 w-3.5" />
                2P Private Room
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Share 6-char room link
              </p>
            </div>
          </div>
        </div>
      );

    case "rules":
      return (
        <div
          className="space-y-3 rounded-lg border border-border/80 bg-[var(--surface-canvas)] p-4"
          data-testid="walkthrough-diagram-rules"
        >
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <SlidersHorizontal className="h-3.5 w-3.5 text-primary" />
              Match Archetype
            </span>
            <Badge variant="outline" className="font-mono text-[10px] text-amber-300">
              Gold Rush Active
            </Badge>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { name: "Quick Duel", meta: "10×10 · 30t", active: false },
              { name: "Standard", meta: "14×14 · 45t", active: false },
              { name: "Gold Rush Frontier", meta: "14×12 · 45t", active: true },
              { name: "Grand Arena", meta: "20×18 · 70t", active: false },
            ].map((preset) => (
              <div
                key={preset.name}
                className={cn(
                  "rounded-md border px-2.5 py-2 text-center",
                  preset.active
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-border/70 bg-[var(--surface-panel)] text-muted-foreground"
                )}
              >
                <div className="text-xs font-semibold">{preset.name}</div>
                <div className="font-mono text-[10px] opacity-80">{preset.meta}</div>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-2 font-mono text-[11px] sm:grid-cols-3">
            <div className="rounded border border-border/60 bg-[var(--surface-panel)] px-2.5 py-1.5">
              <span className="text-muted-foreground">Budget:</span>{" "}
              <span className="text-emerald-300">2,500</span>
            </div>
            <div className="rounded border border-border/60 bg-[var(--surface-panel)] px-2.5 py-1.5">
              <span className="text-muted-foreground">Interest:</span>{" "}
              <span className="text-amber-300">3%</span>
            </div>
            <div className="rounded border border-border/60 bg-[var(--surface-panel)] px-2.5 py-1.5">
              <span className="text-muted-foreground">Win %:</span>{" "}
              <span className="text-cyan-300">50% · 2 rounds</span>
            </div>
          </div>
        </div>
      );

    case "editor":
      return (
        <div
          className="space-y-2.5 rounded-lg border border-border/80 bg-[var(--surface-canvas)] p-4"
          data-testid="walkthrough-diagram-editor"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Code2 className="h-3.5 w-3.5 text-cyan-400" />
              HexScript IDE
            </span>
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 font-mono text-[10px] text-cyan-200">
                <FlaskConical className="h-3 w-3" />
                Simulate
              </span>
              <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
                Submit Initial Plan
              </span>
            </div>
          </div>
          <pre className="overflow-x-auto rounded border border-border/60 bg-black/50 p-2.5 font-mono text-[11px] leading-relaxed">
            <code>
              <span className="text-slate-400">1 </span>
              <span className="text-sky-300">opp</span> = <span className="text-amber-300">opponent</span>
              {"\n"}
              <span className="text-slate-400">2 </span>
              <span className="text-purple-300">if</span> (opp &gt; 0 &amp;&amp; opp &lt; 20){" "}
              <span className="text-purple-300">then</span>{" "}
              <span className="text-rose-300">shoot</span>(opp % 10, 120)
              {"\n"}
              <span className="text-slate-400">3 </span>
              <span className="text-purple-300">else</span> {"{"}{" "}
              <span className="text-emerald-300">move</span> upright{" "}
              <span className="text-emerald-300">invest</span> 50 {"}"}
            </code>
          </pre>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 font-mono text-[11px] text-emerald-300">
            <span>Dry-Run Preview: 2 steps · End Budget 1,948</span>
            <Badge variant="outline" className="border-emerald-400/50 text-[10px] text-emerald-200">
              0 syntax issues
            </Badge>
          </div>
        </div>
      );

    case "board":
      return (
        <div
          className="flex flex-col items-center gap-3 rounded-lg border border-border/80 bg-[var(--surface-canvas)] p-4"
          data-testid="walkthrough-diagram-board"
        >
          <svg
            viewBox="0 0 420 124"
            className="h-auto w-full max-w-lg"
            role="img"
            aria-label="HexScript tactical hex board diagram showing City Center, Gold Vein, Fortress, Watchtower, Ancient Ruin, Mountain Obstacle, and Fog of War"
          >
            {/* Row 0/1 offset hex cluster */}
            {[
              { cx: 48, cy: 42, fill: "#064e3b", stroke: "#34d399", label: "CC", sub: "400" },
              { cx: 102, cy: 74, fill: "#451a03", stroke: "#f59e0b", label: "GOLD", sub: "2x" },
              { cx: 156, cy: 42, fill: "#172554", stroke: "#38bdf8", label: "FORT", sub: "½ DMG" },
              { cx: 210, cy: 74, fill: "#083344", stroke: "#67e8f9", label: "TOWER", sub: "R3 VIS" },
              { cx: 264, cy: 42, fill: "#3b0764", stroke: "#d8b4fe", label: "RUIN", sub: "+500" },
              { cx: 318, cy: 74, fill: "#1e293b", stroke: "#64748b", label: "MTN", sub: "BLOCK" },
              { cx: 372, cy: 42, fill: "#070a0f", stroke: "#334155", label: "FOG", sub: "???" },
            ].map((hex) => {
              const r = 27;
              const pts = Array.from({ length: 6 }, (_, i) => {
                const angle = (Math.PI / 180) * (60 * i);
                return `${(hex.cx + r * Math.cos(angle)).toFixed(1)},${(hex.cy + r * Math.sin(angle)).toFixed(1)}`;
              }).join(" ");
              return (
                <g key={hex.label}>
                  <polygon
                    points={pts}
                    fill={hex.fill}
                    stroke={hex.stroke}
                    strokeWidth={2}
                  />
                  <text
                    x={hex.cx}
                    y={hex.cy - 2}
                    textAnchor="middle"
                    fill="#f8fafc"
                    fontSize="8.5"
                    fontWeight="700"
                    fontFamily="monospace"
                  >
                    {hex.label}
                  </text>
                  <text
                    x={hex.cx}
                    y={hex.cy + 11}
                    textAnchor="middle"
                    fill={hex.stroke}
                    fontSize="7.5"
                    fontFamily="monospace"
                  >
                    {hex.sub}
                  </text>
                </g>
              );
            })}
            {/* Movement preview arrow from CC to GOLD */}
            <line
              x1="68"
              y1="52"
              x2="84"
              y2="63"
              stroke="#38bdf8"
              strokeWidth="2.5"
              strokeDasharray="3 2"
            />
          </svg>
          <div className="flex flex-wrap justify-center gap-2.5 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1 text-emerald-300">
              <Crown className="h-3 w-3" /> City Center
            </span>
            <span className="inline-flex items-center gap-1 text-amber-300">
              <Sparkles className="h-3 w-3" /> Gold Vein (2×)
            </span>
            <span className="inline-flex items-center gap-1 text-sky-300">
              Fortress (½ Dmg)
            </span>
            <span className="inline-flex items-center gap-1 text-cyan-300">
              Watchtower (Radius 3)
            </span>
            <span className="inline-flex items-center gap-1 text-purple-300">
              Ruin (+500)
            </span>
            <span className="inline-flex items-center gap-1 text-slate-400">
              <Mountain className="h-3 w-3" /> Obstacle
            </span>
            <span className="inline-flex items-center gap-1 text-slate-400">
              <EyeOff className="h-3 w-3" /> Fog
            </span>
          </div>
        </div>
      );

    case "execution":
      return (
        <div
          className="space-y-2.5 rounded-lg border border-border/80 bg-[var(--surface-canvas)] p-4"
          data-testid="walkthrough-diagram-execution"
        >
          <div className="flex items-center justify-between border-b border-border/60 pb-2 text-xs">
            <span className="flex items-center gap-1.5 font-semibold text-emerald-300">
              <Play className="h-3.5 w-3.5" />
              Executing · Turn 4
            </span>
            <div className="flex items-center gap-1 font-mono text-[10px]">
              <span className="rounded border border-border px-1.5 py-0.5 text-muted-foreground">1×</span>
              <span className="rounded border border-primary bg-primary/20 px-1.5 py-0.5 text-primary">2×</span>
              <span className="rounded border border-border px-1.5 py-0.5 text-muted-foreground">4×</span>
              <span className="inline-flex items-center rounded border border-border px-1.5 py-0.5 text-muted-foreground">
                <Zap className="h-2.5 w-2.5" aria-hidden="true" />
              </span>
            </div>
          </div>
          <div className="space-y-1.5 font-mono text-[11px]">
            <div className="flex items-center justify-between rounded border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5">
              <span className="text-rose-200">SHOOT → Hit enemy at (3, 4) for 120</span>
              <Badge variant="outline" className="border-rose-400/40 text-[10px] text-rose-300">(3, 4)</Badge>
            </div>
            <div className="flex items-center justify-between rounded border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5">
              <span className="text-emerald-200">INVEST → Invested 80 at (3, 3)</span>
              <Badge variant="outline" className="border-emerald-400/40 text-[10px] text-emerald-300">(3, 3)</Badge>
            </div>
            <div className="flex items-center justify-between rounded border border-border/60 bg-[var(--surface-panel)] px-2.5 py-1.5">
              <span className="text-muted-foreground">HIDDEN → Opponent acted in fog of war</span>
              <Badge variant="outline" className="text-[10px]">Fog</Badge>
            </div>
          </div>
        </div>
      );

    default:
      return (
        <div
          className="space-y-3 rounded-lg border border-border/80 bg-[var(--surface-canvas)] p-4"
          data-testid="walkthrough-diagram-victory"
        >
          <div className="flex items-center justify-between border-b border-border/60 pb-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
              <Trophy className="h-4 w-4" />
              Victory · Enemy City Center Destroyed
            </span>
            <Badge variant="outline" className="border-cyan-500/40 font-mono text-[10px] text-cyan-300">
              <Film className="mr-1 h-3 w-3" />
              Saved to /replay/&lt;id&gt;
            </Badge>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 font-mono text-[11px]">
            <div className="rounded border border-emerald-500/30 bg-emerald-500/10 p-2.5">
              <div className="font-semibold text-emerald-300">Seat 1 · Revealed Plan</div>
              <div className="mt-1 text-muted-foreground">Damage: 460 · Peak Tiles: 9</div>
            </div>
            <div className="rounded border border-rose-500/30 bg-rose-500/10 p-2.5">
              <div className="font-semibold text-rose-300">Seat 2 · Revealed Plan</div>
              <div className="mt-1 text-muted-foreground">Damage: 210 · Peak Tiles: 6</div>
            </div>
          </div>
          <div className="flex items-center gap-2 font-mono text-[10px] text-muted-foreground">
            <span>00</span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
              <div className="h-full w-3/4 rounded-full bg-primary" />
            </div>
            <span>42 events</span>
          </div>
        </div>
      );
  }
}

export function WalkthroughGallery() {
  const [activeIndex, setActiveIndex] = useState(0);
  const current = WALKTHROUGH_STEPS[activeIndex] ?? WALKTHROUGH_STEPS[0];

  function handlePrev() {
    setActiveIndex((prev) => (prev === 0 ? WALKTHROUGH_STEPS.length - 1 : prev - 1));
  }

  function handleNext() {
    setActiveIndex((prev) => (prev + 1) % WALKTHROUGH_STEPS.length);
  }

  return (
    <div className="space-y-4" data-testid="walkthrough-gallery">
      <div
        className="grid grid-cols-2 gap-2.5 sm:grid-cols-3"
        role="group"
        aria-label="Match walkthrough steps"
      >
        {WALKTHROUGH_STEPS.map((step, index) => {
          const isActive = index === activeIndex;
          return (
            <button
              key={step.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => setActiveIndex(index)}
              className={cn(
                "flex flex-col items-start rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isActive
                  ? "border-primary bg-primary/15 text-foreground"
                  : "border-border/70 bg-[var(--surface-panel)] text-muted-foreground hover:border-border"
              )}
            >
              <span className="font-mono text-[10px] font-semibold text-primary">
                STEP {step.stepNumber}
              </span>
              <span className="mt-0.5 text-xs font-medium leading-snug">
                {step.title}
              </span>
            </button>
          );
        })}
      </div>

      <Card className="border-border bg-[var(--surface-panel)] shadow-none">
        <CardHeader className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="font-mono text-[10px] text-primary">
                {current.stepNumber} / 0{WALKTHROUGH_STEPS.length}
              </Badge>
              <CardTitle as="h3" className="text-base">{current.title}</CardTitle>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{current.subtitle}</p>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handlePrev}
              aria-label="Previous walkthrough step"
              className="h-8 gap-1 px-2.5 text-xs"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleNext}
              aria-label="Next walkthrough step"
              className="h-8 gap-1 px-2.5 text-xs"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <StepPreviewDiagram stepId={current.id} />
          <p className="text-sm leading-relaxed text-muted-foreground">
            {current.caption}
          </p>
          <ul className="grid gap-2 text-xs text-foreground/90 sm:grid-cols-3">
            {current.highlights.map((item) => (
              <li
                key={item}
                className="rounded-md border border-border/60 bg-background/60 px-3 py-2 leading-relaxed"
              >
                {item}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
