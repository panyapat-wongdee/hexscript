package com.hexscript.api;

import com.hexscript.api.dto.ApiErrorResponse;
import com.hexscript.api.dto.BotFillRequest;
import com.hexscript.api.dto.CreateRoomRequest;
import com.hexscript.api.dto.CreateRoomResponse;
import com.hexscript.api.dto.JoinRoomRequest;
import com.hexscript.api.dto.JoinRoomResponse;
import com.hexscript.api.dto.RoomBrowserResponse;
import com.hexscript.api.dto.RoomViewResponse;
import com.hexscript.api.dto.SpectateRoomRequest;
import com.hexscript.api.dto.SpectateRoomResponse;
import com.hexscript.api.dto.SyntaxCheckRequest;
import com.hexscript.api.dto.SyntaxCheckResponse;
import com.hexscript.bot.BotDifficulty;
import com.hexscript.lang.PlanParser;
import com.hexscript.room.GameSession;
import com.hexscript.room.RoomBroadcaster;
import com.hexscript.room.RoomManager;
import com.hexscript.room.ServerShutdownNotifier;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;
import java.util.Objects;

/**
 * REST API for room creation, joining, authorized snapshot retrieval, and syntax validation.
 */
@RestController
@RequestMapping("/api")
public class RoomRestController {

    private final RoomManager roomManager;
    private final RoomBroadcaster broadcaster;
    private final ServerShutdownNotifier shutdownNotifier;

    public RoomRestController(RoomManager roomManager, RoomBroadcaster broadcaster) {
        this(roomManager, broadcaster, null);
    }

    @Autowired
    public RoomRestController(
            RoomManager roomManager,
            RoomBroadcaster broadcaster,
            @Autowired(required = false) ServerShutdownNotifier shutdownNotifier
    ) {
        this.roomManager = Objects.requireNonNull(roomManager, "roomManager must not be null");
        this.broadcaster = Objects.requireNonNull(broadcaster, "broadcaster must not be null");
        this.shutdownNotifier = shutdownNotifier;
    }

