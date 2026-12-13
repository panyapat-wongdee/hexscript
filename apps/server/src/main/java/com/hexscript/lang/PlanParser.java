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
import java.util.Locale;
import java.util.Set;

/**
 * Recursive-descent parser for HexScript construction plans and expressions.
 */
public final class PlanParser {

    private static final String EMPTY_PLAN_MESSAGE = "Construction plan cannot be empty";
    private static final int MAX_AST_DEPTH = 32;
    private static final int MAX_BINARY_CHAIN = 128;

    private static final List<String> STATEMENT_KEYWORDS = List.of(
            "move", "invest", "collect", "shoot", "relocate", "done", "log", "if", "while"
    );

    private static final List<String> DIRECTION_KEYWORDS = List.of(
            "up", "upright", "downright", "down", "downleft", "upleft"
    );

    private static final Set<String> READONLY_BUILTINS = Set.of(
            "rows", "cols", "currow", "curcol", "budget", "deposit", "int",
            "maxdeposit", "random", "turn", "centerrow", "centercol",
            "terrain", "owner", "centerdeposit", "ownedcount"
    );

    private static final Set<TokenType> VALUE_START_TYPES = Set.of(
            TokenType.NUMBER, TokenType.IDENTIFIER, TokenType.LPAREN,
            TokenType.OPPONENT, TokenType.NEARBY, TokenType.CANMOVE,
            TokenType.MIN, TokenType.MAX, TokenType.ABS
    );

