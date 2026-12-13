"use client";

import { BookOpen, Plus, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export interface HexScriptCheatSheetProps {
  readOnly?: boolean;
  onInsertSnippet: (snippet: string) => void;
}

const ACTIONS_REF: readonly { cmd: string; cost: string; desc: string }[] = [
  { cmd: "move <dir> / move(d)", cost: "1", desc: "Step 1 hex" },
  { cmd: "invest <n>", cost: "1+n", desc: "Boost / claim hex" },
  { cmd: "collect <n>", cost: "1", desc: "Withdraw deposit" },
  { cmd: "shoot <dir> <n>", cost: "1+n", desc: "Damage adjacent hex" },
  { cmd: "relocate", cost: "5d+10", desc: "Move City Center" },
  { cmd: "log <expr>", cost: "0", desc: "Debug value (10/turn)" },
  { cmd: "done", cost: "0", desc: "End turn" },
];

const DIRECTIONS_REF: readonly { code: number; name: string }[] = [
  { code: 1, name: "up" },
  { code: 2, name: "upright" },
  { code: 3, name: "downright" },
  { code: 4, name: "down" },
  { code: 5, name: "downleft" },
  { code: 6, name: "upleft" },
];

const TERRAIN_REF: readonly { label: string; className: string }[] = [
  { label: "Gold 2× Int", className: "border-amber-500/40 bg-amber-500/10 text-amber-300" },
  { label: "Obstacle", className: "border-slate-500/40 bg-slate-500/10 text-slate-300" },
  { label: "Fortress ½ Dmg", className: "border-sky-500/40 bg-sky-500/10 text-sky-300" },
  { label: "Tower +3 Vision", className: "border-cyan-500/40 bg-cyan-500/10 text-cyan-300" },
  { label: "Ruin +500", className: "border-purple-500/40 bg-purple-500/10 text-purple-300" },
];

const SNIPPETS: readonly { label: string; preview: string; code: string }[] = [
  {
    label: "While Loop",
    preview: "steps = 0; while (4 - steps) { ... }",
    code: "steps = 0\nwhile (4 - steps) {\n  steps = steps + 1\n}\n",
  },
  {
    label: "If-Else Branch",
    preview: "if (budget - 100) then { invest 40 } else done",
    code: "if (budget - 100) then {\n  invest 40\n} else done\n",
  },
  {
    label: "Chase Opponent",
    preview: "opp = opponent; move toward opp % 10",
    code: "opp = opponent\nif (opp / 10 - 1) then {\n  d = opp % 10\n  if (d - 5) then move upleft else if (d - 4) then move downleft else if (d - 3) then move down else if (d - 2) then move downright else if (d - 1) then move upright else move up\n} else {}\n",
  },
  {
    label: "Shoot Adjacent",
    preview: "scan = nearby up; if (scan / 100 == 1) shoot",
    code: "scan = nearby up\nif ((scan / 100) == 1) then {\n  dmg = 10 ^ (scan % 100 + 1)\n  if (budget >= dmg) then shoot up dmg else done\n} else done\n",
  },
  {
    label: "Safe Expand",
    preview: "if (canmove upright && budget >= 50) move + invest",
    code: "if (canmove upright && budget >= 50) then {\n  move upright\n  invest min(budget, 40)\n} else done\n",
  },
];

export function HexScriptCheatSheet({
  readOnly = false,
  onInsertSnippet,
}: HexScriptCheatSheetProps) {
  return (
    <div
      data-testid="hexscript-cheat-sheet"
      className="space-y-3 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
        <div className="flex items-center gap-1.5 font-semibold text-foreground">
          <BookOpen className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          HexScript Quick Reference
        </div>
        <div className="flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground">
          <span className="rounded border border-border bg-[var(--surface-elevated)] px-1.5 py-0.5 text-foreground">
            Ctrl+Enter
          </span>
          <span>submit</span>
          <span className="rounded border border-border bg-[var(--surface-elevated)] px-1.5 py-0.5 text-foreground">
            Space
          </span>
          <span>run/pause</span>
        </div>
      </div>

      <section className="space-y-1.5">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Actions
        </h3>
        <div className="divide-y divide-border/60 rounded-md border border-border bg-[var(--surface-canvas)]">
          {ACTIONS_REF.map((item) => (
            <div
              key={item.cmd}
              className="flex items-center justify-between gap-2 px-2.5 py-1.5"
            >
              <code className="font-mono text-[11px] font-medium text-emerald-300">
                {item.cmd}
              </code>
              <div className="flex items-center gap-2 text-right">
                <span className="text-[11px] text-muted-foreground">
                  {item.desc}
                </span>
                <span className="rounded bg-[var(--surface-elevated)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-amber-300">
                  ${item.cost}
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-1.5">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Directions &amp; Terrain
        </h3>
        <div className="space-y-2 rounded-md border border-border bg-[var(--surface-canvas)] p-2.5">
          <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
            {DIRECTIONS_REF.map((dir) => (
              <span
                key={dir.code}
                className="rounded border border-border/80 bg-[var(--surface-elevated)] px-1.5 py-0.5 text-foreground"
              >
                <span className="text-primary">{dir.code}</span> = {dir.name}
              </span>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5 text-[10px]">
            {TERRAIN_REF.map((terrain) => (
              <span
                key={terrain.label}
                className={`rounded border px-1.5 py-0.5 font-medium ${terrain.className}`}
              >
                {terrain.label}
              </span>
            ))}
          </div>
        </div>
      </section>

      <section className="space-y-1.5">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Built-ins, Sensors &amp; Operators
        </h3>
        <div className="space-y-1.5 rounded-md border border-border bg-[var(--surface-canvas)] p-2.5 font-mono text-[11px]">
          <p className="leading-relaxed text-muted-foreground">
            <span className="text-foreground">Economy:</span> budget, deposit, int, maxdeposit, ownedcount, centerdeposit, turn
          </p>
          <p className="leading-relaxed text-muted-foreground">
            <span className="text-foreground">Grid:</span> rows, cols, currow, curcol, centerrow, centercol, terrain, owner
          </p>
          <p className="leading-relaxed text-muted-foreground">
            <span className="text-foreground">Radar &amp; Math:</span> opponent, nearby &lt;dir&gt;, canmove &lt;dir&gt;, min(a, b), max(a, b), abs(a), random
          </p>
          <p className="border-t border-border/60 pt-1.5 text-[10px] text-muted-foreground">
            Precedence: ^ &gt; ! - &gt; * / % &gt; + - &gt; &lt; &lt;= &gt; &gt;= &gt; == != &gt; &amp;&amp; &gt; || (&gt; 0 truthy)
          </p>
        </div>
      </section>

      <section className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            <Sparkles className="h-3 w-3 text-primary" aria-hidden="true" />
            Snippets
          </h3>
          <Badge variant="outline" className="h-4 px-1.5 text-[10px] text-muted-foreground">
            Click to insert
          </Badge>
        </div>
        <div className="space-y-1">
          {SNIPPETS.map((snippet) => (
            <button
              key={snippet.label}
              type="button"
              aria-label={snippet.label}
              disabled={readOnly}
              onClick={() => onInsertSnippet(snippet.code)}
              className="flex w-full items-center justify-between gap-2 rounded-md border border-border bg-[var(--surface-canvas)] px-2.5 py-1.5 text-left transition-colors hover:border-primary/50 hover:bg-[var(--surface-elevated)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-foreground">
                  {snippet.label}
                </div>
                <div className="truncate font-mono text-[10px] text-muted-foreground">
                  {snippet.preview}
                </div>
              </div>
              <Plus className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
