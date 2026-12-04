package com.hexscript.lang;

import com.hexscript.lang.ast.ActionStmt;
import com.hexscript.lang.ast.AssignStmt;
import com.hexscript.lang.ast.BinaryChainExpr;
import com.hexscript.lang.ast.BinaryExpr;
import com.hexscript.lang.ast.BlockStmt;
import com.hexscript.lang.ast.CompareChainExpr;
import com.hexscript.lang.ast.CompareExpr;
import com.hexscript.lang.ast.Expr;
import com.hexscript.lang.ast.IdentifierExpr;
import com.hexscript.lang.ast.IfStmt;
import com.hexscript.lang.ast.InfoExpr;
import com.hexscript.lang.ast.LogStmt;
import com.hexscript.lang.ast.LogicalChainExpr;
import com.hexscript.lang.ast.LogicalExpr;
import com.hexscript.lang.ast.MathFuncExpr;
import com.hexscript.lang.ast.NumberExpr;
import com.hexscript.lang.ast.Statement;
import com.hexscript.lang.ast.UnaryMinusExpr;
import com.hexscript.lang.ast.UnaryNotExpr;
import com.hexscript.lang.ast.WhileStmt;

import java.util.ArrayList;
import java.util.List;

/**
 * Recursive-descent parser for HexScript construction plans and expressions.
 */
public final class PlanParser {

    private static final String EMPTY_PLAN_MESSAGE = "Construction plan cannot be empty";
    private static final int MAX_AST_DEPTH = 32;
    private static final int MAX_BINARY_CHAIN = 128;

    private PlanParser() {
    }

