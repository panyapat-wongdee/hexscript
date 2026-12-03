package com.hexscript.api.dto;

import java.util.List;

/**
 * Public Room Browser payload reporting active room utilization and sanitized room summaries.
 */
public record RoomBrowserResponse(
        int activeCount,
        int maxRooms,
        List<RoomSummaryItem> rooms,
        long serverNowEpochMs
) {
    public RoomBrowserResponse(
            int activeCount,
            int maxRooms,
            List<RoomSummaryItem> rooms
    ) {
        this(activeCount, maxRooms, rooms, 0L);
    }

    public RoomBrowserResponse {
        rooms = rooms == null ? List.of() : List.copyOf(rooms);
    }
}
