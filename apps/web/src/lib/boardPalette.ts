export interface TerrainPaletteEntry {
  fill: string;
  stroke: string;
  accent: string;
  textClass: string;
  badgeClass: string;
}

export const TERRAIN_PALETTE = {
  GOLD_VEIN: {
    fill: "#2a1f0a",
    stroke: "#f59e0b",
    accent: "#fbbf24",
    textClass: "text-amber-300",
    badgeClass: "border-[#f59e0b] bg-[#2a1f0a] text-amber-300",
  },
  OBSTACLE: {
    fill: "#111318",
    stroke: "#334155",
    accent: "#64748b",
    textClass: "text-slate-300",
    badgeClass: "border-[#334155] bg-[#111318] text-slate-300",
  },
  FORTRESS: {
    fill: "#172554",
    stroke: "#38bdf8",
    accent: "#93c5fd",
    textClass: "text-sky-300",
    badgeClass: "border-[#38bdf8] bg-[#172554] text-sky-300",
  },
  WATCHTOWER: {
    fill: "#083344",
    stroke: "#67e8f9",
    accent: "#67e8f9",
    textClass: "text-cyan-300",
    badgeClass: "border-[#67e8f9] bg-[#083344] text-cyan-300",
  },
  RUIN: {
    fill: "#2e1065",
    stroke: "#d8b4fe",
    accent: "#d8b4fe",
    textClass: "text-purple-300",
    badgeClass: "border-[#d8b4fe] bg-[#2e1065] text-purple-300",
  },
} as const satisfies Record<string, TerrainPaletteEntry>;

export type SpecialTerrainKey = keyof typeof TERRAIN_PALETTE;
