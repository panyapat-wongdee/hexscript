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
                # Easy bot: modest fortification, gentle defense, slow 2-step expansion, no relocate
                steps = 0
                while (steps < 2) {
                  steps = steps + 1
                  if (budget >= 30) then {
                    if (deposit < 450 && budget >= 80) then invest 50
                    else if (owner == 1 && deposit >= 900) then collect (deposit / 5)
                    else {}
                    opp = opponent
                    if (opp > 0) then {
                      if (opp / 10 > 1) then {
                        if (budget >= 500) then {
                %s
                        } else done
                      } else {
                        d = opp %% 10
                        dmg = min(budget - 1, budget / 4)
                        if (dmg > 0) then shoot(d, dmg) else done
                      }
                    } else {
                      if (budget >= 350) then {
                %s
                        if (owner == 0 && deposit < 50 && budget >= 80) then invest 50 else {}
                      } else done
                    }
                  } else done
                }
                done
                """.formatted(
                indent(MOVE_TOWARD_OPP_BLOCK, 10),
                indent(RANDOM_MOVE_BLOCK, 8)
        ));

        SOURCES.put(BotDifficulty.NORMAL, """
                # Normal bot: steady fortification, surplus harvesting, capped adjacent strikes, no risky relocate
                steps = 0
                while (steps < 4) {
                  steps = steps + 1
                  if (budget >= 25) then {
                    if (owner == 1 && deposit >= 700) then collect (deposit / 4)
                    else if (deposit < 500 && budget >= 120) then invest 80
                    else {}
                    opp = opponent
                    if (opp / 10 > 1) then {
                %s
                    } else if (opp > 0) then {
                %s
                    } else {
                %s
                      if (owner == 0 && budget >= 160) then invest 80 else {}
                    }
                  } else done
                }
                done
                """.formatted(
                indent(MOVE_TOWARD_OPP_BLOCK, 6),
                indent(shootAdjacentBlock("opp", "(10 ^ digits) * 2", "budget / 2", "if (budget >= 20) then shoot(d, budget / 2) else done"), 6),
                indent(RANDOM_MOVE_BLOCK, 6)
        ));

        SOURCES.put(BotDifficulty.HARD, """
                # Hard bot: Gold Vein focus, center fortification, safe forward relocate, lethal adjacent strikes
                if (currow == centerrow && curcol == centercol && centerdeposit < 600 && budget >= 250) then invest min(200, 600 - centerdeposit) else {}
                steps = 0
                while (steps < 6) {
                  steps = steps + 1
                  if (budget >= 20) then {
                    if (owner == 1 && (currow != centerrow || curcol != centercol) && deposit >= 600) then collect (deposit / 3)
                    else if (owner == 1 && deposit >= 1200) then collect (deposit / 4)
                    else if (terrain == 1 && deposit < 1000 && budget >= 180) then invest 120
                    else {}
                    opp = opponent
                    if (opp > 0 && opp / 10 == 1) then {
                %s
                    } else if (opp / 10 > 1) then {
                %s
                      opp2 = opponent
                      if (turn >= 4 && steps == 4 && budget >= 600 && (currow != centerrow || curcol != centercol) && (opp2 == 0 || opp2 / 10 > 5)) then {
                        need = max(400, centerdeposit / 2) - deposit
                        if (need > 0 && budget >= need + 200) then invest need else {}
                        if (owner == 1 && deposit >= 400 && deposit >= centerdeposit / 2 && budget >= 120 && (opp2 == 0 || opp2 / 10 > 5)) then relocate else {}
                      } else if (terrain == 1 && deposit < 1000 && budget >= 180) then invest 120
                      else if (owner == 0 && steps <= 2 && budget >= 260) then invest 80
                      else {}
                    } else {
                %s
                      opp2 = opponent
                      if (turn >= 4 && steps == 4 && budget >= 600 && (currow != centerrow || curcol != centercol) && (opp2 == 0 || opp2 / 10 > 5)) then {
                        need = max(400, centerdeposit / 2) - deposit
                        if (need > 0 && budget >= need + 200) then invest need else {}
                        if (owner == 1 && deposit >= 400 && deposit >= centerdeposit / 2 && budget >= 120 && (opp2 == 0 || opp2 / 10 > 5)) then relocate else {}
                      } else if (terrain == 1 && deposit < 1000 && budget >= 180) then invest 120
                      else if (owner == 0 && steps <= 2 && budget >= 260) then invest 80
                      else {}
                    }
                  } else done
                }
                done
                """.formatted(
                indent(shootAdjacentBlock("opp", "(10 ^ digits) * 3", "budget - 60", "if (budget >= 20) then shoot(d, budget / 2) else done"), 6),
                indent(MOVE_TOWARD_OPP_BLOCK, 6),
                indent(RANDOM_MOVE_BLOCK, 6)
        ));

        SOURCES.put(BotDifficulty.EXPERT, """
                # Expert bot: tight terrain economy, move-and-shoot ambush, safe forward relocate, Fortress-cracking strikes
                if (currow == centerrow && curcol == centercol && centerdeposit < 650 && budget >= 250) then invest min(250, 650 - centerdeposit)
                else if (currow == centerrow && curcol == centercol && budget < 450 && deposit >= 900) then collect min(deposit - 650, 350)
                else {}
                steps = 0
                while (steps < 8) {
                  steps = steps + 1
                  if (budget >= 20) then {
                    if (owner == 1 && (currow != centerrow || curcol != centercol) && ((budget < 450 && deposit >= 180) || deposit >= 500)) then collect (deposit / 3)
                    else if (owner == 1 && budget < 450 && deposit >= 950) then collect (deposit / 4)
                    else if (terrain == 1 && deposit < 1500 && budget >= 220) then invest 150
                    else if (terrain == 3 && deposit < 800 && budget >= 200) then invest 100
                    else {}
                    opp = opponent
                    if (opp > 0 && opp / 10 == 1) then {
                %s
                    } else if (opp / 10 > 1) then {
                %s
                      opp2 = opponent
                      if (opp2 > 0 && opp2 / 10 == 1) then {
                %s
                      } else if (turn >= 4 && steps == 4 && budget >= 700 && (currow != centerrow || curcol != centercol) && (opp2 == 0 || opp2 / 10 > 5)) then {
                        need = max(450, centerdeposit / 2) - deposit
                        if (need > 0 && budget >= need + 250) then invest need else {}
                        if (owner == 1 && deposit >= 450 && deposit >= centerdeposit / 2 && budget >= 120 && (opp2 == 0 || opp2 / 10 > 5)) then relocate else {}
                      } else if (terrain == 1 && deposit < 1500 && budget >= 220) then invest 150
                      else if (terrain == 3 && deposit < 800 && budget >= 200) then invest 100
                      else if (owner == 0 && steps <= 4 && budget >= 220) then invest 90
                      else {}
                    } else {
                %s
                      opp2 = opponent
                      if (opp2 > 0 && opp2 / 10 == 1) then {
                %s
                      } else if (turn >= 4 && steps == 4 && budget >= 700 && (currow != centerrow || curcol != centercol) && (opp2 == 0 || opp2 / 10 > 5)) then {
                        need = max(450, centerdeposit / 2) - deposit
                        if (need > 0 && budget >= need + 250) then invest need else {}
                        if (owner == 1 && deposit >= 450 && deposit >= centerdeposit / 2 && budget >= 120 && (opp2 == 0 || opp2 / 10 > 5)) then relocate else {}
                      } else if (terrain == 1 && deposit < 1500 && budget >= 220) then invest 150
                      else if (terrain == 3 && deposit < 800 && budget >= 200) then invest 100
                      else if (owner == 0 && steps <= 4 && budget >= 220) then invest 90
                      else {}
                    }
                  } else done
                }
                done
                """.formatted(
                indent(shootAdjacentBlock("opp", "(10 ^ digits) * 4 + 50", "budget - 40", "if (budget >= 20) then shoot(d, budget - 1) else done"), 6),
                indent(MOVE_TOWARD_OPP_BLOCK, 6),
                indent(shootAdjacentBlock("opp2", "(10 ^ digits) * 4 + 50", "budget - 40", "if (budget >= 20) then shoot(d, budget - 1) else {}"), 8),
                indent(RANDOM_MOVE_BLOCK, 6),
                indent(shootAdjacentBlock("opp2", "(10 ^ digits) * 4 + 50", "budget - 40", "if (budget >= 20) then shoot(d, budget - 1) else {}"), 8)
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
                      if (owner == 1 && budget < 180 && deposit >= 120 && (currow != centerrow || curcol != centercol)) then collect min(deposit - 20, 200)
                      else if (owner == 1 && budget < 120 && deposit >= 600) then collect min(deposit / 4, 200)
                      if (owner == 0 && deposit < 100 && budget >= 200 && steps <= 2) then invest min(budget / 5, 90)
                      opp = opponent
                      if (opp > 19) then {
                        d = opp %% 10
                        if (canmove(d)) then move(d)
                      } else if (opp > 0) then {
                        d = opp %% 10
                        digits = nearby(d) %% 100
                        if (digits > 6) then { digits = 6 }
                        dmg = min(budget - 20, (10 ^ digits) * 3 + 40)
                        if (dmg > 0) then shoot(d, dmg)
                      } else {
                        d = random %% 6 + 1
                        if (canmove(d)) then move(d)
                      }
                      steps = steps + 1
                    }
                    opp = opponent
                    if (turn >= 4 && ownedcount >= 3 && owner == 1 && (currow != centerrow || curcol != centercol) && deposit >= 250 && deposit >= centerdeposit / 2 && budget >= 300 && (opp == 0 || opp / 10 > 2)) then relocate
                    done
                    """.formatted(maxSteps);
            case ECONOMIST -> """
                    steps = 0
                    while (steps < %d) {
                      if (owner == 1 && (currow != centerrow || curcol != centercol) && ((budget < 250 && deposit >= 200) || deposit >= 800)) then collect min(deposit / 2, 300)
                      else if (owner == 1 && budget < 180 && deposit >= 750) then collect min(deposit / 4, 200)
                      if (terrain == 1 && deposit < maxdeposit && budget >= 150) then invest min(budget / 3, 180)
                      else if (deposit < 450 && budget >= 150) then invest min(budget / 4, 100)
                      d = random %% 6 + 1
                      if (canmove(d)) then {
                        move(d)
                        if (owner == 0 && budget >= 180) then invest min(budget / 4, 90)
                      }
                      opp = opponent
                      if (opp > 0 && opp < 20 && budget >= 80) then {
                        od = opp %% 10
                        digits = nearby(od) %% 100
                        if (digits > 6) then { digits = 6 }
                        dmg = min(budget - 20, (10 ^ digits) * 2)
                        if (dmg > 0) then shoot(od, dmg)
                      }
                      steps = steps + 1
                    }
                    done
                    """.formatted(maxSteps);
            case FORTRESS -> """
                    if (owner == 1 && budget < 200 && deposit >= 200 && (currow != centerrow || curcol != centercol)) then collect min(deposit / 2, 200)
                    else if (owner == 1 && budget < 140 && deposit >= 850) then collect min(deposit / 4, 200)
                    if (currow == centerrow && curcol == centercol && centerdeposit < 750 && budget >= 150) then invest min(budget / 2, 250)
                    steps = 0
                    while (steps < %d) {
                      if (owner == 1 && budget < 200 && deposit >= 200 && (currow != centerrow || curcol != centercol)) then collect min(deposit / 2, 200)
                      d = random %% 6 + 1
                      if (canmove(d)) then {
                        move(d)
                        if ((terrain == 3 || terrain == 4 || owner == 0) && deposit < 600 && budget >= 150) then invest min(budget / 4, 120)
                      }
                      opp = opponent
                      if (opp > 0 && opp < 20 && budget >= 60) then {
                        od = opp %% 10
                        digits = nearby(od) %% 100
                        if (digits > 6) then { digits = 6 }
                        dmg = min(budget - 20, (10 ^ digits) * 3)
                        if (dmg > 0) then shoot(od, dmg)
                      }
                      steps = steps + 1
                    }
                    done
                    """.formatted(maxSteps);
            case HUNTER -> """
                    steps = 0
                    while (steps < %d) {
                      if (owner == 1 && budget < 240 && deposit >= 160 && (currow != centerrow || curcol != centercol)) then collect min(deposit - 20, 250)
                      else if (owner == 1 && budget < 150 && deposit >= 700) then collect min(deposit / 3, 250)
                      opp = opponent
                      if (opp > 19) then {
                        d = opp %% 10
                        if (canmove(d)) then move(d)
                        if (owner == 0 && steps <= 2 && budget >= 250) then invest min(budget / 5, 80)
                      } else if (opp > 0) then {
                        d = opp %% 10
                        digits = nearby(d) %% 100
                        if (digits > 6) then { digits = 6 }
                        dmg = min(budget - 20, (10 ^ digits) * 4 + 50)
                        if (dmg > 0) then shoot(d, dmg)
                      } else {
                        d = random %% 6 + 1
                        if (canmove(d)) then move(d)
                      }
                      steps = steps + 1
                    }
                    opp = opponent
                    if (turn >= 3 && owner == 1 && (currow != centerrow || curcol != centercol) && deposit >= 250 && deposit >= centerdeposit / 2 && budget >= 350 && (opp == 0 || opp / 10 > 2)) then relocate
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

    private static String shootAdjacentBlock(String oppVar, String rawDmgExpr, String capExpr, String fallback) {
        return """
                d = %s %% 10
                digits = nearby(d) %% 100
                if (digits > 6) then { digits = 6 }
                rawDmg = %s
                dmg = min(%s, rawDmg)
                if (dmg > 0) then shoot(d, dmg) else %s
                """.formatted(oppVar, rawDmgExpr, capExpr, fallback).stripTrailing();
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
