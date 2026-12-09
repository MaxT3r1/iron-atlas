// Разрешение боя между армиями. Не знает о DOM и Canvas.
//
// Дивизия — одна «атака» и одна «защита» за раунд. Каждая дивизия бросает
// seeded RNG на уничтожение вражеской дивизии; потери применяются
// одновременно. Местность и морская переброска меняют шансы.

import { nextRandom } from './rng.js';

export function resolveBattle(state, attackerDivisions, defenderDivisions, {
  terrain = 1,
  sea = false,
  balance,
  attackerQuality = 1,
  defenderQuality = 1
}) {
  const attackMultiplier = sea ? 1 - balance.combat.seaAttackPenalty : 1;
  const attackPower = balance.combat.attackPower * attackMultiplier * attackerQuality;
  const defensePower = balance.combat.defensePower * terrain * defenderQuality;

  let attackers = Math.max(0, Math.floor(attackerDivisions));
  let defenders = Math.max(0, Math.floor(defenderDivisions));
  const initialAttackers = attackers;
  const initialDefenders = defenders;
  let rounds = 0;

  if (attackers > 0 && defenders > 0) {
    const chanceToKill = attackPower / Math.max(0.0001, attackPower + defensePower);
    const chanceToDie = defensePower / Math.max(0.0001, attackPower + defensePower);

    while (rounds < balance.combat.maxRounds && attackers > 0 && defenders > 0) {
      rounds += 1;
      const attackerKills = countSuccesses(state, attackers, chanceToKill);
      const defenderKills = countSuccesses(state, defenders, chanceToDie);
      defenders = Math.max(0, defenders - attackerKills);
      attackers = Math.max(0, attackers - defenderKills);
    }
  }

  return {
    rounds,
    attackerLoss: initialAttackers - attackers,
    defenderLoss: initialDefenders - defenders,
    attackerSurvivors: attackers,
    defenderSurvivors: defenders,
    captured: defenders === 0 && attackers > 0
  };
}

function countSuccesses(state, count, probability) {
  if (probability <= 0) return 0;
  if (probability >= 1) return count;
  let successes = 0;
  for (let i = 0; i < count; i += 1) {
    if (nextRandom(state) < probability) successes += 1;
  }
  return successes;
}
