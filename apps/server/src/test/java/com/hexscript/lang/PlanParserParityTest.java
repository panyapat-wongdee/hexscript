package com.hexscript.lang;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertEquals;

class PlanParserParityTest {

    private static String buildScript(JsonNode node) {
        if (node.has("script")) {
            return node.get("script").asText();
        }
        if (node.has("repeatOpen")) {
            int count = node.get("repeatCount").asInt();
            return node.get("repeatOpen").asText().repeat(count)
                    + node.get("body").asText()
                    + node.get("repeatClose").asText().repeat(count);
        }
        int count = node.get("repeatCount").asInt();
        return node.get("prefix").asText()
                + node.get("repeatTerm").asText().repeat(count)
                + node.get("suffix").asText();
    }

    @Test
    void matchesSharedHexScriptParityCorpusWithTypeScriptValidator() throws Exception {
        Path corpusPath = Path.of("../../docs/parity/hexscript-corpus.json").toAbsolutePath().normalize();
        ObjectMapper mapper = new ObjectMapper();
        JsonNode root = mapper.readTree(Files.readString(corpusPath));
        for (JsonNode entry : root.get("cases")) {
            String name = entry.get("name").asText();
            boolean expectedValid = entry.get("expectedValid").asBoolean();
            String script = buildScript(entry);
            boolean actualValid = PlanParser.validate(script).isEmpty();
            assertEquals(expectedValid, actualValid, "Parity mismatch for corpus case: " + name);
        }
    }
}
