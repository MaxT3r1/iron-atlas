// Игровое состояние реального времени: страны, армии-дивизии, приказы,
// бой, ИИ, победа. Модуль не знает о DOM и Canvas — его можно тестировать
// в Node.

import { chance, hashString } from './rng.js';
import { resolveBattle } from './combat.js';
import {
  collectMonthlyIncome,
  getStationaryArmy,
  refreshPowerStats,
  recruitDivision
} from './economy.js';

const LOG_LIMIT = 100;
const SIMULATION_STEP = 0.1;
const AGGRESSION = {
  aggressive: 0.62,
  opportunist: 0.4,
  defensive: 0.24
};

export function createGame(world, { playerId, seed = Date.now(), balance }) {
  const player = world.countriesById.get(playerId);
  if (!player) throw new Error(`Неизвестная страна: ${playerId}`);

  const state = {
    version: 3,
    seed: seed >>> 0,
    rngState: (seed >>> 0) || 1,
    time: 1,
    monthAccumulator: 0,
    speed: 1,
    lastSpeed: 1,
    playerId,
    status: 'playing',
    powers: {},
    territories: {},
    armies: [],
    nextArmyId: 1,
    log: [],
    stats: {},
    lastBattle: null
  };

  for (const country of world.countries) {
    state.powers[country.id] = {
      id: country.id,
      treasury: Math.round(
        balance.economy.startingTreasury +
          country.income * balance.economy.startingTreasuryPerIncome
      ),
      manpower: Math.max(
        balance.economy.startingManpowerBase,
        Math.round(
          balance.economy.startingManpowerBase +
            (country.population / 1_000_000) * balance.economy.startingManpowerPerMillion
        )
      ),
      equipment: Math.round(
        balance.economy.startingEquipmentBase +
          country.income * balance.economy.startingEquipmentPerIncome
      ),
      ai: country.id !== playerId,
      aiProfile: profileFor(country.id),
      alive: true,
      countryCount: 0,
      income: 0,
      upkeep: 0,
      divisions: 0,
      population: 0,
      netIncome: 0
    };
    state.territories[country.id] = { ownerId: country.id };
    state.armies.push({
      id: `army-${state.nextArmyId++}`,
      ownerId: country.id,
      countryId: country.id,
      divisions: startingDivisionsFor(country, balance),
      moving: null,
      readyAt: 0
    });
  }

  refreshPowerStats(world, state, balance);
  addLog(state, `Кампания началась: ${player.name}. Время пошло.`, 'start');
  return state;
}

export function startingDivisionsFor(country, balance) {
  let divisions = balance.army?.startingDivisions ?? 2;
  if (country.population >= (balance.army?.populationBonusThreshold ?? 30_000_000)) {
    divisions += 1;
  }
  if (country.income >= (balance.army?.incomeBonusThreshold ?? 50)) {
    divisions += 1;
  }
  return Math.min(balance.army?.maxStartingDivisions ?? 4, divisions);
}

export function getOwnedCountryIds(state, powerId) {
  const result = [];
  for (const [countryId, territory] of Object.entries(state.territories)) {
    if (territory.ownerId === powerId) result.push(countryId);
  }
  return result;
}

export function hasEnemyNeighbor(world, state, countryId, powerId) {
  const country = world.countriesById.get(countryId);
  if (!country) return false;
  for (const neighborId of [...country.neighbors, ...country.seaNeighbors]) {
    if (state.territories[neighborId]?.ownerId !== powerId) return true;
  }
  return false;
}

export function getDefendingDivisions(state, countryId) {
  const ownerId = state.territories[countryId]?.ownerId;
  if (!ownerId) return 0;
  let total = 0;
  for (const army of state.armies) {
    if (army.moving || army.countryId !== countryId || army.ownerId !== ownerId) continue;
    total += army.divisions;
  }
  return total;
}

export function setSpeed(state, speed) {
  const allowed = [0, 1, 2, 4];
  const next = allowed.includes(speed) ? speed : 1;
  if (state.speed > 0 && next === 0) state.lastSpeed = state.speed;
  if (next > 0) state.lastSpeed = next;
  state.speed = next;
  return state.speed;
}

export function togglePause(state) {
  return setSpeed(state, state.speed > 0 ? 0 : (state.lastSpeed || 1));
}

