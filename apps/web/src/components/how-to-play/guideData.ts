export const EXAMPLE_PLAN = `# HexScript v2 Starter Plan
opp = opponent
if (opp > 0 && opp < 20) then {
  dir = opp % 10
  dmg = min(budget - 1, 10 ^ (nearby(dir) % 100 + 1))
  if (dmg > 0) then shoot(dir, dmg)
} else if (opp >= 20) then {
  dir = opp % 10
  if (canmove(dir) && budget >= 20) then {
    move(dir)
    invest min(budget, 40)
  }
} else if (canmove upright && budget >= 60) then {
  move upright
  invest 30
} else done`;
