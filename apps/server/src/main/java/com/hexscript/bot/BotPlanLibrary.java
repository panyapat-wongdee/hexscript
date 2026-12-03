package com.hexscript.bot;

import com.hexscript.lang.PlanParser;
import com.hexscript.lang.PlanProgram;
import com.hexscript.lang.SyntaxError;

import java.util.EnumMap;
import java.util.Map;
import java.util.Objects;

/**
 * Pre-compiled library of valid HexScript construction plans per {@link BotDifficulty}.
 */
public final class BotPlanLibrary {

    private static final String FALLBACK_PLAN_SOURCE = "done";
    private static final PlanProgram FALLBACK_PLAN_PROGRAM = compileOrFail("FALLBACK", FALLBACK_PLAN_SOURCE);

    private static final String[] CLOCKWISE_DIRS = {"up", "upright", "downright", "down", "downleft", "upleft"};

    private static final String MOVE_TOWARD_OPP_BLOCK = safeMoveSwitch(
            "d = opp % 10",
            new String[]{"upleft", "downleft", "down", "downright", "upright", "up"},
            new int[]{5, 4, 3, 2, 1}
    );

    private static final String RANDOM_MOVE_BLOCK = safeMoveSwitch(
            "dir = random % 6",
            new String[]{"upleft", "downleft", "down", "downright", "upright", "up"},
            new int[]{4, 3, 2, 1, 0}
    );

    private static final Map<BotDifficulty, String> SOURCES = new EnumMap<>(BotDifficulty.class);
    private static final Map<BotDifficulty, PlanProgram> PROGRAMS = new EnumMap<>(BotDifficulty.class);

    static {
        SOURCES.put(BotDifficulty.EASY, """
                # Easy bot: fortifies city deposits, expands gently, and pursues spotted threats
                steps = 0
                while (steps < 4) {
                  steps = steps + 1
                  if (budget >= 30) then {
                    if (deposit < 500) then {
                      if (budget >= 100) then invest 80 else {}
                    } else if (deposit >= 700) then collect (deposit / 5) else {}
                    opp = opponent
                    if (opp > 0) then {
                      if (opp / 10 > 1) then {
                        if (budget >= 400) then {
                %s
                        } else done
                      } else {
                %s
                      }
                    } else {
                      if (budget >= 300) then {
                %s
                        if (deposit < 50) then invest 40 else {}
                      } else done
                    }
                  } else done
                }
                done
                """.formatted(
                indent(MOVE_TOWARD_OPP_BLOCK, 10),
                indent(shootAdjacentBlock("if (budget >= 20) then shoot %s (budget / 3) else done"), 8),
                indent(RANDOM_MOVE_BLOCK, 8)
        ));

        SOURCES.put(BotDifficulty.NORMAL, """
                # Normal bot: sustains center economy, relocates forward on large maps, and strikes adjacent enemies
                steps = 0
                while (steps < 4) {
                  steps = steps + 1
                  if (budget >= 20) then {
                    if (deposit >= 300) then collect (deposit / 4) else {
                      if (deposit < 200) then {
                        if (budget >= 80) then invest 40 else {}
                      } else {}
                    }
                    opp = opponent
                    if (opp / 10 > 1) then {
                %s
                      if (steps == 4 && budget >= 800 && (currow != centerrow || curcol != centercol)) then {
                        if (deposit < 50) then invest 50 else {}
                        if (deposit > 0) then relocate else {}
                      } else {}
                    } else if (opp > 0) then {
                %s
                    } else {
                %s
                      if (steps == 4 && budget >= 1200 && (currow != centerrow || curcol != centercol)) then {
                        if (deposit < 50) then invest 50 else {}
                        if (deposit > 0) then relocate else {}
                      } else {}
                    }
                  } else done
                }
                done
                """.formatted(
                indent(MOVE_TOWARD_OPP_BLOCK, 6),
                indent(shootAdjacentBlock("if (budget >= 20) then shoot %s (budget / 2) else done"), 6),
                indent(RANDOM_MOVE_BLOCK, 6)
        ));

        SOURCES.put(BotDifficulty.HARD, """
                # Hard bot: harvests surplus deposits, relocates forward bases, and pursues opponents relentlessly
                steps = 0
                while (steps < 6) {
                  steps = steps + 1
                  if (budget >= 15) then {
                    if (deposit >= 140) then collect (deposit / 3) else {}
                    opp = opponent
                    if (opp / 10 > 1) then {
                %s
                      if (steps == 5 && budget >= 600 && (currow != centerrow || curcol != centercol)) then {
                        if (deposit < 50) then invest 50 else {}
                        if (deposit > 0) then relocate else {}
                      } else {}
                    } else if (opp > 0) then {
                %s
                    } else {
                      if (budget >= 200) then {
                        if (deposit < 100) then invest 20 else {}
                      } else {}
                %s
                      if (steps == 5 && budget >= 1000 && (currow != centerrow || curcol != centercol)) then {
                        if (deposit < 50) then invest 50 else {}
                        if (deposit > 0) then relocate else {}
                      } else {}
                    }
                  } else done
                }
                done
                """.formatted(
                indent(MOVE_TOWARD_OPP_BLOCK, 6),
                indent(shootAdjacentBlock("if (budget >= 20) then shoot %s (budget / 2) else done"), 6),
                indent(RANDOM_MOVE_BLOCK, 6)
        ));

        SOURCES.put(BotDifficulty.EXPERT, """
                # Expert bot: efficient economy, forward relocation, and lethal tactical pursuit
                steps = 0
                while (steps < 8) {
                  steps = steps + 1
                  if (budget >= 20) then {
                    if (budget < 300) then {
                      if (deposit >= 90) then collect (deposit / 3) else {}
                    } else if (deposit >= 260) then collect (deposit / 4) else {}
                    opp = opponent
                    if (opp / 10 > 1) then {
                %s
                      if (steps == 6 && budget >= 600 && (currow != centerrow || curcol != centercol)) then {
                        if (deposit < 50) then invest 50 else {}
                        if (deposit > 0) then relocate else {}
                      } else {}
                    } else if (opp > 0) then {
                %s
                    } else {
                      if (budget >= 160) then {
                        if (deposit < 160) then invest 60 else {}
                      } else {}
                %s
                      if (steps == 6 && budget >= 900 && (currow != centerrow || curcol != centercol)) then {
                        if (deposit < 50) then invest 50 else {}
                        if (deposit > 0) then relocate else {}
                      } else {}
                    }
                  } else done
                }
                done
                """.formatted(
                indent(MOVE_TOWARD_OPP_BLOCK, 6),
                indent(shootAdjacentBlock("if (budget >= 20) then shoot %s (budget / 2) else done"), 6),
                indent(RANDOM_MOVE_BLOCK, 6)
        ));

        for (BotDifficulty difficulty : BotDifficulty.values()) {
            PROGRAMS.put(difficulty, compileOrFail(difficulty.name(), SOURCES.get(difficulty)));
        }
    }

