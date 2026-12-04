package com.hexscript.lang;

import com.hexscript.engine.GameContext;
import com.hexscript.lang.ast.ActionStmt;
import com.hexscript.lang.ast.AssignStmt;
import com.hexscript.lang.ast.BlockStmt;
import com.hexscript.lang.ast.IfStmt;
import com.hexscript.lang.ast.LogStmt;
import com.hexscript.lang.ast.Statement;
import com.hexscript.lang.ast.WhileStmt;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;

/**
 * Lazy step-by-step construction plan interpreter using an explicit frame stack and per-turn step bound.
 */
public final class PlanExecutor {

    private static final int MAX_WHILE_ITERATIONS = 10_000;
    private static final long MAX_TOTAL_TURN_STATEMENTS_CEILING = 250_000L;
    private static final int MAX_SENSOR_EVALS_PER_ACTION = 50_000;
    private static final long MAX_TOTAL_TURN_SENSOR_EVALS = 250_000L;
    private static final int MAX_EXPR_EVALS_PER_ACTION = 500_000;
    private static final long MAX_TOTAL_TURN_EXPR_EVALS = 2_500_000L;

    private sealed interface Frame permits BlockFrame, WhileFrame {
    }

    private static final class BlockFrame implements Frame {
        final List<Statement> statements;
        int index;

        BlockFrame(List<Statement> statements) {
            this.statements = statements;
        }
    }

    private static final class WhileFrame implements Frame {
        final WhileStmt stmt;
        int iterations;

        WhileFrame(WhileStmt stmt) {
            this.stmt = stmt;
        }
    }

    private final Map<String, Integer> variables;
    private final GameContext ctx;
    private final int maxStepsPerTurn;
    private final long maxTurnStatements;
    private final Deque<Frame> stack = new ArrayDeque<>();

    private long totalStatementsThisTurn;
    private int sensorEvalsThisAction;
    private long totalSensorEvalsThisTurn;
    private int exprEvalsThisAction;
    private long totalExprEvalsThisTurn;
    private boolean finished;
    private boolean stepLimitReached;
    private String runtimeError;
    private int currentLine = 0;

    public PlanExecutor(PlanProgram program, Map<String, Integer> variables, GameContext ctx, int maxStepsPerTurn) {
        Objects.requireNonNull(program, "program must not be null");
        this.variables = Objects.requireNonNull(variables, "variables must not be null");
        this.ctx = new MeteredGameContext(Objects.requireNonNull(ctx, "ctx must not be null"));
        if (maxStepsPerTurn <= 0) {
            throw new IllegalArgumentException("maxStepsPerTurn must be positive");
        }
        this.maxStepsPerTurn = maxStepsPerTurn;
        this.maxTurnStatements = Math.max(
                maxStepsPerTurn,
                Math.min(MAX_TOTAL_TURN_STATEMENTS_CEILING, (long) maxStepsPerTurn * 5L)
        );
        if (!program.statements().isEmpty()) {
            stack.push(new BlockFrame(program.statements()));
        } else {
            this.finished = true;
        }
    }

    /**
     * Advances execution lazily until the next {@link PlanAction} is produced, the program ends,
     * the per-turn step bound is reached, or a runtime evaluation error occurs.
     */
    public Optional<PlanAction> nextAction() {
        if (finished) {
            this.currentLine = 0;
            return Optional.empty();
        }
        int stepsEvaluatedThisTurn = 0;
        sensorEvalsThisAction = 0;
        exprEvalsThisAction = 0;
        try {
            while (!stack.isEmpty()) {
                Frame top = stack.peek();
                if (top instanceof BlockFrame block) {
                    if (block.index >= block.statements.size()) {
                        stack.pop();
                        continue;
                    }
                    Statement stmt = block.statements.get(block.index++);
                    if (stmt instanceof BlockStmt nested) {
                        if (!nested.statements().isEmpty()) {
                            stack.push(new BlockFrame(nested.statements()));
                        } else {
                            if (stepsEvaluatedThisTurn >= maxStepsPerTurn || totalStatementsThisTurn >= maxTurnStatements) {
                                return finishAtStepLimit();
                            }
                            stepsEvaluatedThisTurn++;
                            totalStatementsThisTurn++;
                        }
                        continue;
                    }
                    if (stmt instanceof WhileStmt whileStmt) {
                        stack.push(new WhileFrame(whileStmt));
                        continue;
                    }
                    if (stepsEvaluatedThisTurn >= maxStepsPerTurn || totalStatementsThisTurn >= maxTurnStatements) {
                        return finishAtStepLimit();
                    }
                    stepsEvaluatedThisTurn++;
                    totalStatementsThisTurn++;
                    this.currentLine = stmt.line();
                    if (stmt instanceof AssignStmt assign) {
                        assign.execute(variables, ctx);
                    } else if (stmt instanceof ActionStmt action) {
                        Optional<PlanAction> resolvedOpt = action.evaluateOptional(variables, ctx);
                        if (resolvedOpt.isPresent()) {
                            PlanAction resolved = resolvedOpt.get();
                            if (resolved.type() == PlanAction.Type.DONE) {
                                finished = true;
                                stack.clear();
                            }
                            return Optional.of(resolved);
                        }
                    } else if (stmt instanceof LogStmt logStmt) {
                        ctx.log(logStmt.valueExpr().eval(variables, ctx), logStmt.line());
                    } else if (stmt instanceof IfStmt ifStmt) {
                        int cond = ifStmt.condition().eval(variables, ctx);
                        Statement branch = cond > 0 ? ifStmt.thenBranch() : ifStmt.elseBranch();
                        if (branch != null) {
                            pushStatement(branch);
                        }
                    }
                } else if (top instanceof WhileFrame wf) {
                    if (wf.iterations >= MAX_WHILE_ITERATIONS) {
                        stack.pop();
                        continue;
                    }
                    if (stepsEvaluatedThisTurn >= maxStepsPerTurn || totalStatementsThisTurn >= maxTurnStatements) {
                        return finishAtStepLimit();
                    }
                    stepsEvaluatedThisTurn++;
                    totalStatementsThisTurn++;
                    this.currentLine = wf.stmt.line();
                    if (wf.stmt.condition().eval(variables, ctx) > 0) {
                        wf.iterations++;
                        pushStatement(wf.stmt.body());
                    } else {
                        stack.pop();
                    }
                }
            }
            finished = true;
            currentLine = 0;
            return Optional.empty();
        } catch (ArithmeticException | EvalError ex) {
            int errLine = this.currentLine;
            String message = ex.getMessage();
            String baseMessage = (message == null || message.isBlank())
                    ? ex.getClass().getSimpleName()
                    : message;
            this.runtimeError = errLine > 0 ? "Line " + errLine + ": " + baseMessage : baseMessage;
            this.finished = true;
            this.currentLine = 0;
            this.stack.clear();
            return Optional.empty();
        } catch (StackOverflowError err) {
            int errLine = this.currentLine;
            String baseMessage = "Expression evaluation stack limit exceeded";
            this.runtimeError = errLine > 0 ? "Line " + errLine + ": " + baseMessage : baseMessage;
            this.finished = true;
            this.currentLine = 0;
            this.stack.clear();
            return Optional.empty();
        }
    }

