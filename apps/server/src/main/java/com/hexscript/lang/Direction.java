package com.hexscript.lang;

import java.util.Arrays;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Six hexagonal grid directions and their numeric encoding (1..6).
 */
public enum Direction {
    UP(1, "up"),
    UP_RIGHT(2, "upright"),
    DOWN_RIGHT(3, "downright"),
    DOWN(4, "down"),
    DOWN_LEFT(5, "downleft"),
    UP_LEFT(6, "upleft");

    private static final Map<String, Direction> BY_KEYWORD = Arrays.stream(values())
            .collect(Collectors.toUnmodifiableMap(Direction::keyword, Function.identity()));

    private final int code;
    private final String keyword;

    Direction(int code, String keyword) {
        this.code = code;
        this.keyword = keyword;
    }

    public int code() {
        return code;
    }

    public String keyword() {
        return keyword;
    }

    public static Optional<Direction> fromKeyword(String keyword) {
        if (keyword == null) {
            return Optional.empty();
        }
        return Optional.ofNullable(BY_KEYWORD.get(keyword));
    }

    public static Optional<Direction> fromCode(int code) {
        return switch (code) {
            case 1 -> Optional.of(UP);
            case 2 -> Optional.of(UP_RIGHT);
            case 3 -> Optional.of(DOWN_RIGHT);
            case 4 -> Optional.of(DOWN);
            case 5 -> Optional.of(DOWN_LEFT);
            case 6 -> Optional.of(UP_LEFT);
            default -> Optional.empty();
        };
    }
}