    @PostMapping("/rooms")
    public ResponseEntity<CreateRoomResponse> createRoom(@RequestBody(required = false) CreateRoomRequest request) {
        CreateRoomRequest resolved = request != null
                ? request
                : new CreateRoomRequest(null, null, null, null, null, null);
        CreateRoomResponse created = roomManager.createRoom(resolved);
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @PostMapping("/rooms/{roomId}/join")
    public ResponseEntity<JoinRoomResponse> joinRoom(
            @PathVariable String roomId,
            @RequestBody(required = false) JoinRoomRequest request
    ) {
        JoinRoomResponse joined = roomManager.joinRoom(roomId, request);
        roomManager.findSession(joined.roomId()).ifPresent(broadcaster::broadcastRoomState);
        return ResponseEntity.ok(joined);
    }

    @PostMapping("/rooms/quick-play")
    public ResponseEntity<JoinRoomResponse> quickPlay(@RequestBody(required = false) JoinRoomRequest request) {
        String name = (request != null && request.playerName() != null && !request.playerName().isBlank())
                ? request.playerName().trim()
                : null;
        JoinRoomResponse result = roomManager.quickPlay(name);
        if (result.seatIndex() == 1) {
            roomManager.findSession(result.roomId()).ifPresent(broadcaster::broadcastRoomState);
        }
        return ResponseEntity.ok(result);
    }

    @GetMapping("/rooms/{roomId}/replay")
    public ResponseEntity<?> getReplay(
            @PathVariable String roomId,
            @RequestHeader(value = "X-Seat-Token", required = false) String seatToken
    ) {
        try {
            return ResponseEntity.ok(roomManager.getReplay(roomId, seatToken));
        } catch (IllegalStateException ex) {
            return ResponseEntity.status(HttpStatus.CONFLICT)
                    .body(ApiErrorResponse.of(HttpStatus.CONFLICT.value(), "REPLAY_NOT_READY", ex.getMessage()));
        }
    }

    @PostMapping("/rooms/{roomId}/bot-fill")
    public ResponseEntity<RoomViewResponse> convertLobbyToBot(
            @PathVariable String roomId,
            @RequestHeader("X-Seat-Token") String seatToken,
            @RequestBody(required = false) BotFillRequest request
    ) {
        RoomManager.AuthorizedSession auth = roomManager.getAuthorizedSession(roomId, seatToken);
        BotDifficulty difficulty = request != null ? request.resolvedBotDifficulty() : BotDifficulty.NORMAL;
        GameSession session = roomManager.convertLobbyToBot(roomId, seatToken, difficulty);
        broadcaster.broadcastRoomState(session);
        return ResponseEntity.ok(roomManager.projectSession(auth));
    }

    @PostMapping("/rooms/{roomId}/continue-bot")
    public ResponseEntity<RoomViewResponse> continueVsBot(
            @PathVariable String roomId,
            @RequestHeader("X-Seat-Token") String seatToken,
            @RequestBody(required = false) BotFillRequest request
    ) {
        RoomManager.AuthorizedSession auth = roomManager.getAuthorizedSession(roomId, seatToken);
        BotDifficulty difficulty = request != null ? request.resolvedBotDifficulty() : BotDifficulty.NORMAL;
        GameSession session = roomManager.continueVsBot(roomId, seatToken, difficulty);
        broadcaster.clearRoomBaselines(session.roomId());
        broadcaster.broadcastRoomState(session);
        return ResponseEntity.ok(roomManager.projectSession(auth));
    }

    @PostMapping("/rooms/{roomId}/rematch")
    public ResponseEntity<RoomViewResponse> rematchRoom(
            @PathVariable String roomId,
            @RequestHeader("X-Seat-Token") String seatToken
    ) {
        RoomManager.AuthorizedSession auth = roomManager.rematchRoom(roomId, seatToken);
        broadcaster.clearRoomBaselines(auth.session().roomId());
        broadcaster.broadcastRoomState(auth.session());
        return ResponseEntity.ok(roomManager.projectSession(auth));
    }

    @PostMapping("/rooms/{roomId}/resign")
    public ResponseEntity<RoomViewResponse> resignRoom(
            @PathVariable String roomId,
            @RequestHeader("X-Seat-Token") String seatToken
    ) {
        RoomManager.AuthorizedSession auth = roomManager.resignRoom(roomId, seatToken);
        broadcaster.broadcastRoomState(auth.session());
        return ResponseEntity.ok(roomManager.projectSession(auth));
    }

    @PostMapping("/rooms/{roomId}/spectate")
    public ResponseEntity<SpectateRoomResponse> spectateRoom(
            @PathVariable String roomId,
            @RequestBody(required = false) SpectateRoomRequest request
    ) {
        SpectateRoomResponse response = roomManager.spectateRoom(roomId, request);
        roomManager.findSession(response.roomId()).ifPresent(broadcaster::broadcastRoomState);
        return ResponseEntity.ok(response);
    }

    @DeleteMapping("/rooms/{roomId}/spectate")
    public ResponseEntity<Void> leaveSpectate(
            @PathVariable String roomId,
            @RequestHeader("X-Seat-Token") String seatToken
    ) {
        roomManager.leaveSpectate(roomId, seatToken);
        broadcaster.clearPrincipalBaseline(seatToken);
        roomManager.findSession(roomId).ifPresent(broadcaster::broadcastRoomState);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/rooms")
    public ResponseEntity<RoomBrowserResponse> listRooms() {
        return ResponseEntity.ok(roomManager.listRoomSummaries());
    }

    @GetMapping("/rooms/{roomId}")
    public ResponseEntity<RoomViewResponse> getRoom(
            @PathVariable String roomId,
            @RequestHeader("X-Seat-Token") String seatToken
    ) {
        RoomManager.AuthorizedSession auth = roomManager.getAuthorizedSession(roomId, seatToken);
        return ResponseEntity.ok(roomManager.projectSession(auth));
    }

    @DeleteMapping("/rooms/{roomId}")
    public ResponseEntity<Void> closeRoom(
            @PathVariable String roomId,
            @RequestHeader("X-Seat-Token") String seatToken
    ) {
        roomManager.closeRoom(roomId, seatToken);
        broadcaster.clearRoomBaselines(roomId == null ? "" : roomId.trim().toUpperCase(java.util.Locale.ROOT));
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/plans/validate")
    public ResponseEntity<SyntaxCheckResponse> validatePlan(@RequestBody(required = false) SyntaxCheckRequest request) {
        String script = request != null ? request.script() : null;
        return ResponseEntity.ok(SyntaxCheckResponse.fromDiagnostics(PlanParser.validate(script)));
    }

    @GetMapping("/health")
    public ResponseEntity<Map<String, Object>> health() {
        if (shutdownNotifier != null && shutdownNotifier.isShuttingDown()) {
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                    .body(Map.of("status", "SHUTTING_DOWN", "service", "hexscript-server"));
        }
        return ResponseEntity.ok(Map.of(
                "status", "UP",
                "service", "hexscript-server",
                "activeRooms", roomManager.activeSessions().size()
        ));
    }
}
