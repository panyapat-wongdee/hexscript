package com.hexscript.api.dto;

import java.util.List;

/**
 * Public Room Browser payload reporting active room utilization and sanitized room summaries.
 */
public record RoomBrowserResponse(
        int activeCount,
        int maxRooms,
        List<RoomSummaryItem> rooms
) {
    public RoomBrowserResponse {
        rooms = rooms == null ? List.of() : List.copyOf(rooms);
    }
}
