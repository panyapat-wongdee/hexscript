package com.hexscript.api.dto;

/**
 * Per-viewer Fog-of-War projection of a single hex tile.
 */
public record TileView(
        int row,
        int col,
        String visibility,
        Integer ownerSeat,
        String type,
        Integer deposit,
        String terrain
) {
    public TileView(
            int row,
            int col,
            String visibility,
            Integer ownerSeat,
            String type,
            Integer deposit
    ) {
        this(row, col, visibility, ownerSeat, type, deposit, "NORMAL");
    }

    public TileView {
        terrain = (terrain == null || terrain.isBlank()) ? "NORMAL" : terrain;
    }
}
