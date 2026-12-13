import { hexPolygonPoints } from "@/lib/hexGeometry";

export function TurnLifecycleDiagram() {
  return (
    <div
      data-testid="guide-diagram-lifecycle"
      className="overflow-x-auto rounded-lg border border-border bg-[var(--surface-canvas)] p-4"
    >
      <svg
        viewBox="0 0 800 188"
        className="mx-auto block h-auto w-full min-w-[640px] max-w-full"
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
          width="388"
          height="162"
          rx="10"
          fill="#0b1322"
          stroke="#1e3a5f"
          strokeWidth="1.5"
          strokeDasharray="5 4"
        />
        <text
          x="460"
          y="31"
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
          x="10"
          y="44"
          width="108"
          height="62"
          rx="8"
          fill="#0f172a"
          stroke="#475569"
          strokeWidth="1.5"
        />
        <text x="64" y="70" textAnchor="middle" fill="#f8fafc" fontSize="11" fontWeight="600">
          Waiting
        </text>
        <text
          x="64"
          y="87"
          textAnchor="middle"
          fill="#94a3b8"
          fontSize="9"
          fontFamily="ui-monospace, monospace"
        >
          LOBBY
        </text>

        <line
          x1="118"
          y1="75"
          x2="136"
          y2="75"
          stroke="#64748b"
          strokeWidth="1.5"
          markerEnd="url(#lifecycle-arrow)"
        />

        {/* 2. Initial Plan */}
        <rect
          x="138"
          y="44"
          width="114"
          height="62"
          rx="8"
          fill="#0f172a"
          stroke="#38bdf8"
          strokeWidth="1.5"
        />
        <text x="195" y="70" textAnchor="middle" fill="#f8fafc" fontSize="11" fontWeight="600">
          Initial Plan
        </text>
        <text
          x="195"
          y="87"
          textAnchor="middle"
          fill="#7dd3fc"
          fontSize="9"
          fontFamily="ui-monospace, monospace"
        >
          0 revCost (Free)
        </text>

        <line
          x1="252"
          y1="75"
          x2="274"
          y2="75"
          stroke="#2dd4bf"
          strokeWidth="1.5"
          markerEnd="url(#lifecycle-arrow-cyan)"
        />

        {/* 3a. Turn Start */}
        <rect
          x="276"
          y="44"
          width="120"
          height="62"
          rx="8"
          fill="#092927"
          stroke="#14b8a6"
          strokeWidth="1.5"
        />
        <text x="336" y="65" textAnchor="middle" fill="#ccfbf1" fontSize="10.5" fontWeight="600">
          Turn Start
        </text>
        <text x="336" y="81" textAnchor="middle" fill="#5eead4" fontSize="9">
          Interest (2× Gold)
        </text>
        <text x="336" y="94" textAnchor="middle" fill="#5eead4" fontSize="9">
          + Crew → Center
        </text>

        <line
          x1="396"
          y1="75"
          x2="410"
          y2="75"
          stroke="#2dd4bf"
          strokeWidth="1.5"
          markerEnd="url(#lifecycle-arrow-cyan)"
        />

        {/* 3b. Revision */}
        <rect
          x="412"
          y="44"
          width="110"
          height="62"
          rx="8"
          fill="#0f172a"
          stroke="#2dd4bf"
          strokeWidth="1.5"
        />
        <text x="467" y="65" textAnchor="middle" fill="#f8fafc" fontSize="10.5" fontWeight="600">
          Revision
        </text>
        <text x="467" y="81" textAnchor="middle" fill="#94a3b8" fontSize="9">
          Edit: -revCost
        </text>
        <text x="467" y="94" textAnchor="middle" fill="#94a3b8" fontSize="9">
          Keep: Free
        </text>

        <line
          x1="522"
          y1="75"
          x2="536"
          y2="75"
          stroke="#2dd4bf"
          strokeWidth="1.5"
          markerEnd="url(#lifecycle-arrow-cyan)"
        />

        {/* 3c. Executing */}
        <rect
          x="538"
          y="44"
          width="108"
          height="62"
          rx="8"
          fill="#1e1b4b"
          stroke="#818cf8"
          strokeWidth="1.5"
        />
        <text x="592" y="65" textAnchor="middle" fill="#e0e7ff" fontSize="10.5" fontWeight="600">
          Executing
        </text>
        <text x="592" y="81" textAnchor="middle" fill="#a5b4fc" fontSize="9">
          Run statements
        </text>
        <text x="592" y="94" textAnchor="middle" fill="#a5b4fc" fontSize="9">
          ≤ maxActions
        </text>

        {/* Loop-back arrow inside dashed container */}
        <path
          d="M 594 106 C 594 146, 336 146, 336 108"
          fill="none"
          stroke="#2dd4bf"
          strokeWidth="1.5"
          markerEnd="url(#lifecycle-arrow-cyan)"
        />
        <text
          x="465"
          y="162"
          textAnchor="middle"
          fill="#5eead4"
          fontSize="9.5"
          fontFamily="ui-monospace, monospace"
        >
          Next active player / next turn ↺
        </text>

        <line
          x1="646"
          y1="75"
          x2="670"
          y2="75"
          stroke="#64748b"
          strokeWidth="1.5"
          markerEnd="url(#lifecycle-arrow)"
        />

        {/* 4. Game Over */}
        <rect
          x="672"
          y="44"
          width="118"
          height="62"
          rx="8"
          fill="#2d1219"
          stroke="#f43f5e"
          strokeWidth="1.5"
        />
        <text x="731" y="65" textAnchor="middle" fill="#ffe4e6" fontSize="11" fontWeight="600">
          Game Over
        </text>
        <text x="731" y="81" textAnchor="middle" fill="#fda4af" fontSize="9">
          CC=0 · Territory
        </text>
        <text x="731" y="94" textAnchor="middle" fill="#fda4af" fontSize="9">
          or Turn Limit
        </text>
      </svg>
    </div>
  );
}

