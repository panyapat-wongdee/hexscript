"use client";

import { BookOpen, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export interface HexScriptCheatSheetProps {
  readOnly?: boolean;
  onInsertSnippet: (snippet: string) => void;
}

const SNIPPETS: readonly { label: string; code: string }[] = [
  {
    label: "While Loop",
    code: "steps = 0\nwhile (4 - steps) {\n  steps = steps + 1\n}\n",
  },
  {
    label: "If-Else Branch",
    code: "if (budget - 100) then {\n  invest 40\n} else done\n",
  },
  {
    label: "Chase Opponent",
    code: "opp = opponent\nif (opp / 10 - 1) then {\n  d = opp % 10\n  if (d - 5) then move upleft else if (d - 4) then move downleft else if (d - 3) then move down else if (d - 2) then move downright else if (d - 1) then move upright else move up\n} else {}\n",
  },
  {
    label: "Shoot Adjacent",
    code: "scan = nearby up\nif ((scan / 100) == 1) then {\n  dmg = 10 ^ (scan % 100 + 1)\n  if (budget >= dmg) then shoot up dmg else done\n} else done\n",
  },
  {
    label: "Safe Expand",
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
      className="space-y-2.5 rounded-lg border border-border/80 bg-[var(--surface-canvas)] p-3 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-foreground">
          <BookOpen className="h-3.5 w-3.5 text-primary" />
          HexScript Quick Reference
        </div>
        <span className="text-[11px] text-muted-foreground">
          Shortcut: Ctrl/Cmd+Enter submit · Space play/pause
        </span>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <div className="space-y-1 rounded border border-border/60 bg-[var(--surface-panel)] p-2">
          <p className="font-semibold text-foreground">Actions &amp; Radar</p>
          <p className="font-mono text-[11px] text-muted-foreground">
            move &lt;dir&gt; / move(d) · invest &lt;n&gt; · collect &lt;n&gt; · shoot &lt;dir&gt; &lt;n&gt; / shoot(d, n) · relocate · log &lt;n&gt; · done
          </p>
          <p className="font-mono text-[11px] text-primary">
            1 = up · 2 = upright · 3 = downright · 4 = down · 5 = downleft · 6 = upleft
          </p>
          <p className="text-[11px] text-muted-foreground">
            Terrain: <span className="text-amber-300">GOLD_VEIN</span> (2× int) ·{" "}
            <span className="text-slate-300">OBSTACLE</span> (blocked) ·{" "}
            <span className="text-sky-300">FORTRESS</span> (½ dmg) ·{" "}
            <span className="text-cyan-300">WATCHTOWER</span> (+vision) ·{" "}
            <span className="text-purple-300">RUIN</span> (+500)
          </p>
        </div>
        <div className="space-y-1 rounded border border-border/60 bg-[var(--surface-panel)] p-2">
          <p className="font-semibold text-foreground">Built-ins, Math &amp; Operators</p>
          <p className="font-mono text-[11px] text-muted-foreground">
            budget, deposit, currow, curcol, centerrow, centercol, terrain, owner, centerdeposit, ownedcount, turn, rows, cols, int, maxdeposit, random, opponent, nearby &lt;dir&gt; / nearby(d), canmove &lt;dir&gt; / canmove(d), min(a, b), max(a, b), abs(a)
          </p>
          <p className="font-mono text-[11px] text-muted-foreground">
            Precedence: ^ &gt; ! - &gt; * / % &gt; + - &gt; &lt; &lt;= &gt; &gt;= &gt; == != &gt; &amp;&amp; &gt; || · (&gt; 0 truthy)
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant="outline" className="gap-1 text-[10px]">
          <Sparkles className="h-3 w-3 text-primary" />
          Snippets
        </Badge>
        {SNIPPETS.map((snippet) => (
          <Button
            key={snippet.label}
            type="button"
            variant="secondary"
            size="sm"
            disabled={readOnly}
            onClick={() => onInsertSnippet(snippet.code)}
            className="h-8 px-2.5 text-xs"
          >
            {snippet.label}
          </Button>
        ))}
      </div>
    </div>
  );
}
