package com.hexscript.lang;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PlanTokenizerTest {

    @Test
    void tokenizesArithmeticOperatorsDelimitersAndNumbers() {
        List<Token> tokens = PlanTokenizer.tokenize("23+4-99 * 55 / 10 % 123 ^ (1) { x = 0009 }");

        assertEquals(List.of(
                new Token(TokenType.NUMBER, "23", 1, 1),
                new Token(TokenType.PLUS, "+", 1, 3),
                new Token(TokenType.NUMBER, "4", 1, 4),
                new Token(TokenType.MINUS, "-", 1, 5),
                new Token(TokenType.NUMBER, "99", 1, 6),
                new Token(TokenType.STAR, "*", 1, 9),
                new Token(TokenType.NUMBER, "55", 1, 11),
                new Token(TokenType.SLASH, "/", 1, 14),
                new Token(TokenType.NUMBER, "10", 1, 16),
                new Token(TokenType.PERCENT, "%", 1, 19),
                new Token(TokenType.NUMBER, "123", 1, 21),
                new Token(TokenType.CARET, "^", 1, 25),
                new Token(TokenType.LPAREN, "(", 1, 27),
                new Token(TokenType.NUMBER, "1", 1, 28),
                new Token(TokenType.RPAREN, ")", 1, 29),
                new Token(TokenType.LBRACE, "{", 1, 31),
                new Token(TokenType.IDENTIFIER, "x", 1, 33),
                new Token(TokenType.ASSIGN, "=", 1, 35),
                new Token(TokenType.NUMBER, "0009", 1, 37),
                new Token(TokenType.RBRACE, "}", 1, 42)
        ), tokens);
    }

    @Test
    void tracksLineAndColumnAcrossCrlfTabsAndComments() {
        String source = "t = t + 1 # comment with ~ and !\r\n"
                + "\tm = 0\r\n"
                + "  # full line comment!\n"
                + "  invest 25";

        List<Token> tokens = PlanTokenizer.tokenize(source);

        assertEquals(List.of(
                new Token(TokenType.IDENTIFIER, "t", 1, 1),
                new Token(TokenType.ASSIGN, "=", 1, 3),
                new Token(TokenType.IDENTIFIER, "t", 1, 5),
                new Token(TokenType.PLUS, "+", 1, 7),
                new Token(TokenType.NUMBER, "1", 1, 9),
                new Token(TokenType.IDENTIFIER, "m", 2, 2),
                new Token(TokenType.ASSIGN, "=", 2, 4),
                new Token(TokenType.NUMBER, "0", 2, 6),
                new Token(TokenType.INVEST, "invest", 4, 3),
                new Token(TokenType.NUMBER, "25", 4, 10)
        ), tokens);
    }

    @Test
    void distinguishesAllReservedKeywordsFromCaseSensitiveIdentifiersAndSpecialVars() {
        String source = "collect done down downleft downright else if invest move nearby opponent "
                + "relocate shoot then up upleft upright while "
                + "rows cols currow curcol budget deposit int maxdeposit random "
                + "Deposit Budget If Up Done init_plan_min init_budget2";

        List<Token> tokens = PlanTokenizer.tokenize(source);

        List<TokenType> expectedTypes = List.of(
                TokenType.COLLECT, TokenType.DONE, TokenType.DOWN, TokenType.DOWN_LEFT,
                TokenType.DOWN_RIGHT, TokenType.ELSE, TokenType.IF, TokenType.INVEST,
                TokenType.MOVE, TokenType.NEARBY, TokenType.OPPONENT, TokenType.RELOCATE,
                TokenType.SHOOT, TokenType.THEN, TokenType.UP, TokenType.UP_LEFT,
                TokenType.UP_RIGHT, TokenType.WHILE,
                TokenType.IDENTIFIER, TokenType.IDENTIFIER, TokenType.IDENTIFIER, TokenType.IDENTIFIER,
                TokenType.IDENTIFIER, TokenType.IDENTIFIER, TokenType.IDENTIFIER, TokenType.IDENTIFIER,
                TokenType.IDENTIFIER,
                TokenType.IDENTIFIER, TokenType.IDENTIFIER, TokenType.IDENTIFIER, TokenType.IDENTIFIER,
                TokenType.IDENTIFIER, TokenType.IDENTIFIER, TokenType.IDENTIFIER
        );

        assertEquals(expectedTypes, tokens.stream().map(Token::type).toList());
    }

    @Test
    void returnsEmptyListForBlankOrCommentOnlyInput() {
        assertTrue(PlanTokenizer.tokenize("").isEmpty());
        assertTrue(PlanTokenizer.tokenize("   \t\r\n  ").isEmpty());
        assertTrue(PlanTokenizer.tokenize("# first comment\r\n# second comment").isEmpty());
    }

    @Test
    void throwsLexicalErrorWithExactLineAndColumnOnInvalidCharacters() {
        LexicalError tildeErr = assertThrows(LexicalError.class, () -> PlanTokenizer.tokenize("a = 1\r\n  x ~ y"));
        assertEquals(2, tildeErr.line());
        assertEquals(5, tildeErr.column());

        LexicalError bangErr = assertThrows(LexicalError.class, () -> PlanTokenizer.tokenize("10 + A - (5+!)"));
        assertEquals(1, bangErr.line());
        assertEquals(13, bangErr.column());

        LexicalError underscoreLeadErr = assertThrows(LexicalError.class, () -> PlanTokenizer.tokenize("_bad = 1"));
        assertEquals(1, underscoreLeadErr.line());
        assertEquals(1, underscoreLeadErr.column());

        LexicalError semicolonErr = assertThrows(LexicalError.class, () -> PlanTokenizer.tokenize("done;"));
        assertEquals(1, semicolonErr.line());
        assertEquals(5, semicolonErr.column());
    }

    @Test
    void cursorSupportsPeekAndConsumeAndTokenizesConstructionPlan() throws IOException {
        PlanTokenizer cursor = new PlanTokenizer("move up");
        assertTrue(cursor.hasNext());
        assertEquals(TokenType.MOVE, cursor.peek().type());
        assertTrue(cursor.peek(TokenType.MOVE));
        assertEquals("move", cursor.consume().lexeme());
        assertEquals("up", cursor.consume().lexeme());
        assertFalse(cursor.hasNext());
        assertEquals(TokenType.EOF, cursor.peek().type());

        Path planPath = Path.of("src/ConstructionPlan.txt");
        if (!Files.exists(planPath)) {
            planPath = Path.of("apps/server/src/ConstructionPlan.txt");
        }
        String constructionPlan = Files.readString(planPath);
        List<Token> tokens = PlanTokenizer.tokenize(constructionPlan);
        assertFalse(tokens.isEmpty());
        assertEquals("t", tokens.get(0).lexeme());
    }
}
