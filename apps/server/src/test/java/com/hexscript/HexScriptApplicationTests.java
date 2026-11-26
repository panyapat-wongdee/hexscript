package com.hexscript;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;

import static org.junit.jupiter.api.Assertions.assertNotNull;

@SpringBootTest(classes = HexScriptApplication.class)
class HexScriptApplicationTests {
    @Test
    void contextLoads(ApplicationContext context) {
        assertNotNull(context);
    }
}
