export interface HexCoord {
  row: number;
  col: number;
}

export type HexDirection =
  | "up"
  | "upright"
  | "downright"
  | "down"
  | "downleft"
  | "upleft";

export const HEX_DIRECTIONS: readonly HexDirection[] = [
  "up",
  "upright",
  "downright",
  "down",
  "downleft",
  "upleft",
];

export interface HexCenter {
  cx: number;
  cy: number;
}

export interface BoardMetrics {
  width: number;
  height: number;
  hexWidth: number;
  hexHeight: number;
  colStep: number;
  size: number;
  padding: number;
}

const SQRT_3 = Math.sqrt(3);
const FLAT_TOP_ANGLES_DEG = [0, 60, 120, 180, 240, 300] as const;

/**
 * Returns whether 0-based `(row, col)` falls within a `rows x cols` grid.
 */
export function isInHexBounds(
  rows: number,
  cols: number,
  row: number,
  col: number
): boolean {
  return rows > 0 && cols > 0 && row >= 0 && row < rows && col >= 0 && col < cols;
}

/**
 * Computes the SVG center `(cx, cy)` for a flat-top hex using HexGrid.java
 * even-column downward offset parity (`col % 2 === 0` shifted down by `0.5 * hexHeight`).
 */
export function hexCenter(
  row: number,
  col: number,
  size = 28,
  padding = 16
): HexCenter {
  const hexHeight = SQRT_3 * size;
  const colStep = 1.5 * size;
  const cx = padding + size + col * colStep;
  const cy =
    padding +
    hexHeight * 0.5 +
    row * hexHeight +
    (col % 2 === 0 ? hexHeight * 0.5 : 0);
  return { cx, cy };
}

/**
 * Returns the SVG `<polygon points="..." />` string for a flat-top hexagon
 * centered at `(cx, cy)` with circumradius `size` (vertices at 0, 60, 120, 180, 240, 300 deg).
 */
export function hexPolygonPoints(
  cx: number,
  cy: number,
  size: number
): string {
  return FLAT_TOP_ANGLES_DEG.map((deg) => {
    const rad = (deg * Math.PI) / 180;
    const x = cx + size * Math.cos(rad);
    const y = cy + size * Math.sin(rad);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(" ");
}

/**
 * Computes overall SVG viewport metrics for a `rows x cols` flat-top hex board.
 */
export function computeBoardMetrics(
  rows: number,
  cols: number,
  size = 28,
  padding = 16
): BoardMetrics {
  const hexWidth = 2 * size;
  const hexHeight = SQRT_3 * size;
  const colStep = 1.5 * size;

  if (rows <= 0 || cols <= 0) {
    return {
      width: padding * 2,
      height: padding * 2,
      hexWidth,
      hexHeight,
      colStep,
      size,
      padding,
    };
  }

  const width = padding * 2 + hexWidth + (cols - 1) * colStep;
  const height = padding * 2 + (rows + 0.5) * hexHeight;

  return {
    width,
    height,
    hexWidth,
    hexHeight,
    colStep,
    size,
    padding,
  };
}

/**
 * Steps one tile from 0-based `(row, col)` in `dir` matching `HexGrid.step(...)`
 * even-column downward parity, returning `null` if out of bounds.
 */
export function stepHexCoord(
  rows: number,
  cols: number,
  row: number,
  col: number,
  dir: HexDirection
): HexCoord | null {
  if (!isInHexBounds(rows, cols, row, col)) {
    return null;
  }

  const evenCol = col % 2 === 0;
  let nextRow: number;
  let nextCol: number;

  switch (dir) {
    case "up":
      nextRow = row - 1;
      nextCol = col;
      break;
    case "down":
      nextRow = row + 1;
      nextCol = col;
      break;
    case "upright":
      nextRow = evenCol ? row : row - 1;
      nextCol = col + 1;
      break;
    case "downright":
      nextRow = evenCol ? row + 1 : row;
      nextCol = col + 1;
      break;
    case "downleft":
      nextRow = evenCol ? row + 1 : row;
      nextCol = col - 1;
      break;
    case "upleft":
      nextRow = evenCol ? row : row - 1;
      nextCol = col - 1;
      break;
  }

  if (!isInHexBounds(rows, cols, nextRow, nextCol)) {
    return null;
  }
  return { row: nextRow, col: nextCol };
}

/**
 * BFS shortest path distance in hex steps between `(r1, c1)` and `(r2, c2)`
 * matching `HexGrid.shortestDistance`.
 */
export function hexShortestDistance(
  rows: number,
  cols: number,
  r1: number,
  c1: number,
  r2: number,
  c2: number
): number {
  if (!isInHexBounds(rows, cols, r1, c1) || !isInHexBounds(rows, cols, r2, c2)) {
    return -1;
  }
  if (r1 === r2 && c1 === c2) {
    return 0;
  }
  const visited = new Uint8Array(rows * cols);
  const queueRow: number[] = [r1];
  const queueCol: number[] = [c1];
  const queueDist: number[] = [0];
  visited[r1 * cols + c1] = 1;
  let head = 0;

  while (head < queueRow.length) {
    const r = queueRow[head];
    const c = queueCol[head];
    const d = queueDist[head];
    head++;

    for (const dir of HEX_DIRECTIONS) {
      const next = stepHexCoord(rows, cols, r, c, dir);
      if (!next) continue;
      if (next.row === r2 && next.col === c2) {
        return d + 1;
      }
      const idx = next.row * cols + next.col;
      if (!visited[idx]) {
        visited[idx] = 1;
        queueRow.push(next.row);
        queueCol.push(next.col);
        queueDist.push(d + 1);
      }
    }
  }
  return -1;
}

export function maxCornerHexDistance(rows: number, cols: number): number {
  const corners: readonly [number, number][] = [
    [0, 0],
    [0, cols - 1],
    [rows - 1, 0],
    [rows - 1, cols - 1],
  ];
  let maxDist = 1;
  for (let i = 0; i < corners.length; i++) {
    for (let j = i + 1; j < corners.length; j++) {
      const dist = hexShortestDistance(
        rows,
        cols,
        corners[i][0],
        corners[i][1],
        corners[j][0],
        corners[j][1]
      );
      if (dist > maxDist) {
        maxDist = dist;
      }
    }
  }
  return maxDist;
}

export function defaultMinSpawnDistance(rows: number, cols: number): number {
  const preferred = Math.max(2, Math.ceil(Math.min(rows, cols) * 0.6));
  return Math.min(preferred, maxCornerHexDistance(rows, cols));
}