export function orderMove(world, state, armyId, toId, balance, { amount = null } = {}) {
  return createOrder(world, state, armyId, toId, balance, { amount, hostile: false });
}

export function orderAttack(world, state, armyId, toId, balance, { amount = null } = {}) {
  return createOrder(world, state, armyId, toId, balance, { amount, hostile: true });
}

function createOrder(world, state, armyId, toId, balance, { amount, hostile }) {
  if (state.status !== 'playing') return { ok: false, reason: 'Кампания завершена' };

  const army = state.armies.find((item) => item.id === armyId);
  const to = world.countriesById.get(toId);
  const from = army ? world.countriesById.get(army.countryId) : null;
  if (!army || !to || !from) return { ok: false, reason: 'Армия или страна не найдена' };
  if (army.moving) return { ok: false, reason: 'Армия уже в пути' };
  if (state.time < (army.readyAt ?? 0)) {
    return { ok: false, reason: 'Дивизии ещё не готовы к новому приказу' };
  }
  if (army.divisions < 2) {
    return { ok: false, reason: 'Нужно минимум 2 дивизии: одна остаётся в стране' };
  }

  const adjacent = from.neighbors.includes(toId) || from.seaNeighbors.includes(toId);
  if (!adjacent) return { ok: false, reason: 'Страны не граничат' };

  const targetOwnerId = state.territories[toId]?.ownerId;
  if (hostile && targetOwnerId === army.ownerId) {
    return { ok: false, reason: 'Это ваша страна — используйте переброску' };
  }
  if (!hostile && targetOwnerId !== army.ownerId) {
    return { ok: false, reason: 'Страна принадлежит противнику' };
  }

  const maxSend = army.divisions - 1;
  const send = amount == null ? maxSend : Math.max(1, Math.min(maxSend, Math.floor(amount)));
  if (send < 1) return { ok: false, reason: 'Некому выступать' };

  const sea = !from.neighbors.includes(toId) && from.seaNeighbors.includes(toId);
  army.divisions -= send;
  army.readyAt = state.time + (balance.army?.cooldownMonths ?? 0.5);

  const movingArmy = {
    id: `army-${state.nextArmyId++}`,
    ownerId: army.ownerId,
    countryId: army.countryId,
    divisions: send,
    moving: { fromId: army.countryId, toId, progress: 0, sea },
    readyAt: 0
  };
  state.armies.push(movingArmy);
  refreshPowerStats(world, state, balance);

  return {
    ok: true,
    armyId: movingArmy.id,
    fromId: army.countryId,
    toId,
    amount: send,
    sea,
    hostile
  };
}

export function advanceTime(world, state, balance, dtMonths) {
  if (state.status !== 'playing' || !Number.isFinite(dtMonths) || dtMonths <= 0) {
    return { ok: false, events: [] };
  }

  const events = [];
  let remaining = Math.min(dtMonths, 24);

  while (remaining > 0 && state.status === 'playing') {
    const step = Math.min(remaining, SIMULATION_STEP);
    state.time += step;
    state.monthAccumulator += step;

    const arrivals = [];
    for (const army of state.armies) {
      if (!army.moving) continue;
      const duration = army.moving.sea
        ? (balance.army?.seaMoveMonths ?? 1.8)
        : (balance.army?.moveMonths ?? 1);
      army.moving.progress += step / Math.max(0.001, duration);
      if (army.moving.progress >= 1) arrivals.push(army);
    }

    for (const army of arrivals) {
      if (state.status !== 'playing') break;
      const event = arriveArmy(world, state, army, balance);
      if (event) events.push(event);
    }

    while (state.monthAccumulator >= 1 - 1e-7 && state.status === 'playing') {
      state.monthAccumulator = Math.max(0, state.monthAccumulator - 1);
      const income = collectMonthlyIncome(world, state, balance);
      for (const event of income.events) {
        const power = state.powers[event.powerId];
        const name = world.countriesById.get(event.powerId)?.name ?? event.powerId;
        addLog(
          state,
          `${name}: не хватило денег на содержание — расформировано ${event.count} див.`,
          'upkeep'
        );
        if (power) power.lastDisband = event.count;
        events.push(event);
      }

      const ai = runAI(world, state, balance);
      if (ai && (ai.attacks > 0 || ai.recruits > 0 || ai.moves > 0)) {
        events.push({ type: 'ai', ...ai });
      }

      checkVictory(world, state, balance);
    }

    remaining -= step;
  }

  return { ok: true, events };
}

