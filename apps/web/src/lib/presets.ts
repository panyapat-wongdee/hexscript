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
      "Fortifies deposits, defends adjacent borders, collects surplus, and navigates terrain safely.",
    script: `# Starter Balanced: balanced economy, adjacent defense, and terrain-safe expansion
steps = 0
while (steps < 4 && budget >= 40) {
  steps = steps + 1
  opp = opponent
  if (opp > 0 && opp / 10 == 1) then {
    d = opp % 10
    shot = min(budget - 20, (10 ^ min(nearby(d) % 100, 5)) * 2)
    if (shot >= 20) then shoot(d, shot)
  } else {
    if (deposit > 600) then collect (deposit / 4)
    else if (deposit < 500 && budget >= 120) then invest min(budget - 40, 80)
    if (opp > 0) then {
      d = opp % 10
      alt = (d % 6) + 1
      if (canmove(d)) then move(d)
      else if (canmove(alt)) then move(alt)
    } else {
      d = (random % 6) + 1
      alt = (d % 6) + 1
      if (canmove(d)) then move(d)
      else if (canmove(alt)) then move(alt)
    }
  }
}
done`,
  },
  {
    id: "aggressive-raider",
    name: "Aggressive Raider",
    description:
      "Harvests surplus deposits, tracks opponent territory around obstacles, and fires capped strikes.",
    script: `# Aggressive Raider: terrain-safe sweeps and budgeted strikes
steps = 0
while (steps < 5 && budget >= 30) {
  steps = steps + 1
  if (deposit > 350) then collect (deposit / 3)
  opp = opponent
  if (opp > 0 && opp / 10 == 1) then {
    d = opp % 10
    est = 10 ^ min((nearby(d) % 100) + 1, 5)
    shot = min(budget - 20, min(est, 450))
    if (shot >= 20) then shoot(d, shot) else done
  } else if (opp > 0) then {
    d = opp % 10
    alt = (d % 6) + 1
    if (canmove(d)) then move(d)
    else if (canmove(alt)) then move(alt)
  } else {
    if (deposit < 100 && budget >= 150) then invest 40
    d = (random % 6) + 1
    alt = (d % 6) + 1
    if (canmove(d)) then move(d)
    else if (canmove(alt)) then move(alt)
  }
}
done`,
  },
  {
    id: "turtle-economy",
    name: "Turtle Economy",
    description:
      "Fortifies deposits for steady compound interest while guarding adjacent borders.",
    script: `# Turtle Economy: reinforce territory and defend perimeter
steps = 0
while (steps < 3 && budget >= 40) {
  steps = steps + 1
  if (deposit < 650 && budget >= 160) then invest min(budget - 60, 120)
  else if (deposit > 900) then collect (deposit / 5)
  opp = opponent
  if (opp > 0 && opp / 10 == 1) then {
    d = opp % 10
    shot = min(budget - 30, 300)
    if (shot >= 20) then shoot(d, shot) else done
  } else if (opp > 0 && budget >= 500) then {
    d = opp % 10
    if (canmove(d)) then move(d) else done
  } else {
    if (budget >= 250 && deposit < 800) then invest 60 else done
  }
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
    script: `# Terrain & Guard: obstacle-safe expansion with HexScript v2
if (budget >= 80 && deposit < 150) then invest min(budget - 20, 60)
if (canmove(2) && budget >= 20) then {
  move(2)
  invest min(budget, 40)
} else if (canmove(3) && budget >= 20) then {
  move(3)
  invest min(budget, 40)
} else done`,
  },
];

export const DEFAULT_STARTER_SCRIPT = HEXSCRIPT_PRESETS[0].script;
