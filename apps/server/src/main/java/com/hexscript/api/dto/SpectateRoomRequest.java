package com.hexscript.api.dto;

/**
 * Optional viewer metadata when opening a match as a read-only spectator.
 */
public record SpectateRoomRequest(String viewerName) {

    public String resolvedViewerName() {
        return (viewerName == null || viewerName.isBlank()) ? "Spectator" : viewerName.trim();
    }
}