function arriveArmy(world, state, army, balance) {
  const move = army.moving;
  if (!move) return null;
  const from = world.countriesById.get(move.fromId);
  const to = world.countriesById.get(move.toId);
  if (!from || !to) {
    army.moving = null;
    return null;
  }

  const ownerId = army.ownerId;
  const targetOwnerId = state.territories[move.toId]?.ownerId;
  const cooldown = balance.army?.cooldownMonths ?? 0.5;

  if (targetOwnerId === ownerId) {
    const stationary = getStationaryArmy(state, move.toId, ownerId);
    const divisions = army.divisions;
    if (stationary) {
      stationary.divisions += divisions;
      stationary.readyAt = Math.max(stationary.readyAt ?? 0, state.time + cooldown);
      removeArmy(state, army);
    } else {
      army.countryId = move.toId;
      army.moving = null;
      army.readyAt = state.time + cooldown;
    }
    refreshPowerStats(world, state, balance);
    return {
      type: 'move',
      ownerId,
      fromId: move.fromId,
      toId: move.toId,
      divisions
    };
  }

  const defenders = getDefendingDivisions(state, move.toId);
  const terrain = balance.terrainDefense[to.terrain] ?? 1;
  const defenderPower = state.powers[targetOwnerId];
  const attackerPower = state.powers[ownerId];
  const playerInvolved = ownerId === state.playerId || targetOwnerId === state.playerId;

  if (defenders === 0) {
    const divisions = army.divisions;
    captureCountry(world, state, army, move.toId, divisions, balance);
    const event = {
      type: 'capture',
      attackerId: ownerId,
      defenderId: targetOwnerId,
      toId: move.toId,
      divisions,
      unopposed: true
    };
    if (playerInvolved) {
      addLog(
        state,
        ownerId === state.playerId
          ? `Вы заняли страну ${to.name} без боя.`
          : `Потеряна страна ${to.name}: противник вошёл без боя.`,
        ownerId === state.playerId ? 'capture' : 'loss'
      );
    }
    if (defenderPower && defenderPower.countryCount === 0) {
      addLog(state, `${world.countriesById.get(targetOwnerId)?.name ?? targetOwnerId} выведена из войны.`, 'elimination');
      event.eliminated = targetOwnerId;
    }
    return event;
  }

  const result = resolveBattle(state, army.divisions, defenders, {
    terrain,
    sea: move.sea,
    balance
  });

  state.lastBattle = {
    fromId: move.fromId,
    toId: move.toId,
    attackerId: ownerId,
    defenderId: targetOwnerId,
    ...result,
    sea: move.sea
  };

  if (result.captured) {
    captureCountry(world, state, army, move.toId, result.attackerSurvivors, balance);
    const event = {
      type: 'capture',
      attackerId: ownerId,
      defenderId: targetOwnerId,
      toId: move.toId,
      divisions: result.attackerSurvivors,
      ...result
    };
    if (playerInvolved) {
      addLog(
        state,
        ownerId === state.playerId
          ? `Вы захватили страну ${to.name}. Потери: ${result.attackerLoss} / ${result.defenderLoss} див.`
          : `Потеряна страна ${to.name}. Потери: ${result.attackerLoss} / ${result.defenderLoss} див.`,
        ownerId === state.playerId ? 'capture' : 'loss'
      );
    }
    if (defenderPower && defenderPower.countryCount === 0) {
      addLog(state, `${world.countriesById.get(targetOwnerId)?.name ?? targetOwnerId} выведена из войны.`, 'elimination');
      event.eliminated = targetOwnerId;
    }
    return event;
  }

  // Атака отбита: выжившие возвращаются в исходную страну.
  const defenderArmy = getDefenderArmy(state, move.toId);
  if (defenderArmy) {
    defenderArmy.divisions = result.defenderSurvivors;
    defenderArmy.readyAt = state.time + cooldown;
    removeOtherDefenderArmies(state, move.toId, defenderArmy);
  }
  const originArmy = getStationaryArmy(state, move.fromId, ownerId);
  if (result.attackerSurvivors === 0) {
    removeArmy(state, army);
  } else if (originArmy && originArmy !== army) {
    originArmy.divisions += result.attackerSurvivors;
    originArmy.readyAt = state.time + cooldown;
    removeArmy(state, army);
  } else {
    army.countryId = move.fromId;
    army.moving = null;
    army.divisions = result.attackerSurvivors;
    army.readyAt = state.time + cooldown;
  }
  refreshPowerStats(world, state, balance);

  if (playerInvolved) {
    addLog(
      state,
      ownerId === state.playerId
        ? `Атака на страну ${to.name} отбита. Потери: ${result.attackerLoss} / ${result.defenderLoss} див.`
        : `${world.countriesById.get(ownerId)?.name ?? ownerId} не смог взять страну ${to.name}.`,
      'battle'
    );
  }

  return {
    type: 'battle',
    attackerId: ownerId,
    defenderId: targetOwnerId,
    fromId: move.fromId,
    toId: move.toId,
    ...result
  };
}

