package com.hexscript.api;

import com.hexscript.api.dto.ApiErrorResponse;
import com.hexscript.api.dto.AutoPlayRequest;
import com.hexscript.api.dto.BotFillRequest;
import com.hexscript.api.dto.CreateRoomRequest;
import com.hexscript.api.dto.CreateRoomResponse;
import com.hexscript.api.dto.EmoteEvent;
import com.hexscript.api.dto.EmoteRequest;
import com.hexscript.api.dto.JoinRoomRequest;
import com.hexscript.api.dto.JoinRoomResponse;
import com.hexscript.api.dto.MatchReplayResponse;
import com.hexscript.api.dto.MatchStatsSummary;
import com.hexscript.api.dto.PlanSubmitRequest;
import com.hexscript.api.dto.PlaybackRequest;
import com.hexscript.api.dto.PlayerMatchStatsView;
import com.hexscript.api.dto.PlayerSummaryView;
import com.hexscript.api.dto.RoomBrowserResponse;
import com.hexscript.api.dto.RoomDeltaMessage;
import com.hexscript.api.dto.RoomSummaryItem;
import com.hexscript.api.dto.RoomViewResponse;
import com.hexscript.api.dto.SpectateRoomRequest;
import com.hexscript.api.dto.SpectateRoomResponse;
import com.hexscript.api.dto.SyntaxCheckRequest;
import com.hexscript.api.dto.SyntaxCheckResponse;
import com.hexscript.api.dto.TileView;
import com.hexscript.api.dto.TurnEventView;
import com.hexscript.engine.GameConfig;
import com.hexscript.lang.SyntaxDiagnostic;
import org.junit.jupiter.api.Test;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.yaml.snakeyaml.Yaml;

