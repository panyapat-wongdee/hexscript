package com.hexscript.lang;

import com.hexscript.lang.ast.ActionStmt;
import com.hexscript.lang.ast.AssignStmt;
import com.hexscript.lang.ast.BinaryExpr;
import com.hexscript.lang.ast.BlockStmt;
import com.hexscript.lang.ast.Expr;
import com.hexscript.lang.ast.IdentifierExpr;
import com.hexscript.lang.ast.IfStmt;
import com.hexscript.lang.ast.InfoExpr;
import com.hexscript.lang.ast.NumberExpr;
import com.hexscript.lang.ast.Statement;
import com.hexscript.lang.ast.WhileStmt;

import java.util.ArrayList;
import java.util.List;

/**
 * Recursive-descent parser for HexScript construction plans and expressions.
 */
public final class PlanParser {

    private static final String EMPTY_PLAN_MESSAGE = "Construction plan cannot be empty";

    private PlanParser() {
    }

    public static PlanProgram parse(String source) throws SyntaxError {
        if (source == null) {
            throw new SyntaxError(1, 1, EMPTY_PLAN_MESSAGE);
        }
        PlanTokenizer tkz = new PlanTokenizer(source);
        if (!tkz.hasNext()) {
            throw new SyntaxError(1, 1, EMPTY_PLAN_MESSAGE);
        }
        List<Statement> statements = new ArrayList<>();
        while (tkz.hasNext()) {
            statements.add(parseStatement(tkz));
        }
        return new PlanProgram(statements);
    }

    public static Expr parseExpression(String source) throws SyntaxError {
        if (source == null) {
            throw new SyntaxError(1, 1, "Expression cannot be empty");
        }
        PlanTokenizer tkz = new PlanTokenizer(source);
        if (!tkz.hasNext()) {
            throw new SyntaxError(1, 1, "Expression cannot be empty");
        }
        Expr expr = parseExpr(tkz);
        if (tkz.hasNext()) {
            Token extra = tkz.peek();
            throw new SyntaxError(extra.line(), extra.column(),
                    "Unexpected token '" + formatToken(extra) + "'");
        }
        return expr;
    }

    public static List<SyntaxDiagnostic> validate(String source) {
        try {
            parse(source);
            return List.of();
        } catch (LexicalError e) {
            return List.of(new SyntaxDiagnostic(e.line(), e.column(), e.getMessage()));
        } catch (SyntaxError e) {
            return List.of(new SyntaxDiagnostic(e.line(), e.column(), e.getMessage()));
        }
    }

    private static Statement parseStatement(PlanTokenizer tkz) throws SyntaxError {
        Token tok = tkz.peek();
        return switch (tok.type()) {
            case LBRACE -> parseBlock(tkz);
            case IF -> parseIf(tkz);
            case WHILE -> parseWhile(tkz);
            case DONE, RELOCATE, MOVE, INVEST, COLLECT, SHOOT -> parseAction(tkz);
            case IDENTIFIER -> parseAssign(tkz);
            default -> throw new SyntaxError(tok.line(), tok.column(),
                    "Unexpected token '" + formatToken(tok) + "', expected statement");
        };
    }

    private static BlockStmt parseBlock(PlanTokenizer tkz) throws SyntaxError {
        expect(tkz, TokenType.LBRACE, "Expected '{'");
        List<Statement> statements = new ArrayList<>();
        while (tkz.hasNext() && !tkz.peek(TokenType.RBRACE)) {
            statements.add(parseStatement(tkz));
        }
        expect(tkz, TokenType.RBRACE, "Expected '}' to close block");
        return new BlockStmt(statements);
    }

    private static IfStmt parseIf(PlanTokenizer tkz) throws SyntaxError {
        expect(tkz, TokenType.IF, "Expected 'if'");
        expect(tkz, TokenType.LPAREN, "Expected '(' after 'if'");
        Expr condition = parseExpr(tkz);
        expect(tkz, TokenType.RPAREN, "Expected ')' after 'if' condition");
        expect(tkz, TokenType.THEN, "Expected 'then' after 'if' condition");
        Statement thenBranch = parseStatement(tkz);
        expect(tkz, TokenType.ELSE, "Expected 'else' after 'then' branch");
        Statement elseBranch = parseStatement(tkz);
        return new IfStmt(condition, thenBranch, elseBranch);
    }

    private static WhileStmt parseWhile(PlanTokenizer tkz) throws SyntaxError {
        expect(tkz, TokenType.WHILE, "Expected 'while'");
        expect(tkz, TokenType.LPAREN, "Expected '(' after 'while'");
        Expr condition = parseExpr(tkz);
        expect(tkz, TokenType.RPAREN, "Expected ')' after 'while' condition");
        Statement body = parseStatement(tkz);
        return new WhileStmt(condition, body);
    }