    private Optional<PlanAction> finishAtStepLimit() {
        this.stepLimitReached = true;
        this.finished = true;
        this.currentLine = 0;
        this.stack.clear();
        return Optional.of(PlanAction.done());
    }

    private void pushStatement(Statement stmt) {
        if (stmt instanceof BlockStmt block) {
            if (!block.statements().isEmpty()) {
                stack.push(new BlockFrame(block.statements()));
            }
        } else if (stmt != null) {
            stack.push(new BlockFrame(List.of(stmt)));
        }
    }

    public boolean isFinished() {
        return finished;
    }

    public boolean isStepLimitReached() {
        return stepLimitReached;
    }

    public Optional<String> runtimeError() {
        return Optional.ofNullable(runtimeError);
    }

    public int currentLine() {
        return currentLine;
    }

    private void recordSensorEval() {
        if (++sensorEvalsThisAction > MAX_SENSOR_EVALS_PER_ACTION) {
            throw new EvalError("Sensor evaluation limit exceeded (max " + MAX_SENSOR_EVALS_PER_ACTION + ")");
        }
        if (++totalSensorEvalsThisTurn > MAX_TOTAL_TURN_SENSOR_EVALS) {
            throw new EvalError("Sensor evaluation limit exceeded (max " + MAX_TOTAL_TURN_SENSOR_EVALS + " per turn)");
        }
    }

    private void recordExprEvalInternal() {
        if (++exprEvalsThisAction > MAX_EXPR_EVALS_PER_ACTION) {
            throw new EvalError("Expression evaluation limit exceeded (max " + MAX_EXPR_EVALS_PER_ACTION + ")");
        }
        if (++totalExprEvalsThisTurn > MAX_TOTAL_TURN_EXPR_EVALS) {
            throw new EvalError("Expression evaluation limit exceeded (max " + MAX_TOTAL_TURN_EXPR_EVALS + " per turn)");
        }
    }

    private final class MeteredGameContext implements GameContext {
        private final GameContext delegate;

        MeteredGameContext(GameContext delegate) {
            this.delegate = delegate;
        }

        @Override public int rows() { return delegate.rows(); }
        @Override public int cols() { return delegate.cols(); }
        @Override public int curRow() { return delegate.curRow(); }
        @Override public int curCol() { return delegate.curCol(); }
        @Override public int budget() { return delegate.budget(); }
        @Override public int deposit() { return delegate.deposit(); }
        @Override public int interest() { return delegate.interest(); }
        @Override public int maxDeposit() { return delegate.maxDeposit(); }
        @Override public int random() { recordSensorEval(); return delegate.random(); }
        @Override public int opponent() { recordSensorEval(); return delegate.opponent(); }
        @Override public int nearby(Direction direction) { recordSensorEval(); return delegate.nearby(direction); }
        @Override public int turn() { return delegate.turn(); }
        @Override public int centerRow() { return delegate.centerRow(); }
        @Override public int centerCol() { return delegate.centerCol(); }
        @Override public int canMove(Direction direction) { recordSensorEval(); return delegate.canMove(direction); }
        @Override public int terrainCode() { return delegate.terrainCode(); }
        @Override public int ownerCode() { return delegate.ownerCode(); }
        @Override public int centerDeposit() { return delegate.centerDeposit(); }
        @Override public int ownedCount() { recordSensorEval(); return delegate.ownedCount(); }
        @Override public void log(int value, int line) { delegate.log(value, line); }
        @Override public void recordExprEval() { recordExprEvalInternal(); }
    }
}
