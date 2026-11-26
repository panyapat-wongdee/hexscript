package com.hexscript.lang;

public class ExecutionLimitException extends RuntimeException {
    private final int maxSteps;

    public ExecutionLimitException(int maxSteps) {
        super("Execution exceeded step limit of " + maxSteps);
        this.maxSteps = maxSteps;
    }

    public int maxSteps() {
        return maxSteps;
    }
}
