package com.hexscript.lang;

public class EvalError extends RuntimeException {
    public EvalError(String message) {
        super(message);
    }

    public EvalError(String message, Throwable cause) {
        super(message, cause);
    }
}
