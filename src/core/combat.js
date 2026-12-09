// Разрешение боя. Не знает о DOM: принимает мир, состояние и баланс.
//
// Один полк = одна «атака» и одна «защита» за раунд. Каждый полк бросает
// кубик на уничтожение вражеского полка; потери применяются одновременно.
// Такой вариант проще формулы с очками силы и хорошо масштабируется на
// маленькие армии M1.

import { nextRandom } from './rng.js';

export function isSeaAttack(world, fromId, toId) {
  const from = world.provincesById.get(fromId);
  if (!from) return false;
  return !from.neighbors.includes(toId) && from.seaNeighbors.includes(toId);
}

export function canAttack(world, state, fromId, toId, balance) {
  const from = world.provincesById.get(fromId);
  const to = world.provincesById.get(toId);
  const source = state.provinces[fromId];
  const target = state.provinces[toId];

  if (!from || !to || !source || !target) {
    return { ok: false, reason: 'Провинция не найдена' };
  }
  if (source.ownerId === target.ownerId) {
    return { ok: false, reason: 'Это своя провинция — используйте переброску' };
  }
  if (source.moved) {
    return { ok: false, reason: 'Эти войска уже действовали в этом ходу' };
  }

  const sea = isSeaAttack(world, fromId, toId);
  if (!from.neighbors.includes(toId) && !sea) {
    return { ok: false, reason: 'Провинции не граничат' };
  }

  const attackers = source.regiments - 1;
  if (attackers < balance.combat.minAttackers) {
    return {
      ok: false,
      reason: `Нужно минимум ${balance.combat.minAttackers + 1} полка: один остаётся в гарнизоне`
    };
  }

  return { ok: true, sea };
}

export function resolveAttack(world, state, fromId, toId, balance) {
  const check = canAttack(world, state, fromId, toId, balance);
  if (!check.ok) return check;

  const targetStatic = world.provincesById.get(toId);
  const terrain = balance.terrainDefense[targetStatic.terrain] ?? 1;
  const capital = targetStatic.isCapital ? 1 + balance.combat.capitalDefenseBonus : 1;
  const defenseMultiplier = terrain * capital;
  const attackMultiplier = check.sea ? 1 - balance.combat.seaAttackPenalty : 1;

  const sourceDynamic = state.provinces[fromId];
  const targetDynamic = state.provinces[toId];
  const initialAttackers = sourceDynamic.regiments - 1;
  const initialDefenders = targetDynamic.regiments;

  let attackers = initialAttackers;
  let defenders = initialDefenders;
  let rounds = 0;

  const attackPower = balance.combat.attackPower * attackMultiplier;
  const defensePower = balance.combat.defensePower * defenseMultiplier;
  const chanceToKill = attackPower / Math.max(0.0001, attackPower + defensePower);
  const chanceToDie = defensePower / Math.max(0.0001, attackPower + defensePower);

  while (rounds < balance.combat.maxRounds && attackers > 0 && defenders > 0) {
    rounds += 1;
    const attackerKills = countSuccesses(state, attackers, chanceToKill);
    const defenderKills = countSuccesses(state, defenders, chanceToDie);
    defenders = Math.max(0, defenders - attackerKills);
    attackers = Math.max(0, attackers - defenderKills);
  }

  const captured = defenders === 0 && attackers > 0;
  sourceDynamic.moved = true;

  if (captured) {
    targetDynamic.ownerId = sourceDynamic.ownerId;
    targetDynamic.regiments = attackers;
    targetDynamic.moved = true;
    sourceDynamic.regiments = 1;
  } else {
    targetDynamic.regiments = defenders;
    sourceDynamic.regiments = 1 + attackers;
  }

  return {
    ok: true,
    captured,
    sea: check.sea,
    rounds,
    attackerLoss: initialAttackers - attackers,
    defenderLoss: initialDefenders - defenders,
    attackerSurvivors: attackers,
    defenderSurvivors: defenders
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