    private static AssignStmt parseAssign(PlanTokenizer tkz) throws SyntaxError {
        Token ident = expect(tkz, TokenType.IDENTIFIER, "Expected variable identifier");
        expect(tkz, TokenType.ASSIGN, "Expected '=' after identifier '" + ident.lexeme() + "'");
        Expr value = parseExpr(tkz);
        return new AssignStmt(ident.lexeme(), value);
    }

    private static ActionStmt parseAction(PlanTokenizer tkz) throws SyntaxError {
        Token action = tkz.consume();
        return switch (action.type()) {
            case DONE -> new ActionStmt(PlanAction.Type.DONE, null, null);
            case RELOCATE -> new ActionStmt(PlanAction.Type.RELOCATE, null, null);
            case MOVE -> new ActionStmt(PlanAction.Type.MOVE, parseDirection(tkz), null);
            case INVEST -> new ActionStmt(PlanAction.Type.INVEST, null, parseExpr(tkz));
            case COLLECT -> new ActionStmt(PlanAction.Type.COLLECT, null, parseExpr(tkz));
            case SHOOT -> {
                Direction dir = parseDirection(tkz);
                Expr amount = parseExpr(tkz);
                yield new ActionStmt(PlanAction.Type.SHOOT, dir, amount);
            }
            default -> throw new SyntaxError(action.line(), action.column(),
                    "Unexpected action '" + formatToken(action) + "'");
        };
    }

    private static Direction parseDirection(PlanTokenizer tkz) throws SyntaxError {
        Token tok = tkz.peek();
        return Direction.fromKeyword(tok.lexeme())
                .map(dir -> {
                    tkz.consume();
                    return dir;
                })
                .orElseThrow(() -> new SyntaxError(tok.line(), tok.column(),
                        "Expected direction, found '" + formatToken(tok) + "'"));
    }

    private static Expr parseExpr(PlanTokenizer tkz) throws SyntaxError {
        Expr left = parseTerm(tkz);
        while (tkz.peek(TokenType.PLUS) || tkz.peek(TokenType.MINUS)) {
            BinaryExpr.Operator op = tkz.consume().type() == TokenType.PLUS
                    ? BinaryExpr.Operator.ADD
                    : BinaryExpr.Operator.SUB;
            left = new BinaryExpr(left, op, parseTerm(tkz));
        }
        return left;
    }

    private static Expr parseTerm(PlanTokenizer tkz) throws SyntaxError {
        Expr left = parseFactor(tkz);
        while (tkz.peek(TokenType.STAR) || tkz.peek(TokenType.SLASH) || tkz.peek(TokenType.PERCENT)) {
            BinaryExpr.Operator op = switch (tkz.consume().type()) {
                case STAR -> BinaryExpr.Operator.MUL;
                case SLASH -> BinaryExpr.Operator.DIV;
                case PERCENT -> BinaryExpr.Operator.MOD;
                default -> throw new IllegalStateException("Unexpected operator");
            };
            left = new BinaryExpr(left, op, parseFactor(tkz));
        }
        return left;
    }

    private static Expr parseFactor(PlanTokenizer tkz) throws SyntaxError {
        Expr base = parsePrimary(tkz);
        if (tkz.peek(TokenType.CARET)) {
            tkz.consume();
            return new BinaryExpr(base, BinaryExpr.Operator.POW, parseFactor(tkz));
        }
        return base;
    }

    private static Expr parsePrimary(PlanTokenizer tkz) throws SyntaxError {
        Token tok = tkz.peek();
        return switch (tok.type()) {
            case NUMBER -> {
                tkz.consume();
                try {
                    yield new NumberExpr(Integer.parseInt(tok.lexeme()));
                } catch (NumberFormatException e) {
                    throw new SyntaxError(tok.line(), tok.column(),
                            "Integer literal out of range: '" + tok.lexeme() + "'");
                }
            }
            case IDENTIFIER -> {
                tkz.consume();
                yield new IdentifierExpr(tok.lexeme());
            }
            case LPAREN -> {
                tkz.consume();
                Expr inner = parseExpr(tkz);
                expect(tkz, TokenType.RPAREN, "Expected ')'");
                yield inner;
            }
            case OPPONENT -> {
                tkz.consume();
                yield InfoExpr.opponent();
            }
            case NEARBY -> {
                tkz.consume();
                yield InfoExpr.nearby(parseDirection(tkz));
            }
            default -> throw new SyntaxError(tok.line(), tok.column(),
                    "Expected expression, found '" + formatToken(tok) + "'");
        };
    }

    private static Token expect(PlanTokenizer tkz, TokenType expected, String message) throws SyntaxError {
        Token tok = tkz.peek();
        if (tok.type() != expected) {
            throw new SyntaxError(tok.line(), tok.column(),
                    message + " (found '" + formatToken(tok) + "')");
        }
        return tkz.consume();
    }

    private static String formatToken(Token tok) {
        return tok.type() == TokenType.EOF ? "<EOF>" : tok.lexeme();
    }
}
