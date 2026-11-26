package com.hexscript.lang;

public class LexicalError extends RuntimeException {
    private final int line;
    private final int column;

    public LexicalError(int line, int column, String message) {
        super(message);
        this.line = line;
        this.column = column;
    }

    public int line() {
        return line;
    }

    public int column() {
        return column;
    }
}
