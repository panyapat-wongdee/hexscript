// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  HEX_DIRECTIONS,
  computeBoardMetrics,
  defaultMinSpawnDistance,
  hexCenter,
  hexPolygonPoints,
  hexShortestDistance,
  maxCornerHexDistance,
  stepHexCoord,
} from "@/lib/hexGeometry";

describe("hexGeometry", () => {
  it("applies HexGrid even-column downward offset parity (col % 2 === 0)", () => {
    const size = 28;
    const padding = 16;
    const hexHeight = Math.sqrt(3) * size;

    const evenCol = hexCenter(2, 0, size, padding);
    const oddCol = hexCenter(2, 1, size, padding);
    const nextEvenCol = hexCenter(2, 2, size, padding);

    expect(evenCol.cy - oddCol.cy).toBeCloseTo(0.5 * hexHeight, 6);
    expect(nextEvenCol.cy).toBeCloseTo(evenCol.cy, 6);
    expect(oddCol.cx - evenCol.cx).toBeCloseTo(1.5 * size, 6);
    expect(nextEvenCol.cx - oddCol.cx).toBeCloseTo(1.5 * size, 6);

    const nextRow = hexCenter(3, 0, size, padding);
    expect(nextRow.cy - evenCol.cy).toBeCloseTo(hexHeight, 6);
  });

  it("steps across all 6 directions for even and odd columns matching HexGrid.step", () => {
    // Even column (row=2, col=2)
    expect(stepHexCoord(6, 6, 2, 2, "up")).toEqual({ row: 1, col: 2 });
    expect(stepHexCoord(6, 6, 2, 2, "upright")).toEqual({ row: 2, col: 3 });
    expect(stepHexCoord(6, 6, 2, 2, "downright")).toEqual({ row: 3, col: 3 });
    expect(stepHexCoord(6, 6, 2, 2, "down")).toEqual({ row: 3, col: 2 });
    expect(stepHexCoord(6, 6, 2, 2, "downleft")).toEqual({ row: 3, col: 1 });
    expect(stepHexCoord(6, 6, 2, 2, "upleft")).toEqual({ row: 2, col: 1 });

    // Odd column (row=2, col=3)
    expect(stepHexCoord(6, 6, 2, 3, "up")).toEqual({ row: 1, col: 3 });
    expect(stepHexCoord(6, 6, 2, 3, "upright")).toEqual({ row: 1, col: 4 });
    expect(stepHexCoord(6, 6, 2, 3, "downright")).toEqual({ row: 2, col: 4 });
    expect(stepHexCoord(6, 6, 2, 3, "down")).toEqual({ row: 3, col: 3 });
    expect(stepHexCoord(6, 6, 2, 3, "downleft")).toEqual({ row: 2, col: 2 });
    expect(stepHexCoord(6, 6, 2, 3, "upleft")).toEqual({ row: 1, col: 2 });
  });

  it("maintains exact Euclidean neighbor distance from hexCenter across all 6 directions", () => {
    const size = 28;
    const hexHeight = Math.sqrt(3) * size;

    for (const start of [
      { row: 2, col: 2 },
      { row: 2, col: 3 },
    ]) {
      const origin = hexCenter(start.row, start.col, size, 16);
      for (const dir of HEX_DIRECTIONS) {
        const next = stepHexCoord(6, 6, start.row, start.col, dir);
        expect(next).not.toBeNull();
        const target = hexCenter(next!.row, next!.col, size, 16);
        const dist = Math.hypot(target.cx - origin.cx, target.cy - origin.cy);
        expect(dist).toBeCloseTo(hexHeight, 5);
      }
    }
  });

  it("clips out-of-bounds steps and invalid origin coordinates to null", () => {
    // Top-left corner (0, 0) on even column: up, upleft, downleft are out of bounds
    expect(stepHexCoord(4, 4, 0, 0, "up")).toBeNull();
    expect(stepHexCoord(4, 4, 0, 0, "upleft")).toBeNull();
    expect(stepHexCoord(4, 4, 0, 0, "downleft")).toBeNull();
    expect(stepHexCoord(4, 4, 0, 0, "upright")).toEqual({ row: 0, col: 1 });
    expect(stepHexCoord(4, 4, 0, 0, "downright")).toEqual({ row: 1, col: 1 });
    expect(stepHexCoord(4, 4, 0, 0, "down")).toEqual({ row: 1, col: 0 });

    // Bottom-right corner (3, 3) on odd column
    expect(stepHexCoord(4, 4, 3, 3, "down")).toBeNull();
    expect(stepHexCoord(4, 4, 3, 3, "upright")).toBeNull();
    expect(stepHexCoord(4, 4, 3, 3, "downright")).toBeNull();
    expect(stepHexCoord(4, 4, 3, 3, "upleft")).toEqual({ row: 2, col: 2 });
    expect(stepHexCoord(4, 4, 3, 3, "downleft")).toEqual({ row: 3, col: 2 });

    // Invalid origins
    expect(stepHexCoord(4, 4, -1, 0, "down")).toBeNull();
    expect(stepHexCoord(4, 4, 4, 0, "up")).toBeNull();
    expect(stepHexCoord(0, 4, 0, 0, "down")).toBeNull();
  });

  it("computes flat-top polygon vertices at 0, 60, 120, 180, 240, 300 degrees", () => {
    const cx = 100;
    const cy = 80;
    const size = 20;
    const points = hexPolygonPoints(cx, cy, size)
      .split(" ")
      .map((pair) => pair.split(",").map(Number));

    expect(points).toHaveLength(6);
    // 0 deg (right vertex) & 180 deg (left vertex)
    expect(points[0][0]).toBeCloseTo(120, 2);
    expect(points[0][1]).toBeCloseTo(80, 2);
    expect(points[3][0]).toBeCloseTo(80, 2);
    expect(points[3][1]).toBeCloseTo(80, 2);

    // Flat bottom edge (60 deg and 120 deg share same y)
    expect(points[1][1]).toBeCloseTo(points[2][1], 2);
    expect(points[1][1]).toBeGreaterThan(cy);

    // Flat top edge (240 deg and 300 deg share same y)
    expect(points[4][1]).toBeCloseTo(points[5][1], 2);
    expect(points[4][1]).toBeLessThan(cy);
  });

  it("computes board metrics enclosing all tiles up to 30x30", () => {
    const size = 28;
    const padding = 16;
    const metrics = computeBoardMetrics(30, 30, size, padding);

    expect(metrics.hexWidth).toBe(56);
    expect(metrics.hexHeight).toBeCloseTo(Math.sqrt(3) * 28, 6);
    expect(metrics.colStep).toBe(42);

    const lastEvenBottom = hexCenter(29, 28, size, padding);
    const lastColRight = hexCenter(29, 29, size, padding);

    expect(lastColRight.cx + size + padding).toBeCloseTo(metrics.width, 5);
    expect(lastEvenBottom.cy + metrics.hexHeight * 0.5 + padding).toBeCloseTo(
      metrics.height,
      5
    );
  });

  it("computes shortest hex distance, max corner distance, and defaultMinSpawnDistance matching backend", () => {
    expect(hexShortestDistance(8, 8, 2, 2, 2, 2)).toBe(0);
    expect(maxCornerHexDistance(4, 4)).toBe(5);
    expect(defaultMinSpawnDistance(4, 4)).toBe(3);
    expect(defaultMinSpawnDistance(8, 8)).toBe(5);
    expect(defaultMinSpawnDistance(20, 15)).toBe(9);
    expect(defaultMinSpawnDistance(28, 22)).toBe(14);
  });
});