    public static PlanProgram parse(String source) throws SyntaxError {
        if (source == null) {
            throw new SyntaxError(1, 1, EMPTY_PLAN_MESSAGE);
        }
        if (source.length() > PlanTokenizer.MAX_SCRIPT_CHARS) {
            throw new SyntaxError(1, 1, "Script exceeds maximum length of " + PlanTokenizer.MAX_SCRIPT_CHARS + " characters");
        }
        PlanTokenizer tkz = new PlanTokenizer(source);
        if (!tkz.hasNext()) {
            throw new SyntaxError(1, 1, EMPTY_PLAN_MESSAGE);
        }
        List<Statement> statements = new ArrayList<>();
        while (tkz.hasNext()) {
            statements.add(parseStatement(tkz, 0));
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
        Expr expr = parseExpr(tkz, 0);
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

    private static Statement parseStatement(PlanTokenizer tkz, int depth) throws SyntaxError {
        checkDepth(tkz, depth);
        Token tok = tkz.peek();
        return switch (tok.type()) {
            case LBRACE -> parseBlock(tkz, depth);
            case IF -> parseIf(tkz, depth);
            case WHILE -> parseWhile(tkz, depth);
            case DONE, RELOCATE, MOVE, INVEST, COLLECT, SHOOT -> parseAction(tkz, depth);
            case LOG -> parseLog(tkz, depth);
            case IDENTIFIER -> parseAssign(tkz, depth);
            default -> throw new SyntaxError(tok.line(), tok.column(),
                    "Unexpected token '" + formatToken(tok) + "', expected statement");
        };
    }

    private static BlockStmt parseBlock(PlanTokenizer tkz, int depth) throws SyntaxError {
        expect(tkz, TokenType.LBRACE, "Expected '{'");
        List<Statement> statements = new ArrayList<>();
        while (tkz.hasNext() && !tkz.peek(TokenType.RBRACE)) {
            statements.add(parseStatement(tkz, depth + 1));
        }
        expect(tkz, TokenType.RBRACE, "Expected '}' to close block");
        return new BlockStmt(statements);
    }

    private static IfStmt parseIf(PlanTokenizer tkz, int depth) throws SyntaxError {
        Token ifTok = expect(tkz, TokenType.IF, "Expected 'if'");
        expect(tkz, TokenType.LPAREN, "Expected '(' after 'if'");
        Expr condition = parseExpr(tkz, depth + 1);
        expect(tkz, TokenType.RPAREN, "Expected ')' after 'if' condition");
        expect(tkz, TokenType.THEN, "Expected 'then' after 'if' condition");
        Statement thenBranch = parseStatement(tkz, depth + 1);
        Statement elseBranch = null;
        if (tkz.peek(TokenType.ELSE)) {
            tkz.consume();
            elseBranch = parseStatement(tkz, depth + 1);
        }
        return new IfStmt(condition, thenBranch, elseBranch, ifTok.line());
    }

    private static WhileStmt parseWhile(PlanTokenizer tkz, int depth) throws SyntaxError {
        Token whileTok = expect(tkz, TokenType.WHILE, "Expected 'while'");
        expect(tkz, TokenType.LPAREN, "Expected '(' after 'while'");
        Expr condition = parseExpr(tkz, depth + 1);
        expect(tkz, TokenType.RPAREN, "Expected ')' after 'while' condition");
        Statement body = parseStatement(tkz, depth + 1);
        return new WhileStmt(condition, body, whileTok.line());
    }

    private static AssignStmt parseAssign(PlanTokenizer tkz, int depth) throws SyntaxError {
        Token ident = expect(tkz, TokenType.IDENTIFIER, "Expected variable identifier");
        expect(tkz, TokenType.ASSIGN, "Expected '=' after identifier '" + ident.lexeme() + "'");
        Expr value = parseExpr(tkz, depth + 1);
        return new AssignStmt(ident.lexeme(), value, ident.line());
    }

    private static Statement parseLog(PlanTokenizer tkz, int depth) throws SyntaxError {
        Token logTok = expect(tkz, TokenType.LOG, "Expected 'log'");
        Expr value = parseExpr(tkz, depth + 1);
        return new LogStmt(value, logTok.line());
    }

    private static ActionStmt parseAction(PlanTokenizer tkz, int depth) throws SyntaxError {
        Token action = tkz.consume();
        int line = action.line();
        return switch (action.type()) {
            case DONE -> new ActionStmt(PlanAction.Type.DONE, null, null, null, line);
            case RELOCATE -> new ActionStmt(PlanAction.Type.RELOCATE, null, null, null, line);
            case MOVE -> {
                if (tkz.peek(TokenType.LPAREN)) {
                    tkz.consume();
                    Expr dirExpr = parseExpr(tkz, depth + 1);
                    expect(tkz, TokenType.RPAREN, "Expected ')' after move direction expression");
                    yield new ActionStmt(PlanAction.Type.MOVE, null, dirExpr, null, line);
                }
                yield new ActionStmt(PlanAction.Type.MOVE, parseDirection(tkz), null, null, line);
            }
            case INVEST -> new ActionStmt(PlanAction.Type.INVEST, null, null, parseExpr(tkz, depth + 1), line);
            case COLLECT -> new ActionStmt(PlanAction.Type.COLLECT, null, null, parseExpr(tkz, depth + 1), line);
            case SHOOT -> {
                if (tkz.peek(TokenType.LPAREN)) {
                    tkz.consume();
                    Expr dirExpr = parseExpr(tkz, depth + 1);
                    expect(tkz, TokenType.COMMA, "Expected ',' after shoot direction expression");
                    Expr amount = parseExpr(tkz, depth + 1);
                    expect(tkz, TokenType.RPAREN, "Expected ')' after shoot arguments");
                    yield new ActionStmt(PlanAction.Type.SHOOT, null, dirExpr, amount, line);
                }
                Direction dir = parseDirection(tkz);
                Expr amount = parseExpr(tkz, depth + 1);
                yield new ActionStmt(PlanAction.Type.SHOOT, dir, null, amount, line);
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

    private static Expr parseExpr(PlanTokenizer tkz, int depth) throws SyntaxError {
        checkDepth(tkz, depth);
        return parseOrExpr(tkz, depth);
    }

    private static Expr parseOrExpr(PlanTokenizer tkz, int depth) throws SyntaxError {
        Expr first = parseAndExpr(tkz, depth);
        if (!tkz.peek(TokenType.OR)) {
            return first;
        }
        List<Expr> operands = new ArrayList<>();
        operands.add(first);
        int chain = 0;
        while (tkz.peek(TokenType.OR)) {
            checkChain(tkz, ++chain);
            tkz.consume();
            operands.add(parseAndExpr(tkz, depth));
        }
        return operands.size() == 2
                ? new LogicalExpr(operands.get(0), LogicalExpr.Operator.OR, operands.get(1))
                : new LogicalChainExpr(LogicalExpr.Operator.OR, operands);
    }

    private static Expr parseAndExpr(PlanTokenizer tkz, int depth) throws SyntaxError {
        Expr first = parseEqualityExpr(tkz, depth);
        if (!tkz.peek(TokenType.AND)) {
            return first;
        }
        List<Expr> operands = new ArrayList<>();
        operands.add(first);
        int chain = 0;
        while (tkz.peek(TokenType.AND)) {
            checkChain(tkz, ++chain);
            tkz.consume();
            operands.add(parseEqualityExpr(tkz, depth));
        }
        return operands.size() == 2
                ? new LogicalExpr(operands.get(0), LogicalExpr.Operator.AND, operands.get(1))
                : new LogicalChainExpr(LogicalExpr.Operator.AND, operands);
    }

    private static Expr parseEqualityExpr(PlanTokenizer tkz, int depth) throws SyntaxError {
        Expr first = parseRelationalExpr(tkz, depth);
        if (!tkz.peek(TokenType.EQ) && !tkz.peek(TokenType.NEQ)) {
            return first;
        }
        List<CompareChainExpr.Step> steps = new ArrayList<>();
        int chain = 0;
        while (tkz.peek(TokenType.EQ) || tkz.peek(TokenType.NEQ)) {
            checkChain(tkz, ++chain);
            CompareExpr.Operator op = tkz.consume().type() == TokenType.EQ
                    ? CompareExpr.Operator.EQ
                    : CompareExpr.Operator.NEQ;
            steps.add(new CompareChainExpr.Step(op, parseRelationalExpr(tkz, depth)));
        }
        return steps.size() == 1
                ? new CompareExpr(first, steps.get(0).op(), steps.get(0).right())
                : new CompareChainExpr(first, steps);
    }

    private static Expr parseRelationalExpr(PlanTokenizer tkz, int depth) throws SyntaxError {
        Expr first = parseAdditiveExpr(tkz, depth);
        if (!tkz.peek(TokenType.LT) && !tkz.peek(TokenType.LTE)
                && !tkz.peek(TokenType.GT) && !tkz.peek(TokenType.GTE)) {
            return first;
        }
        List<CompareChainExpr.Step> steps = new ArrayList<>();
        int chain = 0;
        while (tkz.peek(TokenType.LT) || tkz.peek(TokenType.LTE)
                || tkz.peek(TokenType.GT) || tkz.peek(TokenType.GTE)) {
            checkChain(tkz, ++chain);
            CompareExpr.Operator op = switch (tkz.consume().type()) {
                case LT -> CompareExpr.Operator.LT;
                case LTE -> CompareExpr.Operator.LTE;
                case GT -> CompareExpr.Operator.GT;
                case GTE -> CompareExpr.Operator.GTE;
                default -> throw new IllegalStateException("Unexpected comparison operator");
            };
            steps.add(new CompareChainExpr.Step(op, parseAdditiveExpr(tkz, depth)));
        }
        return steps.size() == 1
                ? new CompareExpr(first, steps.get(0).op(), steps.get(0).right())
                : new CompareChainExpr(first, steps);
    }

    private static Expr parseAdditiveExpr(PlanTokenizer tkz, int depth) throws SyntaxError {
        Expr first = parseTerm(tkz, depth);
        if (!tkz.peek(TokenType.PLUS) && !tkz.peek(TokenType.MINUS)) {
            return first;
        }
        List<BinaryChainExpr.Step> steps = new ArrayList<>();
        int chain = 0;
        while (tkz.peek(TokenType.PLUS) || tkz.peek(TokenType.MINUS)) {
            checkChain(tkz, ++chain);
            BinaryExpr.Operator op = tkz.consume().type() == TokenType.PLUS
                    ? BinaryExpr.Operator.ADD
                    : BinaryExpr.Operator.SUB;
            steps.add(new BinaryChainExpr.Step(op, parseTerm(tkz, depth)));
        }
        return steps.size() == 1
                ? new BinaryExpr(first, steps.get(0).op(), steps.get(0).right())
                : new BinaryChainExpr(first, steps);
    }

    private static Expr parseTerm(PlanTokenizer tkz, int depth) throws SyntaxError {
        Expr first = parseUnaryExpr(tkz, depth);
        if (!tkz.peek(TokenType.STAR) && !tkz.peek(TokenType.SLASH) && !tkz.peek(TokenType.PERCENT)) {
            return first;
        }
        List<BinaryChainExpr.Step> steps = new ArrayList<>();
        int chain = 0;
        while (tkz.peek(TokenType.STAR) || tkz.peek(TokenType.SLASH) || tkz.peek(TokenType.PERCENT)) {
            checkChain(tkz, ++chain);
            BinaryExpr.Operator op = switch (tkz.consume().type()) {
                case STAR -> BinaryExpr.Operator.MUL;
                case SLASH -> BinaryExpr.Operator.DIV;
                case PERCENT -> BinaryExpr.Operator.MOD;
                default -> throw new IllegalStateException("Unexpected operator");
            };
            steps.add(new BinaryChainExpr.Step(op, parseUnaryExpr(tkz, depth)));
        }
        return steps.size() == 1
                ? new BinaryExpr(first, steps.get(0).op(), steps.get(0).right())
                : new BinaryChainExpr(first, steps);
    }

    private static Expr parseUnaryExpr(PlanTokenizer tkz, int depth) throws SyntaxError {
        checkDepth(tkz, depth);
        if (tkz.peek(TokenType.BANG)) {
            tkz.consume();
            return new UnaryNotExpr(parseUnaryExpr(tkz, depth + 1));
        }
        if (tkz.peek(TokenType.MINUS)) {
            tkz.consume();
            return new UnaryMinusExpr(parseUnaryExpr(tkz, depth + 1));
        }
        return parseFactor(tkz, depth);
    }

    private static Expr parseFactor(PlanTokenizer tkz, int depth) throws SyntaxError {
        checkDepth(tkz, depth);
        Expr base = parsePrimary(tkz, depth);
        if (tkz.peek(TokenType.CARET)) {
            tkz.consume();
            return new BinaryExpr(base, BinaryExpr.Operator.POW, parseUnaryExpr(tkz, depth + 1));
        }
        return base;
    }

    private static Expr parsePrimary(PlanTokenizer tkz, int depth) throws SyntaxError {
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
                Expr inner = parseExpr(tkz, depth + 1);
                expect(tkz, TokenType.RPAREN, "Expected ')'");
                yield inner;
            }
            case OPPONENT -> {
                tkz.consume();
                yield InfoExpr.opponent();
            }
            case NEARBY -> {
                tkz.consume();
                if (tkz.peek(TokenType.LPAREN)) {
                    tkz.consume();
                    Expr dirExpr = parseExpr(tkz, depth + 1);
                    expect(tkz, TokenType.RPAREN, "Expected ')' after nearby direction expression");
                    yield InfoExpr.nearby(dirExpr);
                }
                yield InfoExpr.nearby(parseDirection(tkz));
            }
            case CANMOVE -> {
                tkz.consume();
                if (tkz.peek(TokenType.LPAREN)) {
                    tkz.consume();
                    Expr dirExpr = parseExpr(tkz, depth + 1);
                    expect(tkz, TokenType.RPAREN, "Expected ')' after canmove direction expression");
                    yield InfoExpr.canMove(dirExpr);
                }
                yield InfoExpr.canMove(parseDirection(tkz));
            }
            case MIN, MAX -> {
                Token fn = tkz.consume();
                expect(tkz, TokenType.LPAREN, "Expected '(' after '" + fn.lexeme() + "'");
                Expr first = parseExpr(tkz, depth + 1);
                expect(tkz, TokenType.COMMA, "Expected ',' between arguments of '" + fn.lexeme() + "'");
                Expr second = parseExpr(tkz, depth + 1);
                expect(tkz, TokenType.RPAREN, "Expected ')' after arguments of '" + fn.lexeme() + "'");
                yield new MathFuncExpr(
                        fn.type() == TokenType.MIN ? MathFuncExpr.Func.MIN : MathFuncExpr.Func.MAX,
                        first,
                        second
                );
            }
            case ABS -> {
                tkz.consume();
                expect(tkz, TokenType.LPAREN, "Expected '(' after 'abs'");
                Expr arg = parseExpr(tkz, depth + 1);
                expect(tkz, TokenType.RPAREN, "Expected ')' after 'abs' argument");
                yield new MathFuncExpr(MathFuncExpr.Func.ABS, arg, null);
            }
            default -> throw new SyntaxError(tok.line(), tok.column(),
                    "Expected expression, found '" + formatToken(tok) + "'");
        };
    }

    private static void checkDepth(PlanTokenizer tkz, int depth) throws SyntaxError {
        if (depth > MAX_AST_DEPTH) {
            Token tok = tkz.peek();
            throw new SyntaxError(tok.line(), tok.column(), "Maximum nesting depth exceeded");
        }
    }

    private static void checkChain(PlanTokenizer tkz, int chain) throws SyntaxError {
        if (chain > MAX_BINARY_CHAIN) {
            Token tok = tkz.peek();
            throw new SyntaxError(tok.line(), tok.column(),
                    "Maximum chained expression length exceeded (" + MAX_BINARY_CHAIN + ")");
        }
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
