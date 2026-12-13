package com.hexscript.lang;

import com.hexscript.engine.GameContext;
import com.hexscript.lang.ast.Expr;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PlanParserTest {

    private static final GameContext STUB_CONTEXT = new GameContext() {
        @Override public int rows() { return 20; }
        @Override public int cols() { return 15; }
        @Override public int curRow() { return 4; }
        @Override public int curCol() { return 7; }
        @Override public int budget() { return 5000; }
        @Override public int deposit() { return 200; }
        @Override public int interest() { return 5; }
        @Override public int maxDeposit() { return 1_000_000; }
        @Override public int random() { return 42; }
        @Override public int opponent() { return 23; }
        @Override public int nearby(Direction direction) { return direction.code() * 100 + 2; }
        @Override public int turn() { return 1; }
        @Override public int centerRow() { return 4; }
        @Override public int centerCol() { return 7; }
        @Override public int canMove(Direction direction) { return 1; }
    };

    private static Path resolveRepoPath(String serverRelative) {
        Path direct = Path.of(serverRelative);
        if (Files.exists(direct)) {
            return direct;
        }
        return Path.of("apps/server").resolve(serverRelative);
    }

    @Test
    void directionContractMatchesSixHexDirections() {
        assertEquals(1, Direction.UP.code());
        assertEquals("up", Direction.UP.keyword());
        assertEquals(2, Direction.UP_RIGHT.code());
        assertEquals("upright", Direction.UP_RIGHT.keyword());
        assertEquals(3, Direction.DOWN_RIGHT.code());
        assertEquals("downright", Direction.DOWN_RIGHT.keyword());
        assertEquals(4, Direction.DOWN.code());
        assertEquals("down", Direction.DOWN.keyword());
        assertEquals(5, Direction.DOWN_LEFT.code());
        assertEquals("downleft", Direction.DOWN_LEFT.keyword());
        assertEquals(6, Direction.UP_LEFT.code());
        assertEquals("upleft", Direction.UP_LEFT.keyword());

        for (Direction dir : Direction.values()) {
            assertEquals(Optional.of(dir), Direction.fromKeyword(dir.keyword()));
        }
        assertEquals(Optional.empty(), Direction.fromKeyword("UP"));
        assertEquals(Optional.empty(), Direction.fromKeyword("north"));
        assertEquals(Optional.empty(), Direction.fromKeyword(null));
    }

    @Test
    void evaluatesExpressionPrecedenceAssociativityAndInfoExpressions() throws SyntaxError {
        assertEquals(123, PlanParser.parseExpression(" 123 ").eval(Map.of(), null));
        assertEquals(9, PlanParser.parseExpression("((((0009))))").eval(Map.of(), null));
        assertEquals(-9, PlanParser.parseExpression("0 - 9").eval(Map.of(), null));
        assertEquals(134_217_728, PlanParser.parseExpression("2 ^ 3 ^ 3").eval(Map.of(), null));
        assertEquals(512, PlanParser.parseExpression("(2 ^ 3) ^ 3").eval(Map.of(), null));
        assertEquals(50, PlanParser.parseExpression("2 ^ 3 * 5 + 10").eval(Map.of(), null));
        assertEquals(50, PlanParser.parseExpression("10 + 5 * 2 ^ 3").eval(Map.of(), null));
        assertEquals(6, PlanParser.parseExpression("10 + 20 - 30 * 40 / 50 % 60").eval(Map.of(), null));
        assertEquals(6, PlanParser.parseExpression("10 - 5 * (22 / 11) + 47 / 7").eval(Map.of(), null));
        assertEquals(-15, PlanParser.parseExpression("(1 + 2) * (3 - 4) * 5").eval(Map.of(), null));

        Map<String, Integer> vars = Map.of("x", 2, "y", 3, "z", 4);
        assertEquals(-1, PlanParser.parseExpression("(x + y) * (x - y) + z").eval(vars, null));
        assertEquals(0, PlanParser.parseExpression("undefinedVar").eval(vars, null));

        Expr infoExpr = PlanParser.parseExpression("opponent + nearby downleft + rows + int");
        assertEquals(23 + 502 + 20 + 5, infoExpr.eval(Map.of(), STUB_CONTEXT));
    }

    @Test
    void directExpressionEvalPropagatesArithmeticAndNullContextErrors() throws SyntaxError {
        Expr divZero = PlanParser.parseExpression("7 / 0");
        assertThrows(ArithmeticException.class, () -> divZero.eval(Map.of(), null));

        Expr modZero = PlanParser.parseExpression("7 % 0");
        assertThrows(ArithmeticException.class, () -> modZero.eval(Map.of(), null));

        Expr needsContext = PlanParser.parseExpression("deposit + 1");
        assertThrows(EvalError.class, () -> needsContext.eval(Map.of(), null));
    }

    @Test
    void rejectsEmptyBlankCommentOnlyAndBareExpressionsWithSyntaxErrorNeverClassCastException() {
        SyntaxError nullErr = assertThrows(SyntaxError.class, () -> PlanParser.parse(null));
        assertEquals(1, nullErr.line());
        assertEquals(1, nullErr.column());

        SyntaxError emptyErr = assertThrows(SyntaxError.class, () -> PlanParser.parse(""));
        assertEquals(1, emptyErr.line());
        assertEquals(1, emptyErr.column());

        SyntaxError blankErr = assertThrows(SyntaxError.class, () -> PlanParser.parse("   \r\n\t "));
        assertEquals(1, blankErr.line());
        assertEquals(1, blankErr.column());

        SyntaxError commentOnlyErr = assertThrows(SyntaxError.class, () -> PlanParser.parse("# only comment\n# second line"));
        assertEquals(1, commentOnlyErr.line());
        assertEquals(1, commentOnlyErr.column());

        assertThrows(SyntaxError.class, () -> PlanParser.parse("123"));
        assertThrows(SyntaxError.class, () -> PlanParser.parse("a + b"));
        assertThrows(SyntaxError.class, () -> PlanParser.parse("a"));
        assertThrows(SyntaxError.class, () -> PlanParser.parse("budget"));
        assertThrows(SyntaxError.class, () -> PlanParser.parse("opponent"));
        assertThrows(SyntaxError.class, () -> PlanParser.parse("nearby up"));
    }

    @Test
    void rejectsReservedWordsAsVariablesAndReportsExactLineAndColumn() {
        SyntaxError ifAssign = assertThrows(SyntaxError.class, () -> PlanParser.parse("if = 1"));
        assertEquals(1, ifAssign.line());
        assertEquals(4, ifAssign.column());

        SyntaxError doneAssign = assertThrows(SyntaxError.class, () -> PlanParser.parse("done = 2"));
        assertEquals(1, doneAssign.line());
        assertEquals(6, doneAssign.column());

        SyntaxError upAssign = assertThrows(SyntaxError.class, () -> PlanParser.parse("t = 1\nup = 3"));
        assertEquals(2, upAssign.line());
        assertEquals(1, upAssign.column());

        SyntaxError rhsReserved = assertThrows(SyntaxError.class, () -> PlanParser.parse("x = while"));
        assertEquals(1, rhsReserved.line());
        assertEquals(5, rhsReserved.column());
    }

    @Test
    void rejectsInvalidStatementAndExpressionForms() {
        org.junit.jupiter.api.Assertions.assertDoesNotThrow(() -> PlanParser.parse("if (1) then move up"));
        assertThrows(SyntaxError.class, () -> PlanParser.parse("if (1) move up else done"));
        assertThrows(SyntaxError.class, () -> PlanParser.parse("if 1 then move up else done"));
        assertThrows(SyntaxError.class, () -> PlanParser.parse("while (1)"));
        assertThrows(SyntaxError.class, () -> PlanParser.parse("{ move up"));
        assertThrows(SyntaxError.class, () -> PlanParser.parse("move north"));
        assertThrows(SyntaxError.class, () -> PlanParser.parse("move"));
        assertThrows(SyntaxError.class, () -> PlanParser.parse("invest"));
        assertThrows(SyntaxError.class, () -> PlanParser.parse("collect"));
        assertThrows(SyntaxError.class, () -> PlanParser.parse("shoot up"));
        assertThrows(SyntaxError.class, () -> PlanParser.parse("shoot north 10"));
        org.junit.jupiter.api.Assertions.assertDoesNotThrow(() -> PlanParser.parse("x = -1"));
        assertThrows(SyntaxError.class, () -> PlanParser.parse("x = +1"));
        assertThrows(SyntaxError.class, () -> PlanParser.parse("x = 99999999999999"));
        assertThrows(SyntaxError.class, () -> PlanParser.parse("done }"));

        assertThrows(SyntaxError.class, () -> PlanParser.parseExpression(null));
        assertThrows(SyntaxError.class, () -> PlanParser.parseExpression(""));
        org.junit.jupiter.api.Assertions.assertDoesNotThrow(() -> PlanParser.parseExpression("-1"));
        assertThrows(SyntaxError.class, () -> PlanParser.parseExpression("1 + 2 )"));
        assertThrows(SyntaxError.class, () -> PlanParser.parseExpression("1 0 + 5"));
        assertThrows(SyntaxError.class, () -> PlanParser.parseExpression("A + 2BC"));
        assertThrows(SyntaxError.class, () -> PlanParser.parseExpression("nearby"));
        assertThrows(SyntaxError.class, () -> PlanParser.parseExpression("nearby north"));
    }

    @Test
    void validateReturnsDiagnosticsForErrorsAndEmptyListForValidPlans() {
        assertTrue(PlanParser.validate("t = t + 1\nif (deposit) then invest 10 else done").isEmpty());

        List<SyntaxDiagnostic> nullDiag = PlanParser.validate(null);
        assertEquals(List.of(new SyntaxDiagnostic(1, 1, "Construction plan cannot be empty")), nullDiag);

        List<SyntaxDiagnostic> emptyDiag = PlanParser.validate("   \n# comment");
        assertEquals(List.of(new SyntaxDiagnostic(1, 1, "Construction plan cannot be empty")), emptyDiag);

        List<SyntaxDiagnostic> lexDiag = PlanParser.validate("x = 1\ny = x ~ 2");
        assertEquals(1, lexDiag.size());
        assertEquals(2, lexDiag.get(0).line());
        assertEquals(7, lexDiag.get(0).column());

        List<SyntaxDiagnostic> synDiag = PlanParser.validate("x = 1\nmove north");
        assertEquals(1, synDiag.size());
        assertEquals(2, synDiag.get(0).line());
        assertEquals(6, synDiag.get(0).column());
    }

    @Test
    void parsesAllGoldenFixtureFilesReadOnlyWithoutErrors() throws IOException, SyntaxError {
        List<String> fixturePaths = List.of(
                "src/ConstructionPlan.txt",
                "src/ConfigurationFile.txt",
                "src/test/AllPlanTestFiles/PlanTestFiles/examplePlan.txt",
                "src/test/AllPlanTestFiles/IfTestFiles/ifPlan0.txt",
                "src/test/AllPlanTestFiles/IfTestFiles/ifPlan1.txt",
                "src/test/AllPlanTestFiles/IfTestFiles/ifPlan2.txt",
                "src/test/AllPlanTestFiles/IfTestFiles/ifPlan3.txt",
                "src/test/AllPlanTestFiles/IfTestFiles/ifPlan4.txt",
                "src/test/AllPlanTestFiles/IfTestFiles/ifPlan5.txt",
                "src/test/AllPlanTestFiles/IfTestFiles/ifPlan6.txt",
                "src/test/AllPlanTestFiles/WhileTestFiles/whilePlan1.txt",
                "src/test/AllPlanTestFiles/WhileTestFiles/whilePlan2.txt",
                "src/test/AllPlanTestFiles/WhileTestFiles/whilePlan3.txt",
                "src/test/AllPlanTestFiles/WhileTestFiles/whilePlan4.txt",
                "src/test/AllPlanTestFiles/WhileTestFiles/whilePlan5.txt",
                "src/test/AllPlanTestFiles/WhileTestFiles/whileFinalPlan.txt",
                "src/test/AllPlanTestFiles/callVariableTestFiles/variable1.txt",
                "src/test/AllPlanTestFiles/callVariableTestFiles/variable2.txt",
                "src/test/AllPlanTestFiles/callVariableTestFiles/variable3.txt",
                "src/test/AllPlanTestFiles/callVariableTestFiles/variable4.txt",
                "src/test/AllPlanTestFiles/callVariableTestFiles/variable5.txt",
                "src/test/AllPlanTestFiles/callVariableTestFiles/variable6.txt",
                "src/test/AllPlanTestFiles/callVariableTestFiles/variable7.txt",
                "src/test/AllPlanTestFiles/callVariableTestFiles/variable8.txt",
                "src/test/AllPlanTestFiles/callVariableTestFiles/variable9.txt",
                "src/test/AllPlanTestFiles/callVariableTestFiles/variable10.txt",
                "src/test/AllPlanTestFiles/callVariableTestFiles/runningPlans/plan1.txt"
        );

        for (String relativePath : fixturePaths) {
            Path path = resolveRepoPath(relativePath);
            assertTrue(Files.exists(path), "Missing fixture: " + path);
            String source = Files.readString(path);
            PlanProgram program = PlanParser.parse(source);
            assertNotNull(program, "Parsed null program for " + relativePath);
            assertFalse(program.statements().isEmpty(), "Expected statements in " + relativePath);
            assertTrue(PlanParser.validate(source).isEmpty(), "Expected zero diagnostics for " + relativePath);
        }
    }

    @Test
    void rejectsExcessiveNestingDepthDeterministicallyWithSyntaxError() throws SyntaxError {
        assertEquals(1, PlanParser.parseExpression("(".repeat(25) + "1" + ")".repeat(25)).eval(Map.of(), null));

        String deepParens = "(".repeat(300) + "1" + ")".repeat(300);
        SyntaxError exprErr = assertThrows(SyntaxError.class, () -> PlanParser.parseExpression(deepParens));
        assertEquals("Maximum nesting depth exceeded", exprErr.getMessage());

        String deepAssign = "x = " + deepParens;
        SyntaxError stmtExprErr = assertThrows(SyntaxError.class, () -> PlanParser.parse(deepAssign));
        assertEquals("Maximum nesting depth exceeded", stmtExprErr.getMessage());
        List<SyntaxDiagnostic> diagnostics = PlanParser.validate(deepAssign);
        assertEquals(1, diagnostics.size());
        assertEquals("Maximum nesting depth exceeded", diagnostics.get(0).message());

        String deepBlocks = "{".repeat(300) + "done" + "}".repeat(300);
        SyntaxError blockErr = assertThrows(SyntaxError.class, () -> PlanParser.parse(deepBlocks));
        assertEquals("Maximum nesting depth exceeded", blockErr.getMessage());

        String deepIf = "if (1) then ".repeat(300) + "done" + " else done".repeat(300);
        SyntaxError ifErr = assertThrows(SyntaxError.class, () -> PlanParser.parse(deepIf));
        assertEquals("Maximum nesting depth exceeded", ifErr.getMessage());

        String deepWhile = "while (1) ".repeat(300) + "done";
        SyntaxError whileErr = assertThrows(SyntaxError.class, () -> PlanParser.parse(deepWhile));
        assertEquals("Maximum nesting depth exceeded", whileErr.getMessage());

        String deepPower = "2 ^ ".repeat(300) + "2";
        SyntaxError powerErr = assertThrows(SyntaxError.class, () -> PlanParser.parseExpression(deepPower));
        assertEquals("Maximum nesting depth exceeded", powerErr.getMessage());
    }

    @Test
    void tokenizesNewComparisonLogicalCommaAndMathTokensAndRejectsLoneAmpOrPipe() {
        List<Token> tokens = PlanTokenizer.tokenize(
                "a == 1 != 2 < 3 <= 4 > 5 >= 6 && !0 || min(a, max(b, abs(0 - 3))) + canmove up"
        );
        List<TokenType> types = tokens.stream().map(Token::type).toList();
        assertEquals(List.of(
                TokenType.IDENTIFIER, TokenType.EQ, TokenType.NUMBER,
                TokenType.NEQ, TokenType.NUMBER,
                TokenType.LT, TokenType.NUMBER,
                TokenType.LTE, TokenType.NUMBER,
                TokenType.GT, TokenType.NUMBER,
                TokenType.GTE, TokenType.NUMBER,
                TokenType.AND, TokenType.BANG, TokenType.NUMBER, TokenType.OR,
                TokenType.MIN, TokenType.LPAREN, TokenType.IDENTIFIER, TokenType.COMMA,
                TokenType.MAX, TokenType.LPAREN, TokenType.IDENTIFIER, TokenType.COMMA,
                TokenType.ABS, TokenType.LPAREN, TokenType.NUMBER, TokenType.MINUS, TokenType.NUMBER, TokenType.RPAREN,
                TokenType.RPAREN, TokenType.RPAREN,
                TokenType.PLUS, TokenType.CANMOVE, TokenType.UP
        ), types);

        LexicalError ampErr = assertThrows(LexicalError.class, () -> PlanTokenizer.tokenize("a & b"));
        assertTrue(ampErr.getMessage().contains("'&'"));

        LexicalError pipeErr = assertThrows(LexicalError.class, () -> PlanTokenizer.tokenize("a | b"));
        assertTrue(pipeErr.getMessage().contains("'|'"));
    }

    @Test
    void parsesAndEvaluatesComparisonLogicalUnaryNotAndMathFunctionsWithPrecedence() throws SyntaxError {
        assertEquals(1, PlanParser.parseExpression("1 + 2 == 3 && 4 < 5 || !1").eval(Map.of(), null));
        assertEquals(0, PlanParser.parseExpression("!2 ^ 2").eval(Map.of(), null));
        assertEquals(2, PlanParser.parseExpression("2 ^ !0").eval(Map.of(), null));
        assertEquals(1, PlanParser.parseExpression("3 != 4 && 5 <= 5 && 6 > 5 && 6 >= 6").eval(Map.of(), null));
        assertEquals(0, PlanParser.parseExpression("1 == 2 || 3 > 4").eval(Map.of(), null));
        assertEquals(2, PlanParser.parseExpression("min(3, max(1, abs(0 - 2)))").eval(Map.of(), null));
        assertEquals(5, PlanParser.parseExpression("abs(0 - 5)").eval(Map.of(), null));
        assertEquals(5, PlanParser.parseExpression("max(2, 5)").eval(Map.of(), null));

        assertThrows(SyntaxError.class, () -> PlanParser.parseExpression("min(1)"));
        assertThrows(SyntaxError.class, () -> PlanParser.parseExpression("max(1)"));
        assertThrows(SyntaxError.class, () -> PlanParser.parseExpression("abs(1, 2)"));
    }

    @Test
    void rejectsOversizedScriptAndDeepBinaryExpressionChainsWithoutStackOverflow() {
        String oversized = "x = 1\n".repeat(6_000); // > 32,768 chars
        assertThrows(SyntaxError.class, () -> PlanParser.parse(oversized));

        String longChain = "x = 1" + " + 1".repeat(500); // > 128 chained binary ops
        assertThrows(SyntaxError.class, () -> PlanParser.parse(longChain));

        String deepParens = "x = " + "(".repeat(40) + "1" + ")".repeat(40); // > MAX_AST_DEPTH (32)
        assertThrows(SyntaxError.class, () -> PlanParser.parse(deepParens));
    }

    @Test
    void reportsActionableErrorMessagesForTyposCommentsAndEof() {
        List<SyntaxDiagnostic> slashComment = PlanParser.validate("// comment\ndone");
        assertEquals(1, slashComment.size());
        assertTrue(slashComment.get(0).message().contains("'#'"));

        List<SyntaxDiagnostic> semicolon = PlanParser.validate("done;");
        assertEquals(1, semicolon.size());
        assertTrue(semicolon.get(0).message().contains("semicolons"));

        List<SyntaxDiagnostic> decimal = PlanParser.validate("x = 1.5");
        assertEquals(1, decimal.size());
        assertTrue(decimal.get(0).message().contains("whole integers"));

        List<SyntaxDiagnostic> movTypo = PlanParser.validate("mov up");
        assertEquals(1, movTypo.size());
        assertTrue(movTypo.get(0).message().contains("did you mean 'move'"));

        List<SyntaxDiagnostic> dirTypo = PlanParser.validate("move uprigt");
        assertEquals(1, dirTypo.size());
        assertTrue(dirTypo.get(0).message().contains("did you mean 'upright'"));

        List<SyntaxDiagnostic> eofInvest = PlanParser.validate("invest");
        assertEquals(1, eofInvest.size());
        assertTrue(eofInvest.get(0).message().contains("end of script"));
        assertFalse(eofInvest.get(0).message().contains("<EOF>"));

        List<SyntaxDiagnostic> unclosedBlock = PlanParser.validate("{\n  move up");
        assertEquals(1, unclosedBlock.size());
        assertTrue(unclosedBlock.get(0).message().contains("opened on line 1"));

        List<SyntaxDiagnostic> absTwoArgs = PlanParser.validate("x = abs(1, 2)");
        assertEquals(1, absTwoArgs.size());
        assertTrue(absTwoArgs.get(0).message().contains("takes only 1 argument"));
    }

    @Test
    void reportsActionableErrorsForMissingNumbersOperatorsAndForeignSyntax() {
        assertTrue(PlanParser.validate("x = 1 +").get(0).message().contains("after '+' operator"));
        assertTrue(PlanParser.validate("x = 1 + * 2").get(0).message().contains("two operators in a row"));
        assertTrue(PlanParser.validate("x = 2 ** 3").get(0).message().contains("use '^' for exponentiation"));
        assertTrue(PlanParser.validate("if (a === b) then done").get(0).message().contains("uses '==' and '!='"));
        assertTrue(PlanParser.validate("if (a <> b) then done").get(0).message().contains("use '!='"));

        assertTrue(PlanParser.validate("if (budget = 100) then done").get(0).message().contains("use '=='"));
        assertTrue(PlanParser.validate("if (budget => 100) then done").get(0).message().contains("use '>='"));
        assertTrue(PlanParser.validate("if (budget =< 100) then done").get(0).message().contains("use '<='"));
        assertTrue(PlanParser.validate("if (a > 0 and b > 0) then done").get(0).message().contains("use '&&'"));
        assertTrue(PlanParser.validate("if (a > 0 or b > 0) then done").get(0).message().contains("use '||'"));
        assertTrue(PlanParser.validate("if (not a) then done").get(0).message().contains("use '!'"));

        assertTrue(PlanParser.validate("x++").get(0).message().contains("x = x + 1"));
        assertTrue(PlanParser.validate("x += 5").get(0).message().contains("x = x + <expr>"));
        assertTrue(PlanParser.validate("elif (x > 1) then done").get(0).message().contains("else if (...) then"));
        assertTrue(PlanParser.validate("let x = 10").get(0).message().contains("x = 10"));

        assertTrue(PlanParser.validate("x = ()").get(0).message().contains("Empty parentheses"));
        assertTrue(PlanParser.validate("if () then done").get(0).message().contains("cannot be empty"));
        assertTrue(PlanParser.validate("while () done").get(0).message().contains("cannot be empty"));
        assertTrue(PlanParser.validate("x = (2 3)").get(0).message().contains("did you forget an operator"));
        assertTrue(PlanParser.validate("x = 2 (a + b)").get(0).message().contains("write '*' explicitly"));
        assertTrue(PlanParser.validate("x = min(1 2)").get(0).message().contains("Expected ','"));

        // Valid identifier named 'not' followed by a newline assignment must not trigger false-positive hint
        assertTrue(PlanParser.validate("not = 1\nx = not\ny = 2\ndone").isEmpty());
        // Standalone read-only built-in 'int' reports read-only built-in error rather than keyword typo 'if'
        assertTrue(PlanParser.validate("int").get(0).message().contains("read-only built-in variable"));
    }
}
