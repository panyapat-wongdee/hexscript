import { hexPolygonPoints } from "@/lib/hexGeometry";

export function TurnLifecycleDiagram() {
  return (
    <div
      data-testid="guide-diagram-lifecycle"
      className="overflow-x-auto rounded-lg border border-border bg-[var(--surface-canvas)] p-3"
    >
      <svg
        viewBox="0 0 760 156"
        className="mx-auto block h-auto w-full min-w-[600px] max-w-3xl"
        role="img"
        aria-label="Match lifecycle flow: Waiting, Initial Plan (free), repeating Turn Loop (Turn Start interest and Crew reset, Revision, Executing up to maxActionsPerTurn), and Game Over"
      >
        <defs>
          <marker
            id="lifecycle-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 8 5 L 0 9 z" fill="#64748b" />
          </marker>
          <marker
            id="lifecycle-arrow-cyan"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 8 5 L 0 9 z" fill="#2dd4bf" />
          </marker>
        </defs>

        {/* Per-turn loop container */}
        <rect
          x="266"
          y="14"
          width="350"
          height="112"
          rx="10"
          fill="#0b1322"
          stroke="#1e3a5f"
          strokeWidth="1.5"
          strokeDasharray="5 4"
        />
        <text
          x="441"
          y="30"
          textAnchor="middle"
          fill="#5eead4"
          fontSize="10"
          fontWeight="600"
          fontFamily="ui-monospace, monospace"
        >
          PER-TURN LOOP (ROUND 1 .. MAX TURNS)
        </text>

        {/* 1. Waiting */}
        <rect
          x="12"
          y="46"
          width="102"
          height="52"
          rx="8"
          fill="#0f172a"
          stroke="#475569"
          strokeWidth="1.5"
        />
        <text x="63" y="68" textAnchor="middle" fill="#f8fafc" fontSize="11" fontWeight="600">
          Waiting
        </text>
        <text
          x="63"
          y="84"
          textAnchor="middle"
          fill="#94a3b8"
          fontSize="9"
          fontFamily="ui-monospace, monospace"
        >
          LOBBY
        </text>

        <line
          x1="114"
          y1="72"
          x2="136"
          y2="72"
          stroke="#64748b"
          strokeWidth="1.5"
          markerEnd="url(#lifecycle-arrow)"
        />

        {/* 2. Initial Plan */}
        <rect
          x="138"
          y="46"
          width="112"
          height="52"
          rx="8"
          fill="#0f172a"
          stroke="#38bdf8"
          strokeWidth="1.5"
        />
        <text x="194" y="68" textAnchor="middle" fill="#f8fafc" fontSize="11" fontWeight="600">
          Initial Plan
        </text>
        <text
          x="194"
          y="84"
          textAnchor="middle"
          fill="#7dd3fc"
          fontSize="9"
          fontFamily="ui-monospace, monospace"
        >
          0 revCost (Free)
        </text>

        <line
          x1="250"
          y1="72"
          x2="274"
          y2="72"
          stroke="#2dd4bf"
          strokeWidth="1.5"
          markerEnd="url(#lifecycle-arrow-cyan)"
        />

        {/* 3a. Turn Start */}
        <rect
          x="276"
          y="44"
          width="104"
          height="56"
          rx="8"
          fill="#092927"
          stroke="#14b8a6"
          strokeWidth="1.5"
        />
        <text x="328" y="64" textAnchor="middle" fill="#ccfbf1" fontSize="10.5" fontWeight="600">
          Turn Start
        </text>
        <text x="328" y="79" textAnchor="middle" fill="#5eead4" fontSize="9">
          Interest (2× Gold)
        </text>
        <text x="328" y="91" textAnchor="middle" fill="#5eead4" fontSize="9">
          + Crew → Center
        </text>

        <line
          x1="380"
          y1="72"
          x2="396"
          y2="72"
          stroke="#2dd4bf"
          strokeWidth="1.5"
          markerEnd="url(#lifecycle-arrow-cyan)"
        />

        {/* 3b. Revision */}
        <rect
          x="398"
          y="44"
          width="98"
          height="56"
          rx="8"
          fill="#0f172a"
          stroke="#2dd4bf"
          strokeWidth="1.5"
        />
        <text x="447" y="65" textAnchor="middle" fill="#f8fafc" fontSize="10.5" fontWeight="600">
          Revision
        </text>
        <text x="447" y="80" textAnchor="middle" fill="#94a3b8" fontSize="9">
          Edit: -revCost
        </text>
        <text x="447" y="92" textAnchor="middle" fill="#94a3b8" fontSize="9">
          Keep: Free
        </text>

        <line
          x1="496"
          y1="72"
          x2="512"
          y2="72"
          stroke="#2dd4bf"
          strokeWidth="1.5"
          markerEnd="url(#lifecycle-arrow-cyan)"
        />

        {/* 3c. Executing */}
        <rect
          x="514"
          y="44"
          width="94"
          height="56"
          rx="8"
          fill="#1e1b4b"
          stroke="#818cf8"
          strokeWidth="1.5"
        />
        <text x="561" y="65" textAnchor="middle" fill="#e0e7ff" fontSize="10.5" fontWeight="600">
          Executing
        </text>
        <text x="561" y="80" textAnchor="middle" fill="#a5b4fc" fontSize="9">
          Run statements
        </text>
        <text x="561" y="92" textAnchor="middle" fill="#a5b4fc" fontSize="9">
          ≤ maxActions
        </text>

        {/* Loop-back arrow */}
        <path
          d="M 561 100 C 561 142, 328 142, 328 102"
          fill="none"
          stroke="#2dd4bf"
          strokeWidth="1.5"
          markerEnd="url(#lifecycle-arrow-cyan)"
        />
        <text
          x="445"
          y="144"
          textAnchor="middle"
          fill="#5eead4"
          fontSize="9.5"
          fontFamily="ui-monospace, monospace"
        >
          Next active player / next turn ↺
        </text>

        <line
          x1="608"
          y1="72"
          x2="640"
          y2="72"
          stroke="#64748b"
          strokeWidth="1.5"
          markerEnd="url(#lifecycle-arrow)"
        />

        {/* 4. Game Over */}
        <rect
          x="642"
          y="44"
          width="106"
          height="56"
          rx="8"
          fill="#2d1219"
          stroke="#f43f5e"
          strokeWidth="1.5"
        />
        <text x="695" y="65" textAnchor="middle" fill="#ffe4e6" fontSize="11" fontWeight="600">
          Game Over
        </text>
        <text x="695" y="80" textAnchor="middle" fill="#fda4af" fontSize="8.8">
          CC=0 · Domination
        </text>
        <text x="695" y="92" textAnchor="middle" fill="#fda4af" fontSize="8.8">
          or Turn Limit
        </text>
      </svg>
    </div>
  );
}