function captureCountry(world, state, army, countryId, divisions, balance) {
  const defenderId = state.territories[countryId]?.ownerId;
  state.territories[countryId].ownerId = army.ownerId;

  // Все войска прежнего владельца в стране уничтожены.
  state.armies = state.armies.filter(
    (item) => !(item.countryId === countryId && item.ownerId === defenderId && !item.moving)
  );

  const existing = getStationaryArmy(state, countryId, army.ownerId);
  if (existing && existing !== army) {
    existing.divisions += divisions;
    existing.readyAt = state.time + (balance.army?.cooldownMonths ?? 0.5);
    removeArmy(state, army);
  } else {
    army.countryId = countryId;
    army.moving = null;
    army.divisions = divisions;
    army.readyAt = state.time + (balance.army?.cooldownMonths ?? 0.5);
  }

  refreshPowerStats(world, state, balance);
  checkVictory(world, state, balance);
}

function getDefenderArmy(state, countryId) {
  const ownerId = state.territories[countryId]?.ownerId;
  let best = null;
  for (const army of state.armies) {
    if (army.moving || army.countryId !== countryId || army.ownerId !== ownerId) continue;
    if (!best || army.divisions > best.divisions) best = army;
  }
  return best;
}

function removeOtherDefenderArmies(state, countryId, keep) {
  state.armies = state.armies.filter(
    (army) =>
      army === keep ||
      army.moving ||
      army.countryId !== countryId
  );
}

function removeArmy(state, army) {
  const index = state.armies.indexOf(army);
  if (index >= 0) state.armies.splice(index, 1);
}

export function runAI(world, state, balance) {
  const summary = { attacks: 0, captures: 0, eliminations: 0, recruits: 0, moves: 0 };

  for (const power of Object.values(state.powers)) {
    if (!power.ai || !power.alive || state.status !== 'playing') continue;

    const owned = getOwnedCountryIds(state, power.id);
    if (owned.length === 0) continue;
    const border = owned.filter((countryId) => hasEnemyNeighbor(world, state, countryId, power.id));
    if (border.length === 0) continue;

    const recruitAttempts = Math.min(4, 1 + Math.floor(power.income / 40));
    for (let attempt = 0; attempt < recruitAttempts; attempt += 1) {
      if (power.manpower < (balance.economy.divisionManpower ?? 20)) break;
      if (power.equipment < (balance.economy.divisionEquipment ?? 15)) break;
      if (!chance(state, 0.65)) continue;
      const target = chooseRecruitCountry(state, power, border);
      if (target && recruitDivision(world, state, target, balance).ok) {
        summary.recruits += 1;
      }
    }

    const aggression = AGGRESSION[power.aiProfile] ?? AGGRESSION.opportunist;
    const maxAttacks = Math.min(2, 1 + Math.floor(owned.length / 6));
    let attacks = 0;

    for (let slot = 0; slot < maxAttacks && state.status === 'playing'; slot += 1) {
      const candidates = collectAIAttackCandidates(world, state, power, balance);
      candidates.sort((a, b) => b.score - a.score);
      const best = candidates[0];
      if (!best || best.score < 0.9 || !chance(state, aggression)) break;

      const result = orderAttack(world, state, best.armyId, best.toId, balance);
      if (!result.ok) break;
      attacks += 1;
      summary.attacks += 1;
    }

    if (attacks === 0) {
      const moved = reinforce(world, state, power, border, balance);
      if (moved) summary.moves += 1;
    }
  }

  if (summary.attacks > 0 && Math.floor(state.time) % 3 === 0) {
    addLog(state, `ИИ: приказов на атаку — ${summary.attacks}.`, 'ai');
  }

  return summary;
}