    private BotPlanLibrary() {
    }

    public static String planSource(BotDifficulty difficulty) {
        Objects.requireNonNull(difficulty, "difficulty must not be null");
        return SOURCES.get(difficulty);
    }

    public static PlanProgram planProgram(BotDifficulty difficulty) {
        Objects.requireNonNull(difficulty, "difficulty must not be null");
        return PROGRAMS.get(difficulty);
    }

    public static String fallbackPlanSource() {
        return FALLBACK_PLAN_SOURCE;
    }

    public static PlanProgram fallbackPlanProgram() {
        return FALLBACK_PLAN_PROGRAM;
    }

    private static String safeMoveSwitch(String headerLine, String[] dirs, int[] thresholds) {
        String varName = headerLine.split("=")[0].trim();
        StringBuilder sb = new StringBuilder(headerLine).append('\n');
        for (int i = 0; i < dirs.length; i++) {
            String dir = dirs[i];
            int ringIdx = -1;
            for (int k = 0; k < CLOCKWISE_DIRS.length; k++) {
                if (CLOCKWISE_DIRS[k].equals(dir)) {
                    ringIdx = k;
                    break;
                }
            }
            String leftDir = CLOCKWISE_DIRS[(ringIdx + 5) % CLOCKWISE_DIRS.length];
            String rightDir = CLOCKWISE_DIRS[(ringIdx + 1) % CLOCKWISE_DIRS.length];

            if (i == 0) {
                sb.append("if (").append(varName).append(" == ").append(thresholds[i] + 1).append(") then {\n");
            } else if (i < thresholds.length) {
                sb.append("} else if (").append(varName).append(" == ").append(thresholds[i] + 1).append(") then {\n");
            } else {
                sb.append("} else {\n");
            }
            sb.append("  if (canmove ").append(dir).append(") then move ").append(dir)
                    .append(" else if (canmove ").append(leftDir).append(") then move ").append(leftDir)
                    .append(" else if (canmove ").append(rightDir).append(") then move ").append(rightDir)
                    .append(" else {}\n");
        }
        sb.append('}');
        return sb.toString();
    }

    private static String shootAdjacentBlock(String fallbackTemplate) {
        String[] dirs = {"upleft", "downleft", "down", "downright", "upright", "up"};
        int[] thresholds = {5, 4, 3, 2, 1};
        StringBuilder sb = new StringBuilder("d = opp % 10\n");
        for (int i = 0; i < dirs.length; i++) {
            String dir = dirs[i];
            String fallback = fallbackTemplate.contains("%s")
                    ? fallbackTemplate.formatted(dir)
                    : fallbackTemplate;
            if (i == 0) {
                sb.append("if (d == ").append(thresholds[i] + 1).append(") then {\n");
            } else if (i < thresholds.length) {
                sb.append("} else if (d == ").append(thresholds[i] + 1).append(") then {\n");
            } else {
                sb.append("} else {\n");
            }
            sb.append("  digits = nearby ").append(dir).append(" % 100\n");
            sb.append("  rawDmg = (10 ^ digits) * 3\n");
            sb.append("  dmg = min(budget - 100, rawDmg)\n");
            sb.append("  if (dmg > 0) then shoot ").append(dir).append(" dmg else ").append(fallback).append('\n');
        }
        sb.append('}');
        return sb.toString();
    }

    private static String indent(String block, int spaces) {
        String pad = " ".repeat(spaces);
        return block.lines()
                .map(line -> pad + line)
                .reduce((a, b) -> a + "\n" + b)
                .orElse("");
    }

    private static PlanProgram compileOrFail(String label, String source) {
        try {
            return PlanParser.parse(source);
        } catch (SyntaxError e) {
            throw new IllegalStateException("Built-in plan '" + label + "' failed to parse: " + e.getMessage(), e);
        }
    }
}
