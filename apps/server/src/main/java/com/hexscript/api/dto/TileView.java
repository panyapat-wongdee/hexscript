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
        Integer deposit
) {
}
