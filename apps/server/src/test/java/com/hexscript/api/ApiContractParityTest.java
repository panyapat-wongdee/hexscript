package com.hexscript.api;

import com.hexscript.api.dto.ApiErrorResponse;
import com.hexscript.api.dto.CreateRoomResponse;
import com.hexscript.api.dto.EmoteEvent;
import com.hexscript.api.dto.JoinRoomResponse;
import com.hexscript.api.dto.MatchReplayResponse;
import com.hexscript.api.dto.MatchStatsSummary;
import com.hexscript.api.dto.PlayerMatchStatsView;
import com.hexscript.api.dto.PlayerSummaryView;
import com.hexscript.api.dto.RoomBrowserResponse;
import com.hexscript.api.dto.RoomDeltaMessage;
import com.hexscript.api.dto.RoomSummaryItem;
import com.hexscript.api.dto.RoomViewResponse;
import com.hexscript.api.dto.SpectateRoomResponse;
import com.hexscript.api.dto.SyntaxCheckResponse;
import com.hexscript.api.dto.TileView;
import com.hexscript.api.dto.TurnEventView;
import com.hexscript.engine.GameConfig;
import org.junit.jupiter.api.Test;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;

import java.lang.reflect.Method;
import java.lang.reflect.RecordComponent;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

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

    @Test
    void openApiDocumentsEveryRoomRestControllerEndpoint() throws Exception {
        Path root = resolveRepoRoot();
        String openApi = Files.readString(root.resolve("docs/openapi.yaml"));
        String classPrefix = RoomRestController.class.getAnnotation(RequestMapping.class).value()[0];

        for (Method method : RoomRestController.class.getDeclaredMethods()) {
            List<String> paths = new java.util.ArrayList<>();
            if (method.isAnnotationPresent(GetMapping.class)) {
                paths.addAll(Arrays.asList(method.getAnnotation(GetMapping.class).value()));
            }
            if (method.isAnnotationPresent(PostMapping.class)) {
                paths.addAll(Arrays.asList(method.getAnnotation(PostMapping.class).value()));
            }
            if (method.isAnnotationPresent(DeleteMapping.class)) {
                paths.addAll(Arrays.asList(method.getAnnotation(DeleteMapping.class).value()));
            }
            for (String subPath : paths) {
                String fullPath = classPrefix + subPath;
                assertTrue(openApi.contains(fullPath + ":"),
                        "docs/openapi.yaml is missing endpoint path: " + fullPath);
            }
        }
    }

    @Test
    void javaApiDtoRecordFieldsMatchTypeScriptInterfaces() throws Exception {
        Path root = resolveRepoRoot();
        String tsTypes = Files.readString(root.resolve("apps/web/src/types/hexscript.ts"));
        String tsReplay = Files.readString(root.resolve("apps/web/src/lib/replay.ts"));

        assertRecordFieldsMatchTs(ApiErrorResponse.class, "ApiErrorResponse", tsTypes);
        assertRecordFieldsMatchTs(CreateRoomResponse.class, "CreateRoomResponse", tsTypes);
        assertRecordFieldsMatchTs(JoinRoomResponse.class, "JoinRoomResponse", tsTypes);
        assertRecordFieldsMatchTs(SpectateRoomResponse.class, "SpectateRoomResponse", tsTypes);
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