function collectAIAttackCandidates(world, state, power, balance) {
  const candidates = [];
  for (const army of state.armies) {
    if (army.ownerId !== power.id || army.moving || army.divisions < 2) continue;
    if (state.time < (army.readyAt ?? 0)) continue;

    const from = world.countriesById.get(army.countryId);
    if (!from) continue;

    for (const toId of [...from.neighbors, ...from.seaNeighbors]) {
      if (state.territories[toId]?.ownerId === power.id) continue;
      const to = world.countriesById.get(toId);
      if (!to) continue;

      const defenders = getDefendingDivisions(state, toId);
      const attackers = army.divisions - 1;
      const sea = !from.neighbors.includes(toId);
      const attackPower = attackers * balance.combat.attackPower *
        (sea ? 1 - balance.combat.seaAttackPenalty : 1);
      const terrain = balance.terrainDefense[to.terrain] ?? 1;
      const defensePower = Math.max(1, (defenders + 1) * balance.combat.defensePower * terrain);
      candidates.push({ armyId: army.id, toId, score: attackPower / defensePower, sea });
    }
  }
  return candidates;
}

function chooseRecruitCountry(state, power, border) {
  const sorted = [...border].sort((a, b) => {
    const armyA = getStationaryArmy(state, a, power.id);
    const armyB = getStationaryArmy(state, b, power.id);
    return (armyA?.divisions ?? 0) - (armyB?.divisions ?? 0);
  });
  return sorted[0] ?? null;
}

function reinforce(world, state, power, border, balance) {
  for (const targetId of border) {
    const targetArmy = getStationaryArmy(state, targetId, power.id);
    if (targetArmy && targetArmy.divisions > 1) continue;

    const targetCountry = world.countriesById.get(targetId);
    if (!targetCountry) continue;

    for (const neighborId of [...targetCountry.neighbors, ...targetCountry.seaNeighbors]) {
      if (state.territories[neighborId]?.ownerId !== power.id) continue;
      const sourceArmy = getStationaryArmy(state, neighborId, power.id);
      if (!sourceArmy || sourceArmy.moving || sourceArmy.divisions < 3) continue;
      if (state.time < (sourceArmy.readyAt ?? 0)) continue;

      const result = orderMove(world, state, sourceArmy.id, targetId, balance, { amount: 1 });
      if (result.ok) return true;
    }
  }
  return false;
}

export function checkVictory(world, state, balance) {
  if (state.status !== 'playing') return state.status;
  refreshPowerStats(world, state, balance);

  const player = state.powers[state.playerId];
  if (!player || player.countryCount === 0) {
    state.status = 'lost';
    state.speed = 0;
    addLog(state, 'Ваша держава потеряла все страны. Кампания окончена.', 'result');
    return state.status;
  }

  if (state.stats.playerShare >= balance.victoryShare) {
    state.status = 'won';
    state.speed = 0;
    addLog(
      state,
      `Победа: под вашим контролем ${Math.round(state.stats.playerShare * 100)}% стран мира.`,
      'result'
    );
    return state.status;
  }

  if (
    state.stats.leaderId !== state.playerId &&
    state.stats.leaderShare >= balance.aiVictoryShare
  ) {
    state.status = 'lost';
    state.speed = 0;
    const leader = world.countriesById.get(state.stats.leaderId);
    addLog(
      state,
      `${leader?.name ?? 'Противник'} контролирует ${Math.round(state.stats.leaderShare * 100)}% мира. Кампания проиграна.`,
      'result'
    );
    return state.status;
  }

  return state.status;
}

export function addLog(state, text, kind = 'info') {
  state.log.push({
    time: Number(state.time.toFixed(2)),
    turn: Math.max(1, Math.ceil(state.time)),
    text,
    kind
  });
  if (state.log.length > LOG_LIMIT) state.log.splice(0, state.log.length - LOG_LIMIT);
}

export function profileFor(countryId) {
  const hash = hashString(countryId) % 100;
  if (hash < 33) return 'aggressive';
  if (hash < 72) return 'opportunist';
  return 'defensive';
}
