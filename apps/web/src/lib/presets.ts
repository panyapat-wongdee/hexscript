export interface HexScriptPreset {
  id: string;
  name: string;
  description: string;
  script: string;
}

export const HEXSCRIPT_PRESETS: readonly HexScriptPreset[] = [
  {
    id: "starter-balanced",
    name: "Starter Balanced",
    description:
      "Grows moderate deposits, collects surplus, and advances toward spotted enemies.",
    script: `# Starter Balanced: steady economy and adaptive expansion
steps = 0
while (4 - steps) {
  steps = steps + 1
  if (budget - 40) then {
    if (deposit - 300) then collect (deposit / 4) else {
      if (200 - deposit) then {
        if (budget - 80) then invest 40 else {}
      } else {}
    }
    opp = opponent
    if (opp / 10 - 1) then {
      d = opp % 10
      if (d - 5) then move upleft
      else if (d - 4) then move downleft
      else if (d - 3) then move down
      else if (d - 2) then move downright
      else if (d - 1) then move upright
      else move up
    } else {
      dir = random % 6
      if (dir - 4) then move upleft
      else if (dir - 3) then move downleft
      else if (dir - 2) then move down
      else if (dir - 1) then move downright
      else if (dir) then move upright
      else move up
    }
  } else done
}
done`,
  },
  {
    id: "aggressive-raider",
    name: "Aggressive Raider",
    description:
      "Harvests surplus deposits early, hunts opponent territory, and fires at adjacent targets.",
    script: `# Aggressive Raider: fast sweeps and targeted strikes
steps = 0
while (6 - steps) {
  steps = steps + 1
  if (budget - 20) then {
    if (deposit - 140) then collect (deposit / 3) else {}
    opp = opponent
    if (opp / 10 - 1) then {
      d = opp % 10
      if (d - 5) then move upleft
      else if (d - 4) then move downleft
      else if (d - 3) then move down
      else if (d - 2) then move downright
      else if (d - 1) then move upright
      else move up
    } else if (opp) then {
      d = opp % 10
      if (d - 5) then {
        dmg = 10 ^ (nearby upleft % 100 + 1)
        if (budget - dmg) then shoot upleft dmg else if (budget - 20) then shoot upleft (budget / 2) else done
      } else if (d - 4) then {
        dmg = 10 ^ (nearby downleft % 100 + 1)
        if (budget - dmg) then shoot downleft dmg else if (budget - 20) then shoot downleft (budget / 2) else done
      } else if (d - 3) then {
        dmg = 10 ^ (nearby down % 100 + 1)
        if (budget - dmg) then shoot down dmg else if (budget - 20) then shoot down (budget / 2) else done
      } else if (d - 2) then {
        dmg = 10 ^ (nearby downright % 100 + 1)
        if (budget - dmg) then shoot downright dmg else if (budget - 20) then shoot downright (budget / 2) else done
      } else if (d - 1) then {
        dmg = 10 ^ (nearby upright % 100 + 1)
        if (budget - dmg) then shoot upright dmg else if (budget - 20) then shoot upright (budget / 2) else done
      } else {
        dmg = 10 ^ (nearby up % 100 + 1)
        if (budget - dmg) then shoot up dmg else if (budget - 20) then shoot up (budget / 2) else done
      }
    } else {
      dir = random % 6
      if (dir - 4) then move upleft
      else if (dir - 3) then move downleft
      else if (dir - 2) then move down
      else if (dir - 1) then move downright
      else if (dir) then move upright
      else move up
    }
  } else done
}
done`,
  },
  {
    id: "turtle-economy",
    name: "Turtle Economy",
    description:
      "Fortifies deposits for higher compound interest while defending adjacent borders.",
    script: `# Turtle Economy: reinforce territory and defend perimeter
steps = 0
while (2 - steps) {
  steps = steps + 1
  if (budget - 30) then {
    if (500 - deposit) then {
      if (budget - 100) then invest 80 else {}
    } else if (deposit - 700) then collect (deposit / 5) else {}
    opp = opponent
    if (opp) then {
      if (opp / 10 - 1) then {
        if (budget - 400) then {
          d = opp % 10
          if (d - 5) then move upleft
          else if (d - 4) then move downleft
          else if (d - 3) then move down
          else if (d - 2) then move downright
          else if (d - 1) then move upright
          else move up
        } else done
      } else {
        d = opp % 10
        if (d - 5) then shoot upleft (budget / 3)
        else if (d - 4) then shoot downleft (budget / 3)
        else if (d - 3) then shoot down (budget / 3)
        else if (d - 2) then shoot downright (budget / 3)
        else if (d - 1) then shoot upright (budget / 3)
        else shoot up (budget / 3)
      }
    } else {
      if (budget - 200) then invest 40 else done
    }
  } else done
}
done`,
  },
  {
    id: "minimal-skip",
    name: "Minimal Skip",
    description:
      "Minimal valid plan that ends the turn immediately to conserve budget.",
    script: `# Minimal Skip: end turn immediately
done`,
  },
  {
    id: "terrain-safe-scout",
    name: "Terrain & Guard",
    description:
      "Uses canmove, comparison/logical operators, and min() to navigate around obstacles safely.",
    script: `# Terrain & Guard: obstacle-safe expansion with min() & canmove
if (budget >= 80 && deposit < 150) then invest min(budget - 20, 60) else {}
if (canmove upright && budget >= 20) then {
  move upright
  invest min(budget, 40)
} else if (canmove downright && budget >= 20) then {
  move downright
  invest min(budget, 40)
} else done`,
  },
];

export const DEFAULT_STARTER_SCRIPT = HEXSCRIPT_PRESETS[0].script;
