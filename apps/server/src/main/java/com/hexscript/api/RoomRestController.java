package com.hexscript.api;

import com.hexscript.api.dto.BotFillRequest;
import com.hexscript.api.dto.CreateRoomRequest;
import com.hexscript.api.dto.CreateRoomResponse;
import com.hexscript.api.dto.JoinRoomRequest;
import com.hexscript.api.dto.JoinRoomResponse;
import com.hexscript.api.dto.MatchReplayResponse;
import com.hexscript.api.dto.RoomBrowserResponse;
import com.hexscript.api.dto.RoomViewResponse;
import com.hexscript.api.dto.SpectateRoomRequest;
import com.hexscript.api.dto.SpectateRoomResponse;
import com.hexscript.api.dto.SyntaxCheckRequest;
import com.hexscript.api.dto.SyntaxCheckResponse;
import com.hexscript.bot.BotDifficulty;
import com.hexscript.config.OperationalMetrics;
import com.hexscript.config.WebSocketConnectionLimitInterceptor;
import com.hexscript.lang.PlanParser;
import com.hexscript.room.RoomBroadcaster;
import com.hexscript.room.RoomManager;
import com.hexscript.room.ServerShutdownNotifier;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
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
    private final OperationalMetrics metrics;
    private final WebSocketConnectionLimitInterceptor wsConnectionLimiter;
    private final String appVersion;

    public RoomRestController(RoomManager roomManager, RoomBroadcaster broadcaster) {
        this(roomManager, broadcaster, null, null, null, "1.0.0");
    }

    public RoomRestController(
            RoomManager roomManager,
            RoomBroadcaster broadcaster,
            ServerShutdownNotifier shutdownNotifier
    ) {
        this(roomManager, broadcaster, shutdownNotifier, null, null, "1.0.0");
    }

    @Autowired
    public RoomRestController(
            RoomManager roomManager,
            RoomBroadcaster broadcaster,
            @Autowired(required = false) ServerShutdownNotifier shutdownNotifier,
            @Autowired(required = false) OperationalMetrics metrics,
            @Autowired(required = false) WebSocketConnectionLimitInterceptor wsConnectionLimiter,
            @Value("${hexscript.app.version:1.0.0}") String appVersion
    ) {
        this.roomManager = Objects.requireNonNull(roomManager, "roomManager must not be null");
        this.broadcaster = Objects.requireNonNull(broadcaster, "broadcaster must not be null");
        this.shutdownNotifier = shutdownNotifier;
        this.metrics = metrics;
        this.wsConnectionLimiter = wsConnectionLimiter;
        this.appVersion = (appVersion != null && !appVersion.isBlank()) ? appVersion : "1.0.0";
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
    public ResponseEntity<MatchReplayResponse> getReplay(
            @PathVariable String roomId,
            @RequestHeader(value = "X-Seat-Token", required = false) String seatToken
    ) {
        return ResponseEntity.ok(roomManager.getReplay(roomId, seatToken));
    }

    @PostMapping("/rooms/{roomId}/bot-fill")
    public ResponseEntity<RoomViewResponse> convertLobbyToBot(
            @PathVariable String roomId,
            @RequestHeader("X-Seat-Token") String seatToken,
            @RequestBody(required = false) BotFillRequest request
    ) {
        BotDifficulty difficulty = request != null ? request.resolvedBotDifficulty() : BotDifficulty.NORMAL;
        RoomManager.AuthorizedSession auth = roomManager.convertLobbyToBotAuthorized(roomId, seatToken, difficulty);
        broadcaster.broadcastRoomState(auth.session());
        return ResponseEntity.ok(roomManager.projectSession(auth));
    }

    @PostMapping("/rooms/{roomId}/continue-bot")
    public ResponseEntity<RoomViewResponse> continueVsBot(
            @PathVariable String roomId,
            @RequestHeader("X-Seat-Token") String seatToken,
            @RequestBody(required = false) BotFillRequest request
    ) {
        BotDifficulty difficulty = request != null ? request.resolvedBotDifficulty() : BotDifficulty.NORMAL;
        RoomManager.AuthorizedSession auth = roomManager.continueVsBotAuthorized(roomId, seatToken, difficulty);
        broadcaster.clearRoomBaselines(auth.session().roomId());
        broadcaster.broadcastRoomState(auth.session());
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
        broadcaster.clearPrincipalBaseline(roomId.trim().toUpperCase(java.util.Locale.ROOT), seatToken);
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
                    .body(Map.of("status", "SHUTTING_DOWN", "service", "hexscript-server", "version", appVersion));
        }
        return ResponseEntity.ok(Map.of(
                "status", "UP",
                "service", "hexscript-server",
                "version", appVersion,
                "activeRooms", roomManager.activeSessions().size()
        ));
    }

    @GetMapping("/health/live")
    public ResponseEntity<Map<String, Object>> liveness() {
        return ResponseEntity.ok(Map.of(
                "status", "UP",
                "service", "hexscript-server"
        ));
    }

    @GetMapping("/health/ready")
    public ResponseEntity<Map<String, Object>> readiness() {
        if (shutdownNotifier != null && shutdownNotifier.isShuttingDown()) {
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                    .body(Map.of("status", "SHUTTING_DOWN", "service", "hexscript-server"));
        }
        int activeRooms = roomManager.activeSessions().size();
        int activeWs = wsConnectionLimiter != null ? wsConnectionLimiter.totalActiveConnections() : 0;
        Map<String, Object> body = new java.util.LinkedHashMap<>();
        body.put("status", "UP");
        body.put("service", "hexscript-server");
        body.put("activeRooms", activeRooms);
        if (metrics != null) {
            body.put("metrics", metrics.snapshot(activeRooms, activeWs));
        }
        return ResponseEntity.ok(body);
    }
}