const COMPASS_HEXES = [
  { code: 1, name: "up", cx: 180, cy: 52 },
  { code: 2, name: "upright", cx: 243, cy: 88 },
  { code: 3, name: "downright", cx: 243, cy: 162 },
  { code: 4, name: "down", cx: 180, cy: 198 },
  { code: 5, name: "downleft", cx: 117, cy: 162 },
  { code: 6, name: "upleft", cx: 117, cy: 88 },
] as const;

export function HexDirectionCompassDiagram() {
  const hexSize = 36;
  const center = { cx: 180, cy: 125 };

  return (
    <div
      data-testid="guide-diagram-compass"
      className="flex flex-col items-center justify-center rounded-lg border border-border bg-[var(--surface-canvas)] p-3"
    >
      <svg
        viewBox="0 0 360 250"
        className="h-auto w-full max-w-[270px]"
        role="img"
        aria-label="Hex direction compass showing City Crew at the center surrounded by 1 up, 2 upright, 3 downright, 4 down, 5 downleft, and 6 upleft"
      >
        {/* Neighbor hexes */}
        {COMPASS_HEXES.map((item) => (
          <g key={item.code}>
            <polygon
              points={hexPolygonPoints(item.cx, item.cy, hexSize - 1.5)}
              fill="#111927"
              stroke="#3b4b63"
              strokeWidth="1.5"
            />
            <circle
              cx={item.cx}
              cy={item.cy - 11}
              r="9"
              fill="#0f172a"
              stroke="#2dd4bf"
              strokeWidth="1.2"
            />
            <text
              x={item.cx}
              y={item.cy - 7.5}
              textAnchor="middle"
              fill="#5eead4"
              fontSize="10"
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
            >
              {item.code}
            </text>
            <text
              x={item.cx}
              y={item.cy + 12}
              textAnchor="middle"
              fill="#f8fafc"
              fontSize="10"
              fontWeight="600"
              fontFamily="ui-monospace, monospace"
            >
              {item.name}
            </text>
          </g>
        ))}

        {/* Center Crew Hex */}
        <polygon
          points={hexPolygonPoints(center.cx, center.cy, hexSize - 1.5)}
          fill="#0d4a42"
          stroke="#2dd4bf"
          strokeWidth="2.2"
        />
        <text
          x={center.cx}
          y={center.cy - 2}
          textAnchor="middle"
          fill="#ccfbf1"
          fontSize="10.5"
          fontWeight="700"
          fontFamily="ui-monospace, monospace"
        >
          CREW
        </text>
        <text
          x={center.cx}
          y={center.cy + 12}
          textAnchor="middle"
          fill="#5eead4"
          fontSize="9"
          fontFamily="ui-monospace, monospace"
        >
          (currow, curcol)
        </text>
      </svg>
    </div>
  );
}