import java.lang.reflect.Method;
import java.lang.reflect.RecordComponent;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ApiContractParityTest {

    private static Path resolveRepoRoot() {
        Path cwd = Path.of("").toAbsolutePath().normalize();
        if (Files.exists(cwd.resolve("docs/openapi.yaml"))) {
            return cwd;
        }
        Path parent = cwd.getParent();
        if (parent != null && Files.exists(parent.resolve("docs/openapi.yaml"))) {
            return parent;
        }
        Path grandParent = parent != null ? parent.getParent() : null;
        if (grandParent != null && Files.exists(grandParent.resolve("docs/openapi.yaml"))) {
            return grandParent;
        }
        throw new IllegalStateException("Cannot locate repo root containing docs/openapi.yaml from " + cwd);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> loadOpenApiSpec(Path root) throws Exception {
        String content = Files.readString(root.resolve("docs/openapi.yaml"));
        Object loaded = new Yaml().load(content);
        assertTrue(loaded instanceof Map<?, ?>, "OpenAPI YAML root must be a map");
        return (Map<String, Object>) loaded;
    }

    @Test
    @SuppressWarnings("unchecked")
    void openApiDocumentsEveryRestMethodStompMappingAndResponseStatus() throws Exception {
        Path root = resolveRepoRoot();
        Map<String, Object> spec = loadOpenApiSpec(root);
        Map<String, Object> paths = (Map<String, Object>) spec.get("paths");
        assertNotNull(paths, "OpenAPI spec must define paths");

        String classPrefix = RoomRestController.class.getAnnotation(RequestMapping.class).value()[0];
        for (Method method : RoomRestController.class.getDeclaredMethods()) {
            checkRestMethod(paths, classPrefix, method, GetMapping.class, "get");
            checkRestMethod(paths, classPrefix, method, PostMapping.class, "post");
            checkRestMethod(paths, classPrefix, method, DeleteMapping.class, "delete");
        }

        // Verify exact response status invariants
        Map<String, Object> joinPost = getOperation(paths, "/api/rooms/{roomId}/join", "post");
        Map<String, Object> joinResponses = (Map<String, Object>) joinPost.get("responses");
        assertFalse(joinResponses.containsKey("410"), "Join endpoint does not return HTTP 410");

        Map<String, Object> spectatePost = getOperation(paths, "/api/rooms/{roomId}/spectate", "post");
        assertTrue(((Map<String, Object>) spectatePost.get("responses")).containsKey("409"));

        Map<String, Object> spectateDelete = getOperation(paths, "/api/rooms/{roomId}/spectate", "delete");
        Map<String, Object> spectateDeleteResponses = (Map<String, Object>) spectateDelete.get("responses");
        assertTrue(spectateDeleteResponses.containsKey("403"));
        assertTrue(spectateDeleteResponses.containsKey("404"));

        List<List<String>> rateLimitedOps = List.of(
                List.of("/api/rooms", "get"),
                List.of("/api/rooms", "post"),
                List.of("/api/rooms/quick-play", "post"),
                List.of("/api/rooms/{roomId}", "get"),
                List.of("/api/rooms/{roomId}", "delete"),
                List.of("/api/rooms/{roomId}/join", "post"),
                List.of("/api/rooms/{roomId}/spectate", "post"),
                List.of("/api/rooms/{roomId}/spectate", "delete"),
                List.of("/api/rooms/{roomId}/bot-fill", "post"),
                List.of("/api/rooms/{roomId}/continue-bot", "post"),
                List.of("/api/rooms/{roomId}/rematch", "post"),
                List.of("/api/rooms/{roomId}/resign", "post"),
                List.of("/api/rooms/{roomId}/replay", "get"),
                List.of("/api/plans/validate", "post")
        );
        for (List<String> op : rateLimitedOps) {
            Map<String, Object> responses = (Map<String, Object>) getOperation(paths, op.get(0), op.get(1)).get("responses");
            assertTrue(responses.containsKey("429"), op.get(1) + " " + op.get(0) + " missing 429 response");
        }

        // Verify all @MessageMapping destinations appear in x-stomp-endpoints.appDestinations
        Map<String, Object> stomp = (Map<String, Object>) spec.get("x-stomp-endpoints");
        assertNotNull(stomp, "OpenAPI spec must define x-stomp-endpoints");
        Map<String, Object> appDestinations = (Map<String, Object>) stomp.get("appDestinations");
        assertNotNull(appDestinations, "x-stomp-endpoints.appDestinations must be a map");
        for (Method method : RoomWebSocketController.class.getDeclaredMethods()) {
            if (method.isAnnotationPresent(MessageMapping.class)) {
                for (String dest : method.getAnnotation(MessageMapping.class).value()) {
                    String fullDest = "/app" + dest;
                    assertTrue(appDestinations.containsKey(fullDest),
                            "x-stomp-endpoints.appDestinations missing: " + fullDest);
                }
            }
        }
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> getOperation(Map<String, Object> paths, String path, String httpMethod) {
        Map<String, Object> pathItem = (Map<String, Object>) paths.get(path);
        assertNotNull(pathItem, "Missing OpenAPI path: " + path);
        Map<String, Object> op = (Map<String, Object>) pathItem.get(httpMethod);
        assertNotNull(op, "Missing OpenAPI method " + httpMethod + " on " + path);
        return op;
    }

    private static <A extends java.lang.annotation.Annotation> void checkRestMethod(
            Map<String, Object> paths,
            String classPrefix,
            Method method,
            Class<A> annotationClass,
            String httpMethod
    ) throws Exception {
        A ann = method.getAnnotation(annotationClass);
        if (ann == null) {
            return;
        }
        String[] subPaths = (String[]) annotationClass.getMethod("value").invoke(ann);
        for (String subPath : subPaths) {
            String fullPath = classPrefix + subPath;
            getOperation(paths, fullPath, httpMethod);
        }
    }

    @Test
    @SuppressWarnings("unchecked")
    void javaApiDtoRecordFieldsMatchOpenApiSchemasAndTypeScriptInterfaces() throws Exception {
        Path root = resolveRepoRoot();
        Map<String, Object> spec = loadOpenApiSpec(root);
        Map<String, Object> components = (Map<String, Object>) spec.get("components");
        Map<String, Object> schemas = (Map<String, Object>) components.get("schemas");
        String tsTypes = Files.readString(root.resolve("apps/web/src/types/hexscript.ts"));
        String tsReplay = Files.readString(root.resolve("apps/web/src/lib/replay.ts"));

        List<Class<?>> openApiRecords = List.of(
                ApiErrorResponse.class,
                SyntaxDiagnostic.class,
                CreateRoomRequest.class,
                CreateRoomResponse.class,
                JoinRoomRequest.class,
                JoinRoomResponse.class,
                SpectateRoomRequest.class,
                SpectateRoomResponse.class,
                BotFillRequest.class,
                SyntaxCheckRequest.class,
                SyntaxCheckResponse.class,
                PlanSubmitRequest.class,
                AutoPlayRequest.class,
                PlaybackRequest.class,
                EmoteRequest.class,
                RoomBrowserResponse.class,
                RoomSummaryItem.class,
                PlayerSummaryView.class,
                TileView.class,
                TurnEventView.class,
                RoomViewResponse.class,
                RoomDeltaMessage.class,
                EmoteEvent.class,
                PlayerMatchStatsView.class,
                MatchStatsSummary.class,
                GameConfig.class,
                MatchReplayResponse.class
        );
        for (Class<?> recordClass : openApiRecords) {
            assertRecordMatchesOpenApiSchema(recordClass, schemas);
        }

        // TypeScript interface parity (responses, requests, diagnostics, health)
        assertRecordFieldsMatchTs(ApiErrorResponse.class, "ApiErrorResponse", tsTypes);
        assertRecordFieldsMatchTs(SyntaxDiagnostic.class, "SyntaxDiagnostic", tsTypes);
        assertRecordFieldsMatchTs(CreateRoomRequest.class, "CreateRoomRequest", tsTypes);
        assertRecordFieldsMatchTs(CreateRoomResponse.class, "CreateRoomResponse", tsTypes);
        assertRecordFieldsMatchTs(JoinRoomResponse.class, "JoinRoomResponse", tsTypes);
        assertRecordFieldsMatchTs(SpectateRoomResponse.class, "SpectateRoomResponse", tsTypes);
        assertRecordFieldsMatchTs(BotFillRequest.class, "BotFillRequest", tsTypes);
        assertRecordFieldsMatchTs(SyntaxCheckResponse.class, "SyntaxCheckResponse", tsTypes);
        assertRecordFieldsMatchTs(RoomBrowserResponse.class, "RoomBrowserResponse", tsTypes);
        assertRecordFieldsMatchTs(RoomSummaryItem.class, "RoomSummaryItem", tsTypes);
        assertRecordFieldsMatchTs(PlayerSummaryView.class, "PlayerSummaryView", tsTypes);
        assertRecordFieldsMatchTs(TileView.class, "TileView", tsTypes);
        assertRecordFieldsMatchTs(TurnEventView.class, "TurnEventView", tsTypes);
        assertRecordFieldsMatchTs(RoomViewResponse.class, "RoomViewResponse", tsTypes);
        assertRecordFieldsMatchTs(RoomDeltaMessage.class, "RoomDeltaMessage", tsTypes);
        assertRecordFieldsMatchTs(EmoteEvent.class, "EmoteEvent", tsTypes);
        assertRecordFieldsMatchTs(PlayerMatchStatsView.class, "PlayerMatchStatsView", tsTypes);
        assertRecordFieldsMatchTs(MatchStatsSummary.class, "MatchStatsSummary", tsTypes);
        assertRecordFieldsMatchTs(GameConfig.class, "GameConfig", tsTypes);
        assertRecordFieldsMatchTs(MatchReplayResponse.class, "HexScriptReplayV1", tsReplay);

        Set<String> healthTsFields = extractInterfaceFields(tsTypes, "HealthResponse");
        assertTrue(healthTsFields.contains("status"));
        assertTrue(healthTsFields.contains("activeRooms"));
    }

    @SuppressWarnings("unchecked")
    private static void assertRecordMatchesOpenApiSchema(Class<?> recordClass, Map<String, Object> schemas) {
        String schemaName = recordClass.getSimpleName();
        Map<String, Object> schema = (Map<String, Object>) schemas.get(schemaName);
        assertNotNull(schema, "OpenAPI components.schemas missing: " + schemaName);
        Map<String, Object> props = (Map<String, Object>) schema.get("properties");
        assertNotNull(props, "OpenAPI schema missing properties: " + schemaName);
        for (RecordComponent component : recordClass.getRecordComponents()) {
            assertTrue(props.containsKey(component.getName()),
                    schemaName + "." + component.getName() + " missing in docs/openapi.yaml");
        }
    }

    private static void assertRecordFieldsMatchTs(Class<?> recordClass, String tsInterfaceName, String tsSource) {
        Set<String> tsFields = extractInterfaceFields(tsSource, tsInterfaceName);
        for (RecordComponent component : recordClass.getRecordComponents()) {
            String name = component.getName();
            assertTrue(tsFields.contains(name),
                    recordClass.getSimpleName() + "." + name + " missing in TS interface " + tsInterfaceName);
        }
    }

    private static Set<String> extractInterfaceFields(String source, String interfaceName) {
        Pattern blockPattern = Pattern.compile(
                "export\\s+interface\\s+" + Pattern.quote(interfaceName) + "\\s*\\{([^}]*)\\}",
                Pattern.DOTALL
        );
        Matcher matcher = blockPattern.matcher(source);
        assertTrue(matcher.find(), "Could not find TS interface: " + interfaceName);
        String body = matcher.group(1);
        Set<String> fields = new HashSet<>();
        Matcher fieldMatcher = Pattern.compile("(?m)^\\s*([a-zA-Z0-9_]+)\\??\\s*:").matcher(body);
        while (fieldMatcher.find()) {
            fields.add(fieldMatcher.group(1));
        }
        return fields;
    }
}