const COMPASS_HEXES = [
  { code: 1, name: "up", cx: 210, cy: 67 },
  { code: 2, name: "upright", cx: 284, cy: 110 },
  { code: 3, name: "downright", cx: 284, cy: 196 },
  { code: 4, name: "down", cx: 210, cy: 239 },
  { code: 5, name: "downleft", cx: 136, cy: 196 },
  { code: 6, name: "upleft", cx: 136, cy: 110 },
] as const;

export function HexDirectionCompassDiagram() {
  const hexSize = 46;
  const center = { cx: 210, cy: 153 };

  return (
    <div
      data-testid="guide-diagram-compass"
      className="flex flex-col items-center justify-center rounded-lg border border-border bg-[var(--surface-canvas)] p-3.5"
    >
      <svg
        viewBox="0 0 420 306"
        className="h-auto w-full max-w-[290px]"
        role="img"
        aria-label="Hex direction compass showing City Crew at the center surrounded by 1 up, 2 upright, 3 downright, 4 down, 5 downleft, and 6 upleft"
      >
        {/* Neighbor hexes */}
        {COMPASS_HEXES.map((item) => (
          <g key={item.code}>
            <polygon
              points={hexPolygonPoints(item.cx, item.cy, hexSize - 2)}
              fill="#111927"
              stroke="#3b4b63"
              strokeWidth="1.5"
            />
            <circle
              cx={item.cx}
              cy={item.cy - 14}
              r="10"
              fill="#0f172a"
              stroke="#2dd4bf"
              strokeWidth="1.2"
            />
            <text
              x={item.cx}
              y={item.cy - 10.5}
              textAnchor="middle"
              fill="#5eead4"
              fontSize="10.5"
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
            >
              {item.code}
            </text>
            <text
              x={item.cx}
              y={item.cy + 13}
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
          points={hexPolygonPoints(center.cx, center.cy, hexSize - 2)}
          fill="#0d4a42"
          stroke="#2dd4bf"
          strokeWidth="2.2"
        />
        <text
          x={center.cx}
          y={center.cy - 4}
          textAnchor="middle"
          fill="#ccfbf1"
          fontSize="11.5"
          fontWeight="700"
          fontFamily="ui-monospace, monospace"
        >
          CREW
        </text>
        <text
          x={center.cx}
          y={center.cy + 13}
          textAnchor="middle"
          fill="#5eead4"
          fontSize="10"
          fontFamily="ui-monospace, monospace"
        >
          (r, c)
        </text>
      </svg>
      <p className="mt-1 font-mono text-[11px] text-muted-foreground">
        Center hex: (currow, curcol)
      </p>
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
      className="flex flex-col gap-4"
    >
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {TERRAIN_HEX_CARDS.map((item) => (
          <div
            key={item.name}
            className="flex min-w-0 items-center gap-3 rounded-lg border border-border bg-[var(--surface-canvas)] p-3"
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
                fontSize="8.5"
                fontWeight="700"
                fontFamily="ui-monospace, monospace"
              >
                {item.short}
              </text>
            </svg>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <code className="break-all font-mono text-xs font-semibold text-foreground">
                  {item.name}
                </code>
                <span className="font-mono text-[11px] text-muted-foreground">
                  ={item.code}
                </span>
              </div>
              <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                {item.effect}
              </p>
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-col justify-center rounded-lg border border-border bg-[var(--surface-canvas)] p-4">
        <svg
          viewBox="0 0 640 164"
          className="mx-auto block h-auto w-full max-w-2xl"
          role="img"
          aria-label="Vision and radar comparison: Standard owned tiles reveal Radius 1, Watchtower reveals Radius 3, and Obstacles block Fog radar rays"
        >
          {/* Left: Watchtower Radius 3 */}
          <circle
            cx="160"
            cy="68"
            r="54"
            fill="#083344"
            fillOpacity="0.35"
            stroke="#67e8f9"
            strokeWidth="1.2"
            strokeDasharray="4 3"
          />
          <circle
            cx="160"
            cy="68"
            r="28"
            fill="#0d4a42"
            fillOpacity="0.45"
            stroke="#2dd4bf"
            strokeWidth="1.2"
          />
          <polygon
            points={hexPolygonPoints(160, 68, 19)}
            fill="#083344"
            stroke="#67e8f9"
            strokeWidth="2"
          />
          <text
            x="160"
            y="71"
            textAnchor="middle"
            fill="#a5f3fc"
            fontSize="9"
            fontWeight="700"
            fontFamily="ui-monospace, monospace"
          >
            TOWER
          </text>
          <text
            x="160"
            y="146"
            textAnchor="middle"
            fill="#94a3b8"
            fontSize="11"
            fontFamily="ui-monospace, monospace"
          >
            Radius 1 vs Watchtower Radius 3
          </text>

          {/* Divider */}
          <line x1="320" y1="14" x2="320" y2="148" stroke="#1e293b" strokeWidth="1" />

          {/* Right: Obstacle blocking Fog radar */}
          <polygon
            points={hexPolygonPoints(388, 68, 21)}
            fill="#0d4a42"
            stroke="#2dd4bf"
            strokeWidth="1.8"
          />
          <text
            x="388"
            y="71"
            textAnchor="middle"
            fill="#ccfbf1"
            fontSize="9.5"
            fontWeight="700"
            fontFamily="ui-monospace, monospace"
          >
            CREW
          </text>

          <line
            x1="411"
            y1="68"
            x2="443"
            y2="68"
            stroke="#f59e0b"
            strokeWidth="2"
            strokeDasharray="3 2"
          />
          <polygon
            points={hexPolygonPoints(468, 68, 21)}
            fill="#111318"
            stroke="#64748b"
            strokeWidth="1.8"
          />
          <text
            x="468"
            y="71"
            textAnchor="middle"
            fill="#cbd5e1"
            fontSize="9.5"
            fontWeight="700"
            fontFamily="ui-monospace, monospace"
          >
            MTN
          </text>
          <text
            x="512"
            y="72"
            textAnchor="middle"
            fill="#fb7185"
            fontSize="13"
            fontWeight="700"
          >
            ×
          </text>
          <polygon
            points={hexPolygonPoints(556, 68, 21)}
            fill="#0a101b"
            stroke="#263248"
            strokeWidth="1.5"
            strokeDasharray="3 2"
          />
          <text
            x="556"
            y="71"
            textAnchor="middle"
            fill="#94a3b8"
            fontSize="9.5"
            fontWeight="700"
            fontFamily="ui-monospace, monospace"
          >
            FOG
          </text>
          <text
            x="480"
            y="146"
            textAnchor="middle"
            fill="#94a3b8"
            fontSize="11"
            fontFamily="ui-monospace, monospace"
          >
            Obstacles block Fog radar rays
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
      className="grid grid-cols-1 gap-3"
    >
      <div className="min-w-0 rounded-lg border border-border bg-[var(--surface-canvas)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <code className="font-mono text-xs font-semibold text-primary">
            opponent
          </code>
          <span className="font-mono text-[11px] text-muted-foreground">
            10 × dist + dir
          </span>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-2 font-mono">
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

      <div className="min-w-0 rounded-lg border border-border bg-[var(--surface-canvas)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <code className="font-mono text-xs font-semibold text-primary">
            nearby &lt;dir&gt;
          </code>
          <span className="font-mono text-[11px] text-muted-foreground">
            100 × dist + digits
          </span>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-2 font-mono">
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