const TERRAIN_HEX_CARDS = [
  {
    code: 1,
    name: "GOLD_VEIN",
    short: "GOLD",
    effect: "2× Interest Rate",
    fill: "#2a1f0a",
    stroke: "#f59e0b",
    text: "#fcd34d",
  },
  {
    code: 2,
    name: "OBSTACLE",
    short: "MTN",
    effect: "Blocks Move, Shoot & Fog Radar",
    fill: "#111318",
    stroke: "#64748b",
    text: "#cbd5e1",
  },
  {
    code: 3,
    name: "FORTRESS",
    short: "FORT",
    effect: "Halves Incoming Shoot Damage",
    fill: "#172554",
    stroke: "#38bdf8",
    text: "#7dd3fc",
  },
  {
    code: 4,
    name: "WATCHTOWER",
    short: "TOWER",
    effect: "Expands Fog Vision to Radius 3",
    fill: "#083344",
    stroke: "#67e8f9",
    text: "#a5f3fc",
  },
  {
    code: 5,
    name: "RUIN",
    short: "RUIN",
    effect: "+500 One-Time Bounty on Claim",
    fill: "#2e1065",
    stroke: "#d8b4fe",
    text: "#e9d5ff",
  },
] as const;

export function TerrainVisionDiagram() {
  return (
    <div
      data-testid="guide-diagram-terrain"
      className="grid gap-4 lg:grid-cols-[1.25fr_1fr]"
    >
      <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
        {TERRAIN_HEX_CARDS.map((item) => (
          <div
            key={item.name}
            className="flex items-center gap-3 rounded-lg border border-border bg-[var(--surface-canvas)] p-2.5"
          >
            <svg
              viewBox="0 0 60 54"
              className="h-11 w-12 shrink-0"
              aria-hidden="true"
            >
              <polygon
                points={hexPolygonPoints(30, 27, 24)}
                fill={item.fill}
                stroke={item.stroke}
                strokeWidth="2"
              />
              <text
                x="30"
                y="30"
                textAnchor="middle"
                fill={item.text}
                fontSize="9"
                fontWeight="700"
                fontFamily="ui-monospace, monospace"
              >
                {item.short}
              </text>
            </svg>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <code className="font-mono text-[11px] font-semibold text-foreground">
                  {item.name}
                </code>
                <span className="font-mono text-[10px] text-muted-foreground">
                  ={item.code}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                {item.effect}
              </p>
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-col justify-center rounded-lg border border-border bg-[var(--surface-canvas)] p-3">
        <svg
          viewBox="0 0 320 132"
          className="h-auto w-full"
          role="img"
          aria-label="Vision and radar comparison: Standard owned tiles reveal Radius 1, Watchtower reveals Radius 3, and Obstacles block Fog radar rays"
        >
          {/* Left: Watchtower Radius 3 */}
          <circle
            cx="84"
            cy="62"
            r="52"
            fill="#083344"
            fillOpacity="0.35"
            stroke="#67e8f9"
            strokeWidth="1.2"
            strokeDasharray="4 3"
          />
          <circle
            cx="84"
            cy="62"
            r="24"
            fill="#0d4a42"
            fillOpacity="0.45"
            stroke="#2dd4bf"
            strokeWidth="1.2"
          />
          <polygon
            points={hexPolygonPoints(84, 62, 16)}
            fill="#083344"
            stroke="#67e8f9"
            strokeWidth="2"
          />
          <text
            x="84"
            y="65"
            textAnchor="middle"
            fill="#a5f3fc"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="ui-monospace, monospace"
          >
            TOWER
          </text>
          <text
            x="84"
            y="124"
            textAnchor="middle"
            fill="#94a3b8"
            fontSize="9.5"
            fontFamily="ui-monospace, monospace"
          >
            Radius 1 vs Tower Radius 3
          </text>

          {/* Divider */}
          <line x1="162" y1="12" x2="162" y2="120" stroke="#1e293b" strokeWidth="1" />

          {/* Right: Obstacle blocking Fog radar */}
          <polygon
            points={hexPolygonPoints(196, 58, 17)}
            fill="#0d4a42"
            stroke="#2dd4bf"
            strokeWidth="1.8"
          />
          <text
            x="196"
            y="61"
            textAnchor="middle"
            fill="#ccfbf1"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="ui-monospace, monospace"
          >
            CREW
          </text>

          <line
            x1="214"
            y1="58"
            x2="233"
            y2="58"
            stroke="#f59e0b"
            strokeWidth="2"
            strokeDasharray="3 2"
          />
          <polygon
            points={hexPolygonPoints(252, 58, 17)}
            fill="#111318"
            stroke="#64748b"
            strokeWidth="1.8"
          />
          <text
            x="252"
            y="61"
            textAnchor="middle"
            fill="#cbd5e1"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="ui-monospace, monospace"
          >
            MTN
          </text>
          <text
            x="275"
            y="61"
            textAnchor="middle"
            fill="#fb7185"
            fontSize="11"
            fontWeight="700"
          >
            ×
          </text>
          <polygon
            points={hexPolygonPoints(298, 58, 17)}
            fill="#0a101b"
            stroke="#263248"
            strokeWidth="1.5"
            strokeDasharray="3 2"
          />
          <text
            x="298"
            y="61"
            textAnchor="middle"
            fill="#94a3b8"
            fontSize="8.5"
            fontWeight="700"
            fontFamily="ui-monospace, monospace"
          >
            FOG
          </text>
          <text
            x="246"
            y="124"
            textAnchor="middle"
            fill="#94a3b8"
            fontSize="9.5"
            fontFamily="ui-monospace, monospace"
          >
            Obstacles block Fog radar
          </text>
        </svg>
      </div>
    </div>
  );
}

export function RadarEncodingDiagram() {
  return (
    <div
      data-testid="guide-diagram-radar"
      className="grid gap-3 sm:grid-cols-2"
    >
      <div className="rounded-lg border border-border bg-[var(--surface-canvas)] p-3">
        <div className="flex items-center justify-between gap-2">
          <code className="font-mono text-xs font-semibold text-primary">
            opponent
          </code>
          <span className="font-mono text-[11px] text-muted-foreground">
            10 × dist + dir
          </span>
        </div>
        <div className="mt-2.5 flex items-center gap-2 font-mono">
          <div className="rounded border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 text-center">
            <div className="text-sm font-bold text-cyan-300">3</div>
            <div className="text-[10px] text-cyan-200/80">dist (opp / 10)</div>
          </div>
          <span className="text-muted-foreground">+</span>
          <div className="rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-center">
            <div className="text-sm font-bold text-amber-300">2</div>
            <div className="text-[10px] text-amber-200/80">upright (opp % 10)</div>
          </div>
          <span className="text-muted-foreground">=</span>
          <span className="text-sm font-bold text-foreground">32</span>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-[var(--surface-canvas)] p-3">
        <div className="flex items-center justify-between gap-2">
          <code className="font-mono text-xs font-semibold text-primary">
            nearby &lt;dir&gt;
          </code>
          <span className="font-mono text-[11px] text-muted-foreground">
            100 × dist + digits
          </span>
        </div>
        <div className="mt-2.5 flex items-center gap-2 font-mono">
          <div className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-center">
            <div className="text-sm font-bold text-emerald-300">1</div>
            <div className="text-[10px] text-emerald-200/80">adj (scan / 100)</div>
          </div>
          <span className="text-muted-foreground">+</span>
          <div className="rounded border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-center">
            <div className="text-sm font-bold text-rose-300">02</div>
            <div className="text-[10px] text-rose-200/80">10^(2+1)=1000</div>
          </div>
          <span className="text-muted-foreground">=</span>
          <span className="text-sm font-bold text-foreground">102</span>
        </div>
      </div>
    </div>
  );
}
