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
    private static final Map<BotDifficulty, Map<BotPersonality, String>> PERSONALITY_SOURCES =
            new EnumMap<>(BotDifficulty.class);
    private static final Map<BotDifficulty, Map<BotPersonality, PlanProgram>> PERSONALITY_PROGRAMS =
            new EnumMap<>(BotDifficulty.class);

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
            Map<BotPersonality, String> srcByPers = new EnumMap<>(BotPersonality.class);
            Map<BotPersonality, PlanProgram> progByPers = new EnumMap<>(BotPersonality.class);
            for (BotPersonality personality : BotPersonality.values()) {
                String src = buildPersonalitySource(difficulty, personality);
                srcByPers.put(personality, src);
                progByPers.put(personality, compileOrFail(difficulty.name() + "_" + personality.name(), src));
            }
            PERSONALITY_SOURCES.put(difficulty, srcByPers);
            PERSONALITY_PROGRAMS.put(difficulty, progByPers);
        }
    }

    private BotPlanLibrary() {
    }

    public static String planSource(BotDifficulty difficulty) {
        return planSource(difficulty, BotPersonality.BALANCED);
    }

    public static PlanProgram planProgram(BotDifficulty difficulty) {
        return planProgram(difficulty, BotPersonality.BALANCED);
    }

    public static String planSource(BotDifficulty difficulty, BotPersonality personality) {
        Objects.requireNonNull(difficulty, "difficulty must not be null");
        BotPersonality resolved = personality != null ? personality : BotPersonality.BALANCED;
        return PERSONALITY_SOURCES.get(difficulty).get(resolved);
    }

    public static PlanProgram planProgram(BotDifficulty difficulty, BotPersonality personality) {
        Objects.requireNonNull(difficulty, "difficulty must not be null");
        BotPersonality resolved = personality != null ? personality : BotPersonality.BALANCED;
        return PERSONALITY_PROGRAMS.get(difficulty).get(resolved);
    }

    private static String buildPersonalitySource(BotDifficulty difficulty, BotPersonality personality) {
        if (personality == BotPersonality.BALANCED) {
            return SOURCES.get(difficulty);
        }
        int maxSteps = switch (difficulty) {
            case EASY -> 2;
            case NORMAL -> 4;
            case HARD -> 6;
            case EXPERT -> 8;
        };
        return switch (personality) {
            case RUSHER -> """
                    steps = 0
                    while (steps < %d) {
                      if (owner == 1 && budget < 45 && deposit >= 40 && (currow != centerrow || curcol != centercol)) then collect min(deposit - 10, 60)
                      else if (owner == 1 && budget < 30 && deposit >= 120) then collect min(deposit / 3, 50)
                      if (deposit < maxdeposit / 4 && budget >= 25) then invest min(budget / 3, 40)
                      opp = opponent
                      if (opp > 19) then {
                        d = opp %% 10
                        if (canmove(d)) then move(d)
                      } else if (opp > 0) then {
                        d = opp %% 10
                        digits = nearby(d) %% 100
                        if (digits > 6) then { digits = 6 }
                        dmg = min(budget - 1, (10 ^ digits) * 2 + 20)
                        if (dmg > 0) then shoot(d, dmg)
                      } else {
                        d = random %% 6 + 1
                        if (canmove(d)) then move(d)
                      }
                      steps = steps + 1
                    }
                    if (turn >= 5 && ownedcount >= 3 && owner == 1 && (currow != centerrow || curcol != centercol) && budget >= 120) then relocate
                    done
                    """.formatted(maxSteps);
            case ECONOMIST -> """
                    steps = 0
                    while (steps < %d) {
                      if (owner == 1 && budget < 80 && deposit >= 90 && (currow != centerrow || curcol != centercol)) then collect min(deposit / 2, 100)
                      else if (owner == 1 && budget < 40 && deposit >= 150) then collect min(deposit / 4, 60)
                      if (terrain == 1 && deposit < maxdeposit && budget >= 40) then invest min(budget / 2, 120)
                      else if (deposit < 120 && budget >= 30) then invest min(budget / 3, 60)
                      d = random %% 6 + 1
                      if (canmove(d)) then {
                        move(d)
                        if (owner == 0 && budget >= 30) then invest min(budget / 3, 50)
                      }
                      opp = opponent
                      if (opp > 0 && opp < 20) then {
                        od = opp %% 10
                        if (budget >= 40) then shoot(od, min(budget - 1, 35))
                      }
                      steps = steps + 1
                    }
                    done
                    """.formatted(maxSteps);
            case FORTRESS -> """
                    if (owner == 1 && budget < 60 && deposit >= 80 && (currow != centerrow || curcol != centercol)) then collect min(deposit / 2, 80)
                    else if (owner == 1 && budget < 35 && deposit >= 160) then collect min(deposit / 4, 50)
                    if (centerdeposit < maxdeposit && budget >= 50) then invest min(budget / 2, 100)
                    steps = 0
                    while (steps < %d) {
                      if (owner == 1 && budget < 50 && deposit >= 60 && (currow != centerrow || curcol != centercol)) then collect min(deposit - 20, 60)
                      d = random %% 6 + 1
                      if (canmove(d)) then {
                        move(d)
                        if ((terrain == 3 || terrain == 4 || owner == 0) && budget >= 30) then invest min(budget / 3, 60)
                      }
                      opp = opponent
                      if (opp > 0 && opp < 20 && budget >= 50) then shoot(opp %% 10, min(budget - 1, 45))
                      steps = steps + 1
                    }
                    done
                    """.formatted(maxSteps);
            case HUNTER -> """
                    steps = 0
                    while (steps < %d) {
                      if (owner == 1 && budget < 60 && deposit >= 50 && (currow != centerrow || curcol != centercol)) then collect min(deposit - 10, 80)
                      else if (owner == 1 && budget < 35 && deposit >= 140) then collect min(deposit / 3, 60)
                      opp = opponent
                      if (opp > 19) then {
                        d = opp %% 10
                        if (canmove(d)) then move(d)
                        if (owner == 0 && budget >= 30) then invest min(budget / 4, 40)
                      } else if (opp > 0) then {
                        d = opp %% 10
                        digits = nearby(d) %% 100
                        if (digits > 6) then { digits = 6 }
                        dmg = min(budget - 1, (10 ^ digits) * 3 + 30)
                        if (dmg > 0) then shoot(d, dmg)
                      } else {
                        d = random %% 6 + 1
                        if (canmove(d)) then move(d)
                      }
                      steps = steps + 1
                    }
                    if (turn >= 4 && owner == 1 && (currow != centerrow || curcol != centercol) && budget >= 150) then relocate
                    done
                    """.formatted(maxSteps);
            case BALANCED -> SOURCES.get(difficulty);
        };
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
            sb.append("  if (digits > 6) then { digits = 6 }\n");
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