    private static final Set<TokenType> OPERATOR_TOKEN_TYPES = Set.of(
            TokenType.PLUS, TokenType.MINUS, TokenType.STAR, TokenType.SLASH,
            TokenType.PERCENT, TokenType.CARET,
            TokenType.EQ, TokenType.NEQ, TokenType.LT, TokenType.LTE,
            TokenType.GT, TokenType.GTE,
            TokenType.AND, TokenType.OR, TokenType.BANG
    );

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
                    "Unexpected token " + formatToken(extra) + ".");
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
            case EOF -> throw new SyntaxError(tok.line(), tok.column(),
                    "Unexpected end of script — expected a statement (e.g., move, invest, shoot, if, while, or variable assignment).");
            case ASSIGN -> throw new SyntaxError(tok.line(), tok.column(),
                    "Unexpected '=' — reserved keywords and commands cannot be assigned a value.");
            case ELSE -> throw new SyntaxError(tok.line(), tok.column(),
                    "Unexpected 'else' — must follow an 'if (...) then ...' statement.");
            case THEN -> throw new SyntaxError(tok.line(), tok.column(),
                    "Unexpected 'then' — must follow an 'if (...)' condition.");
            case RBRACE -> throw new SyntaxError(tok.line(), tok.column(),
                    "Unexpected '}' — no matching opening '{' block.");
            case RPAREN -> throw new SyntaxError(tok.line(), tok.column(),
                    "Unexpected ')' — no matching opening '(' parenthesis.");
            case LPAREN -> throw new SyntaxError(tok.line(), tok.column(),
                    "Unexpected '(' at start of statement — if you meant multiplication, write '*' explicitly (e.g., '2 * (a + b)').");
            case UP, UP_RIGHT, DOWN_RIGHT, DOWN, DOWN_LEFT, UP_LEFT -> throw new SyntaxError(tok.line(), tok.column(),
                    "Unexpected direction '" + tok.lexeme() + "' at start of statement — use it after a command (e.g., 'move " + tok.lexeme() + "' or 'shoot " + tok.lexeme() + " 50').");
            case OPPONENT, NEARBY, CANMOVE, MIN, MAX, ABS -> throw new SyntaxError(tok.line(), tok.column(),
                    "'" + tok.lexeme() + "' is an expression, not a standalone statement — assign it to a variable (e.g., 'x = " + tok.lexeme() + "') or use it inside 'if (...)'.");
            case NUMBER -> throw new SyntaxError(tok.line(), tok.column(),
                    "Unexpected number '" + tok.lexeme() + "' — did you forget an operator (+, -, *, /, %) before '" + tok.lexeme() + "'? Statements cannot start with a number.");
            default -> {
                if (OPERATOR_TOKEN_TYPES.contains(tok.type())) {
                    throw new SyntaxError(tok.line(), tok.column(),
                            "Unexpected operator '" + tok.lexeme() + "' at start of statement — operators must appear inside an expression (e.g., 'x = a " + tok.lexeme() + " b').");
                }
                throw new SyntaxError(tok.line(), tok.column(),
                        "Unexpected token " + formatToken(tok) + " at start of statement — expected a command (move, invest, collect, shoot, relocate, done, log), control flow (if, while), or variable assignment.");
            }
        };
    }

    private static BlockStmt parseBlock(PlanTokenizer tkz, int depth) throws SyntaxError {
        Token openBrace = expect(tkz, TokenType.LBRACE, "Expected '{'");
        List<Statement> statements = new ArrayList<>();
        while (tkz.hasNext() && !tkz.peek(TokenType.RBRACE)) {
            statements.add(parseStatement(tkz, depth + 1));
        }
        expect(tkz, TokenType.RBRACE,
                "Unclosed '{' opened on line " + openBrace.line() + " — expected '}' to close block");
        return new BlockStmt(statements);
    }

    private static IfStmt parseIf(PlanTokenizer tkz, int depth) throws SyntaxError {
        Token ifTok = expect(tkz, TokenType.IF, "Expected 'if'");
        expect(tkz, TokenType.LPAREN,
                "Expected '(' after 'if' to wrap the condition (example: if (budget > 50) then ...)");
        Expr condition = parseExpr(tkz, depth + 1, "inside 'if (...)' condition");
        expect(tkz, TokenType.RPAREN, "Expected ')' to close 'if' condition");
        expect(tkz, TokenType.THEN,
                "Expected 'then' after 'if (...)' condition (example: if (budget > 50) then invest 20)");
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
        expect(tkz, TokenType.LPAREN,
                "Expected '(' after 'while' to wrap the condition (example: while (deposit > 0) { ... })");
        Expr condition = parseExpr(tkz, depth + 1, "inside 'while (...)' condition");
        expect(tkz, TokenType.RPAREN, "Expected ')' to close 'while' condition");
        Statement body = parseStatement(tkz, depth + 1);
        return new WhileStmt(condition, body, whileTok.line());
    }

    private static AssignStmt parseAssign(PlanTokenizer tkz, int depth) throws SyntaxError {
        Token ident = expect(tkz, TokenType.IDENTIFIER, "Expected variable identifier");
        if (!tkz.peek(TokenType.ASSIGN)) {
            Token nextTok = tkz.peek();
            Token afterNext = tkz.peek(1);
            if ((nextTok.type() == TokenType.PLUS && afterNext.type() == TokenType.PLUS)
                    || (nextTok.type() == TokenType.MINUS && afterNext.type() == TokenType.MINUS)) {
                String op = nextTok.lexeme();
                throw new SyntaxError(nextTok.line(), nextTok.column(),
                        "HexScript does not support '" + op + op + "' — write '" + ident.lexeme() + " = " + ident.lexeme() + " " + op + " 1'.");
            }
            if ((nextTok.type() == TokenType.PLUS || nextTok.type() == TokenType.MINUS
                    || nextTok.type() == TokenType.STAR || nextTok.type() == TokenType.SLASH
                    || nextTok.type() == TokenType.PERCENT)
                    && afterNext.type() == TokenType.ASSIGN) {
                throw new SyntaxError(nextTok.line(), nextTok.column(),
                        "HexScript does not support '" + nextTok.lexeme() + "=' — write '" + ident.lexeme() + " = " + ident.lexeme() + " " + nextTok.lexeme() + " <expr>'.");
            }
            String lowerIdent = ident.lexeme().toLowerCase(Locale.ROOT);
            if ("elif".equals(lowerIdent) || "elseif".equals(lowerIdent)) {
                throw new SyntaxError(ident.line(), ident.column(),
                        "HexScript uses 'else if (...) then ...' instead of '" + ident.lexeme() + "'.");
            }
            if (("let".equals(lowerIdent) || "var".equals(lowerIdent) || "const".equals(lowerIdent))
                    && nextTok.type() == TokenType.IDENTIFIER) {
                throw new SyntaxError(ident.line(), ident.column(),
                        "HexScript does not use '" + ident.lexeme() + "' to declare variables — assign directly (e.g., '" + nextTok.lexeme() + " = 10').");
            }
            if (READONLY_BUILTINS.contains(ident.lexeme())) {
                throw new SyntaxError(ident.line(), ident.column(),
                        "'" + ident.lexeme()
                                + "' is a read-only built-in variable, not a standalone statement — use it inside an expression (e.g., 'if ("
                                + ident.lexeme() + " > 0) then ...').");
            }
            String suggestion = suggestClosestKeyword(ident.lexeme(), STATEMENT_KEYWORDS);
            if (suggestion != null) {
                throw new SyntaxError(ident.line(), ident.column(),
                        "Unknown command '" + ident.lexeme() + "' — did you mean '" + suggestion
                                + "'? (HexScript keywords are lowercase; or use '" + ident.lexeme()
                                + " = <expr>' to assign a variable.)");
            }
            throw new SyntaxError(nextTok.line(), nextTok.column(),
                    "Expected '=' after variable '" + ident.lexeme() + "' to assign a value, found "
                            + formatToken(nextTok) + " (example: " + ident.lexeme() + " = 10).");
        }
        tkz.consume();
        Expr value = parseExpr(tkz, depth + 1, "after '=' in '" + ident.lexeme() + " ='");
        return new AssignStmt(ident.lexeme(), value, ident.line());
    }

    private static Statement parseLog(PlanTokenizer tkz, int depth) throws SyntaxError {
        Token logTok = expect(tkz, TokenType.LOG, "Expected 'log'");
        if (!tkz.hasNext()) {
            Token eofTok = tkz.peek();
            throw new SyntaxError(eofTok.line(), eofTok.column(),
                    "Expected expression after 'log' (example: log budget), found end of script.");
        }
        Expr value = parseExpr(tkz, depth + 1, "after 'log'");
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
                    Expr dirExpr = parseExpr(tkz, depth + 1, "inside 'move(...)'");
                    expect(tkz, TokenType.RPAREN, "Expected ')' after move direction expression (1–6)");
                    yield new ActionStmt(PlanAction.Type.MOVE, null, dirExpr, null, line);
                }
                yield new ActionStmt(PlanAction.Type.MOVE, parseDirection(tkz), null, null, line);
            }
            case INVEST -> {
                if (!tkz.hasNext()) {
                    Token eofTok = tkz.peek();
                    throw new SyntaxError(eofTok.line(), eofTok.column(),
                            "Expected amount expression after 'invest' (example: invest 50), found end of script.");
                }
                yield new ActionStmt(PlanAction.Type.INVEST, null, null, parseExpr(tkz, depth + 1, "after 'invest'"), line);
            }
            case COLLECT -> {
                if (!tkz.hasNext()) {
                    Token eofTok = tkz.peek();
                    throw new SyntaxError(eofTok.line(), eofTok.column(),
                            "Expected amount expression after 'collect' (example: collect 50), found end of script.");
                }
                yield new ActionStmt(PlanAction.Type.COLLECT, null, null, parseExpr(tkz, depth + 1, "after 'collect'"), line);
            }
            case SHOOT -> {
                if (tkz.peek(TokenType.LPAREN)) {
                    tkz.consume();
                    Expr dirExpr = parseExpr(tkz, depth + 1, "inside 'shoot(dir, amount)'");
                    expect(tkz, TokenType.COMMA, "Expected ',' and power expression in 'shoot(dir, amount)'");
                    Expr amount = parseExpr(tkz, depth + 1, "after ',' in 'shoot(dir, amount)'");
                    expect(tkz, TokenType.RPAREN, "Expected ')' after 'shoot(dir, amount)' arguments");
                    yield new ActionStmt(PlanAction.Type.SHOOT, null, dirExpr, amount, line);
                }
                Direction dir = parseDirection(tkz);
                if (!tkz.hasNext()) {
                    Token eofTok = tkz.peek();
                    throw new SyntaxError(eofTok.line(), eofTok.column(),
                            "Expected shoot power expression after direction '" + dir.keyword()
                                    + "' (example: shoot " + dir.keyword() + " 50), found end of script.");
                }
                Expr amount = parseExpr(tkz, depth + 1, "after 'shoot " + dir.keyword() + "'");
                yield new ActionStmt(PlanAction.Type.SHOOT, dir, null, amount, line);
            }
            default -> throw new SyntaxError(action.line(), action.column(),
                    "Unexpected action " + formatToken(action));
        };
    }

    private static Direction parseDirection(PlanTokenizer tkz) throws SyntaxError {
        Token tok = tkz.peek();
        Direction resolved = Direction.fromKeyword(tok.lexeme()).orElse(null);
        if (resolved != null) {
            tkz.consume();
            return resolved;
        }
        if (tok.type() == TokenType.IDENTIFIER) {
            String suggestion = suggestClosestKeyword(tok.lexeme(), DIRECTION_KEYWORDS);
            if (suggestion != null) {
                throw new SyntaxError(tok.line(), tok.column(),
                        "Expected direction (up, upright, downright, down, downleft, upleft) or '(1..6)', found '"
                                + tok.lexeme() + "' — did you mean '" + suggestion + "'?");
            }
        }
        throw new SyntaxError(tok.line(), tok.column(),
                "Expected direction (up, upright, downright, down, downleft, upleft) or '(1..6)', found "
                        + formatToken(tok) + ".");
    }

    private static Expr parseExpr(PlanTokenizer tkz, int depth) throws SyntaxError {
        return parseExpr(tkz, depth, null);
    }

    private static Expr parseExpr(PlanTokenizer tkz, int depth, String afterContext) throws SyntaxError {
        checkDepth(tkz, depth);
        return parseOrExpr(tkz, depth, afterContext);
    }

    private static Expr parseOrExpr(PlanTokenizer tkz, int depth, String afterContext) throws SyntaxError {
        Expr first = parseAndExpr(tkz, depth, afterContext);
        if (!tkz.peek(TokenType.OR)) {
            return first;
        }
        List<Expr> operands = new ArrayList<>();
        operands.add(first);
        int chain = 0;
        while (tkz.peek(TokenType.OR)) {
            checkChain(tkz, ++chain);
            Token opTok = tkz.consume();
            operands.add(parseAndExpr(tkz, depth, "after '" + opTok.lexeme() + "' operator"));
        }
        return operands.size() == 2
                ? new LogicalExpr(operands.get(0), LogicalExpr.Operator.OR, operands.get(1))
                : new LogicalChainExpr(LogicalExpr.Operator.OR, operands);
    }

    private static Expr parseAndExpr(PlanTokenizer tkz, int depth, String afterContext) throws SyntaxError {
        Expr first = parseEqualityExpr(tkz, depth, afterContext);
        if (!tkz.peek(TokenType.AND)) {
            return first;
        }
        List<Expr> operands = new ArrayList<>();
        operands.add(first);
        int chain = 0;
        while (tkz.peek(TokenType.AND)) {
            checkChain(tkz, ++chain);
            Token opTok = tkz.consume();
            operands.add(parseEqualityExpr(tkz, depth, "after '" + opTok.lexeme() + "' operator"));
        }
        return operands.size() == 2
                ? new LogicalExpr(operands.get(0), LogicalExpr.Operator.AND, operands.get(1))
                : new LogicalChainExpr(LogicalExpr.Operator.AND, operands);
    }

    private static Expr parseEqualityExpr(PlanTokenizer tkz, int depth, String afterContext) throws SyntaxError {
        Expr first = parseRelationalExpr(tkz, depth, afterContext);
        if (!tkz.peek(TokenType.EQ) && !tkz.peek(TokenType.NEQ)) {
            return first;
        }
        List<CompareChainExpr.Step> steps = new ArrayList<>();
        int chain = 0;
        while (tkz.peek(TokenType.EQ) || tkz.peek(TokenType.NEQ)) {
            checkChain(tkz, ++chain);
            Token opTok = tkz.consume();
            if (tkz.peek(TokenType.ASSIGN)) {
                Token eqTok = tkz.peek();
                throw new SyntaxError(eqTok.line(), eqTok.column(),
                        "Unexpected '=' after '" + opTok.lexeme() + "' — HexScript uses '==' and '!=' for equality (not '===' or '!==').");
            }
            CompareExpr.Operator op = opTok.type() == TokenType.EQ
                    ? CompareExpr.Operator.EQ
                    : CompareExpr.Operator.NEQ;
            steps.add(new CompareChainExpr.Step(op, parseRelationalExpr(tkz, depth, "after '" + opTok.lexeme() + "' operator")));
        }
        return steps.size() == 1
                ? new CompareExpr(first, steps.get(0).op(), steps.get(0).right())
                : new CompareChainExpr(first, steps);
    }

    private static Expr parseRelationalExpr(PlanTokenizer tkz, int depth, String afterContext) throws SyntaxError {
        Expr first = parseAdditiveExpr(tkz, depth, afterContext);
        if (!tkz.peek(TokenType.LT) && !tkz.peek(TokenType.LTE)
                && !tkz.peek(TokenType.GT) && !tkz.peek(TokenType.GTE)) {
            return first;
        }
        List<CompareChainExpr.Step> steps = new ArrayList<>();
        int chain = 0;
        while (tkz.peek(TokenType.LT) || tkz.peek(TokenType.LTE)
                || tkz.peek(TokenType.GT) || tkz.peek(TokenType.GTE)) {
            checkChain(tkz, ++chain);
            Token opTok = tkz.consume();
            if (opTok.type() == TokenType.LT && tkz.peek(TokenType.GT)) {
                throw new SyntaxError(opTok.line(), opTok.column(),
                        "Unexpected '<>' — use '!=' for not-equal in HexScript.");
            }
            CompareExpr.Operator op = switch (opTok.type()) {
                case LT -> CompareExpr.Operator.LT;
                case LTE -> CompareExpr.Operator.LTE;
                case GT -> CompareExpr.Operator.GT;
                case GTE -> CompareExpr.Operator.GTE;
                default -> throw new IllegalStateException("Unexpected comparison operator");
            };
            steps.add(new CompareChainExpr.Step(op, parseAdditiveExpr(tkz, depth, "after '" + opTok.lexeme() + "' operator")));
        }
        return steps.size() == 1
                ? new CompareExpr(first, steps.get(0).op(), steps.get(0).right())
                : new CompareChainExpr(first, steps);
    }

    private static Expr parseAdditiveExpr(PlanTokenizer tkz, int depth, String afterContext) throws SyntaxError {
        Expr first = parseTerm(tkz, depth, afterContext);
        if (!tkz.peek(TokenType.PLUS) && !tkz.peek(TokenType.MINUS)) {
            return first;
        }
        List<BinaryChainExpr.Step> steps = new ArrayList<>();
        int chain = 0;
        while (tkz.peek(TokenType.PLUS) || tkz.peek(TokenType.MINUS)) {
            checkChain(tkz, ++chain);
            Token opTok = tkz.consume();
            BinaryExpr.Operator op = opTok.type() == TokenType.PLUS
                    ? BinaryExpr.Operator.ADD
                    : BinaryExpr.Operator.SUB;
            steps.add(new BinaryChainExpr.Step(op, parseTerm(tkz, depth, "after '" + opTok.lexeme() + "' operator")));
        }
        return steps.size() == 1
                ? new BinaryExpr(first, steps.get(0).op(), steps.get(0).right())
                : new BinaryChainExpr(first, steps);
    }

    private static Expr parseTerm(PlanTokenizer tkz, int depth, String afterContext) throws SyntaxError {
        Expr first = parseUnaryExpr(tkz, depth, afterContext);
        if (!tkz.peek(TokenType.STAR) && !tkz.peek(TokenType.SLASH) && !tkz.peek(TokenType.PERCENT)) {
            return first;
        }
        List<BinaryChainExpr.Step> steps = new ArrayList<>();
        int chain = 0;
        while (tkz.peek(TokenType.STAR) || tkz.peek(TokenType.SLASH) || tkz.peek(TokenType.PERCENT)) {
            checkChain(tkz, ++chain);
            Token opTok = tkz.consume();
            if (opTok.type() == TokenType.STAR && tkz.peek(TokenType.STAR)) {
                throw new SyntaxError(opTok.line(), opTok.column(),
                        "Unexpected '**' — use '^' for exponentiation in HexScript (example: 2 ^ 3).");
            }
            BinaryExpr.Operator op = switch (opTok.type()) {
                case STAR -> BinaryExpr.Operator.MUL;
                case SLASH -> BinaryExpr.Operator.DIV;
                case PERCENT -> BinaryExpr.Operator.MOD;
                default -> throw new IllegalStateException("Unexpected operator");
            };
            steps.add(new BinaryChainExpr.Step(op, parseUnaryExpr(tkz, depth, "after '" + opTok.lexeme() + "' operator")));
        }
        return steps.size() == 1
                ? new BinaryExpr(first, steps.get(0).op(), steps.get(0).right())
                : new BinaryChainExpr(first, steps);
    }

    private static Expr parseUnaryExpr(PlanTokenizer tkz, int depth, String afterContext) throws SyntaxError {
        checkDepth(tkz, depth);
        if (tkz.peek(TokenType.BANG)) {
            tkz.consume();
            return new UnaryNotExpr(parseUnaryExpr(tkz, depth + 1, "after '!'"));
        }
        if (tkz.peek(TokenType.MINUS)) {
            tkz.consume();
            return new UnaryMinusExpr(parseUnaryExpr(tkz, depth + 1, "after unary '-'"));
        }
        return parseFactor(tkz, depth, afterContext);
    }

    private static Expr parseFactor(PlanTokenizer tkz, int depth, String afterContext) throws SyntaxError {
        checkDepth(tkz, depth);
        Expr base = parsePrimary(tkz, depth, afterContext);
        if (tkz.peek(TokenType.CARET)) {
            tkz.consume();
            return new BinaryExpr(base, BinaryExpr.Operator.POW, parseUnaryExpr(tkz, depth + 1, "after '^' operator"));
        }
        return base;
    }

    private static Expr parsePrimary(PlanTokenizer tkz, int depth, String afterContext) throws SyntaxError {
        Token tok = tkz.peek();
        return switch (tok.type()) {
            case NUMBER -> {
                tkz.consume();
                try {
                    yield new NumberExpr(Integer.parseInt(tok.lexeme()));
                } catch (NumberFormatException e) {
                    throw new SyntaxError(tok.line(), tok.column(),
                            "Integer literal '" + tok.lexeme() + "' overflow — maximum allowed integer is 2,147,483,647.");
                }
            }
            case IDENTIFIER -> {
                Token next1 = tkz.peek(1);
                if ("not".equalsIgnoreCase(tok.lexeme())
                        && next1.line() == tok.line()
                        && VALUE_START_TYPES.contains(next1.type())
                        && !(next1.type() == TokenType.IDENTIFIER && tkz.peek(2).type() == TokenType.ASSIGN)) {
                    throw new SyntaxError(tok.line(), tok.column(),
                            "Unexpected 'not' — use '!' for logical NOT in HexScript (example: !a or !(a > 0)).");
                }
                tkz.consume();
                yield new IdentifierExpr(tok.lexeme());
            }
            case LPAREN -> {
                tkz.consume();
                Expr inner = parseExpr(tkz, depth + 1, "inside '(...)'");
                expect(tkz, TokenType.RPAREN, "Expected ')' to close expression");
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
                    Expr dirExpr = parseExpr(tkz, depth + 1, "inside 'nearby(...)'");
                    expect(tkz, TokenType.RPAREN, "Expected ')' after nearby direction expression (1–6)");
                    yield InfoExpr.nearby(dirExpr);
                }
                yield InfoExpr.nearby(parseDirection(tkz));
            }
            case CANMOVE -> {
                tkz.consume();
                if (tkz.peek(TokenType.LPAREN)) {
                    tkz.consume();
                    Expr dirExpr = parseExpr(tkz, depth + 1, "inside 'canmove(...)'");
                    expect(tkz, TokenType.RPAREN, "Expected ')' after canmove direction expression (1–6)");
                    yield InfoExpr.canMove(dirExpr);
                }
                yield InfoExpr.canMove(parseDirection(tkz));
            }
            case MIN, MAX -> {
                Token fn = tkz.consume();
                expect(tkz, TokenType.LPAREN, "Expected '(' after '" + fn.lexeme() + "'");
                Expr first = parseExpr(tkz, depth + 1, "inside '" + fn.lexeme() + "(a, b)'");
                expect(tkz, TokenType.COMMA, "Expected ',' and a second argument in '" + fn.lexeme() + "(a, b)'");
                Expr second = parseExpr(tkz, depth + 1, "after ',' in '" + fn.lexeme() + "(a, b)'");
                expect(tkz, TokenType.RPAREN, "Expected ')' after arguments of '" + fn.lexeme() + "(a, b)'");
                yield new MathFuncExpr(
                        fn.type() == TokenType.MIN ? MathFuncExpr.Func.MIN : MathFuncExpr.Func.MAX,
                        first,
                        second
                );
            }
            case ABS -> {
                tkz.consume();
                expect(tkz, TokenType.LPAREN, "Expected '(' after 'abs'");
                Expr arg = parseExpr(tkz, depth + 1, "inside 'abs(x)'");
                if (tkz.peek(TokenType.COMMA)) {
                    Token commaTok = tkz.peek();
                    throw new SyntaxError(commaTok.line(), commaTok.column(),
                            "'abs(x)' takes only 1 argument — expected ')', found ','.");
                }
                expect(tkz, TokenType.RPAREN, "Expected ')' after 'abs(x)' argument");
                yield new MathFuncExpr(MathFuncExpr.Func.ABS, arg, null);
            }
            case EOF -> throw new SyntaxError(tok.line(), tok.column(),
                    afterContext != null
                            ? "Expected a number, variable, or expression " + afterContext + ", found end of script."
                            : "Expected an expression (number, variable, or radar sensor), found end of script.");
            case PLUS -> throw new SyntaxError(tok.line(), tok.column(),
                    afterContext != null
                            ? "Expected a number or variable " + afterContext + ", found '+' (two operators in a row, or unsupported unary '+')."
                            : "Unexpected '+' in expression — unary '+' is not supported; write the value directly (e.g. '1').");
            case RPAREN -> {
                if ("inside 'if (...)' condition".equals(afterContext)) {
                    throw new SyntaxError(tok.line(), tok.column(),
                            "Condition inside 'if (...)' cannot be empty — expected an expression (example: if (budget > 50) then ...).");
                }
                if ("inside 'while (...)' condition".equals(afterContext)) {
                    throw new SyntaxError(tok.line(), tok.column(),
                            "Condition inside 'while (...)' cannot be empty — expected an expression (example: while (deposit > 0) { ... }).");
                }
                if ("inside '(...)'".equals(afterContext)) {
                    throw new SyntaxError(tok.line(), tok.column(),
                            "Empty parentheses '()' — expected a number, variable, or expression inside '(...)'.");
                }
                throw new SyntaxError(tok.line(), tok.column(),
                        afterContext != null
                                ? "Expected a number, variable, or expression " + afterContext + " before ')'."
                                : "Expected an expression before ')' (empty parentheses or missing operand).");
            }
            case RBRACE -> throw new SyntaxError(tok.line(), tok.column(),
                    afterContext != null
                            ? "Expected a number, variable, or expression " + afterContext + " before '}'."
                            : "Expected an expression before '}'.");
            case UP, UP_RIGHT, DOWN_RIGHT, DOWN, DOWN_LEFT, UP_LEFT -> throw new SyntaxError(tok.line(), tok.column(),
                    "Direction '" + tok.lexeme() + "' cannot be used as a standalone value — use direction codes 1–6 or pass it to move/shoot/nearby/canmove.");
            case IF, THEN, ELSE, WHILE, DONE, RELOCATE, MOVE, INVEST, COLLECT, SHOOT, LOG -> throw new SyntaxError(tok.line(), tok.column(),
                    afterContext != null
                            ? "Expected a number, variable, or expression " + afterContext + ", found statement keyword '" + tok.lexeme() + "'."
                            : "'" + tok.lexeme() + "' is a statement keyword and cannot be used inside an expression.");
            default -> {
                if (OPERATOR_TOKEN_TYPES.contains(tok.type())) {
                    throw new SyntaxError(tok.line(), tok.column(),
                            afterContext != null
                                    ? "Expected a number or variable " + afterContext + ", found operator '" + tok.lexeme() + "' (two operators in a row)."
                                    : "Unexpected operator '" + tok.lexeme() + "' in expression — missing value before '" + tok.lexeme() + "'.");
                }
                throw new SyntaxError(tok.line(), tok.column(),
                        afterContext != null
                                ? "Expected a number, variable, or expression " + afterContext + ", found " + formatToken(tok) + "."
                                : "Expected an expression, found " + formatToken(tok) + ".");
            }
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
            if (expected == TokenType.RPAREN) {
                if (tok.type() == TokenType.ASSIGN) {
                    Token next = tkz.peek(1);
                    if (next.type() == TokenType.GT) {
                        throw new SyntaxError(tok.line(), tok.column(),
                                "Unexpected '=>' — use '>=' for greater-than-or-equal.");
                    }
                    if (next.type() == TokenType.LT) {
                        throw new SyntaxError(tok.line(), tok.column(),
                                "Unexpected '=<' — use '<=' for less-than-or-equal.");
                    }
                    throw new SyntaxError(tok.line(), tok.column(),
                            "Unexpected '=' inside condition or expression — use '==' to compare values.");
                }
                if (tok.type() == TokenType.IDENTIFIER) {
                    String lower = tok.lexeme().toLowerCase(Locale.ROOT);
                    if ("and".equals(lower)) {
                        throw new SyntaxError(tok.line(), tok.column(),
                                "Unexpected 'and' — use '&&' for logical AND in HexScript.");
                    }
                    if ("or".equals(lower)) {
                        throw new SyntaxError(tok.line(), tok.column(),
                                "Unexpected 'or' — use '||' for logical OR in HexScript.");
                    }
                    if ("not".equals(lower)) {
                        throw new SyntaxError(tok.line(), tok.column(),
                                "Unexpected 'not' — use '!' for logical NOT in HexScript.");
                    }
                }
                if (VALUE_START_TYPES.contains(tok.type())) {
                    throw new SyntaxError(tok.line(), tok.column(),
                            "Expected ')' or an operator (+, -, *, /, %, ^, ==, !=, <, >, &&, ||) before '" + tok.lexeme() + "' — did you forget an operator or closing ')'?");
                }
            }
            if (expected == TokenType.COMMA && VALUE_START_TYPES.contains(tok.type())) {
                throw new SyntaxError(tok.line(), tok.column(),
                        "Expected ',' between arguments or an operator (+, -, *, /, %) before '" + tok.lexeme() + "'.");
            }
            throw new SyntaxError(tok.line(), tok.column(),
                    message + ", found " + formatToken(tok) + ".");
        }
        return tkz.consume();
    }

    private static String formatToken(Token tok) {
        return tok.type() == TokenType.EOF ? "end of script" : "'" + tok.lexeme() + "'";
    }

    private static String suggestClosestKeyword(String input, List<String> candidates) {
        String lower = input.toLowerCase(Locale.ROOT);
        for (String candidate : candidates) {
            if (candidate.equals(lower)) {
                return candidate;
            }
        }
        int maxDist = lower.length() <= 2 ? 1 : 2;
        String best = null;
        int bestDist = maxDist + 1;
        for (String candidate : candidates) {
            int dist = levenshteinDistance(lower, candidate);
            if (dist < bestDist) {
                bestDist = dist;
                best = candidate;
            }
        }
        return best;
    }

    private static int levenshteinDistance(String a, String b) {
        int m = a.length();
        int n = b.length();
        int[] dp = new int[n + 1];
        for (int j = 0; j <= n; j++) {
            dp[j] = j;
        }
        for (int i = 1; i <= m; i++) {
            int prev = dp[0];
            dp[0] = i;
            for (int j = 1; j <= n; j++) {
                int temp = dp[j];
                if (a.charAt(i - 1) == b.charAt(j - 1)) {
                    dp[j] = prev;
                } else {
                    dp[j] = 1 + Math.min(prev, Math.min(dp[j], dp[j - 1]));
                }
                prev = temp;
            }
        }
        return dp[n];
    }
}
