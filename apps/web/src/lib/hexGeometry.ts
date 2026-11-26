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
