package com.hexscript.api.dto;

import com.hexscript.engine.GameConfig;

/**
 * Optional viewer metadata when opening a match as a read-only spectator.
 */
public record SpectateRoomRequest(String viewerName) {

    public String resolvedViewerName() {
        return GameConfig.sanitizeDisplayName(viewerName, "Spectator");
    }
}
