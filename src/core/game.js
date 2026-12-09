// Игровое состояние и правила M1: ходы, приказы, бой, ИИ, победа.
// Модуль не знает о DOM и Canvas — его можно тестировать в Node.

import { chance, hashString, nextRandom } from './rng.js';
import { canAttack, resolveAttack } from './combat.js';
import { collectIncome, recruit, refreshCountryStats } from './economy.js';

const LOG_LIMIT = 80;

const AGGRESSION = {
  aggressive: 0.62,
  opportunist: 0.4,
  defensive: 0.24
};

export function createGame(world, { playerId, seed = Date.now(), balance }) {
  const player = world.countriesById.get(playerId);
  if (!player) throw new Error(`Неизвестная страна: ${playerId}`);

  const state = {
    version: 1,
    seed: seed >>> 0,
    rngState: (seed >>> 0) || 1,
    turn: 1,
    playerId,
    status: 'playing',
    countries: {},
    provinces: {},
    log: [],
    stats: {},
    lastBattle: null
  };

  for (const country of world.countries) {
    state.countries[country.id] = {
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
      alive: true,
      ai: country.id !== playerId,
      aiProfile: profileFor(country.id),
      capitalLost: false
    };
  }

  for (const province of world.provinces) {
    state.provinces[province.id] = {
      ownerId: province.countryId,
      regiments: province.regiments ?? 1,
      moved: false
    };
  }

  refreshCountryStats(world, state, balance);
  addLog(state, `Кампания началась: ${player.name}.`, 'start');
  return state;
}

export function getOwnedProvinceIds(state, countryId) {
  const result = [];
  for (const [provinceId, province] of Object.entries(state.provinces)) {
    if (province.ownerId === countryId) result.push(provinceId);
  }
  return result;
}

export function hasEnemyNeighbor(world, state, provinceId, countryId) {
  const province = world.provincesById.get(provinceId);
  if (!province) return false;
  for (const neighborId of [...province.neighbors, ...province.seaNeighbors]) {
    if (state.provinces[neighborId]?.ownerId !== countryId) return true;
  }
  return false;
}

export function moveTroops(world, state, fromId, toId, balance, { silent = false } = {}) {
  if (state.status !== 'playing') return { ok: false, reason: 'Партия завершена' };
  const from = world.provincesById.get(fromId);
  const to = world.provincesById.get(toId);
  const source = state.provinces[fromId];
  const target = state.provinces[toId];
  if (!from || !to || !source || !target) return { ok: false, reason: 'Провинция не найдена' };
  if (source.ownerId !== target.ownerId) return { ok: false, reason: 'Провинция принадлежит противнику' };
  if (source.moved) return { ok: false, reason: 'Эти войска уже действовали в этом ходу' };
  if (source.regiments < 2) return { ok: false, reason: 'Нужно минимум 2 полка' };

  const adjacent = from.neighbors.includes(toId) || from.seaNeighbors.includes(toId);
  if (!adjacent) return { ok: false, reason: 'Провинции не граничат' };

  const amount = source.regiments - 1;
  source.regiments = 1;
  source.moved = true;
  target.regiments += amount;
  target.moved = true;

  if (!silent && source.ownerId === state.playerId) {
    addLog(state, `Переброшено ${amount} полк(а): ${from.name} → ${to.name}.`, 'move');
  }

  refreshCountryStats(world, state, balance);
  return { ok: true, amount };
}

export function attackProvince(world, state, fromId, toId, balance) {
  if (state.status !== 'playing') return { ok: false, reason: 'Партия завершена' };
  const from = world.provincesById.get(fromId);
  const to = world.provincesById.get(toId);
  const sourceBefore = state.provinces[fromId];
  const targetBefore = state.provinces[toId];
  if (!from || !to || !sourceBefore || !targetBefore) {
    return { ok: false, reason: 'Провинция не найдена' };
  }

  const attackerId = sourceBefore.ownerId;
  const defenderId = targetBefore.ownerId;
  const attacker = state.countries[attackerId];
  const defender = state.countries[defenderId];
  if (!attacker || !defender) return { ok: false, reason: 'Страна не найдена' };

  const result = resolveAttack(world, state, fromId, toId, balance);
  if (!result.ok) return result;

  const capital = world.countriesById.get(defenderId)?.capitalProvinceId === toId;
  if (capital) defender.capitalLost = true;

  refreshCountryStats(world, state, balance);

  const playerInvolved = attackerId === state.playerId || defenderId === state.playerId;
  const defenderName = world.countriesById.get(defenderId)?.name ?? defenderId;
  const attackerName = world.countriesById.get(attackerId)?.name ?? attackerId;

  if (result.captured) {
    const prefix = attackerId === state.playerId
      ? 'Вы захватили'
      : defenderId === state.playerId
        ? 'Потеря провинции'
        : null;

    if (prefix === 'Вы захватили') {
      addLog(state, `Вы захватили ${to.name}${capital ? ' — столицу противника' : ''}.`, 'capture');
    } else if (prefix === 'Потеря провинции') {
      addLog(state, `Потеряна провинция ${to.name}: противник — ${attackerName}.`, 'loss');
    } else if (capital || defender.provinceCount === 0) {
      addLog(state, `${attackerName} занял ${to.name}${capital ? ' — столицу' : ''}.`, 'capture');
    }

    if (defender.provinceCount === 0) {
      defender.alive = false;
      addLog(state, `${defenderName} выведена из войны.`, 'elimination');
    }
  } else if (playerInvolved) {
    const who = attackerId === state.playerId
      ? `Ваша атака на ${to.name} отбита`
      : `${attackerName} не смог взять ${to.name}`;
    addLog(state, `${who}. Потери: ${result.attackerLoss} / ${result.defenderLoss} полков.`, 'battle');
  }

  state.lastBattle = {
    fromId,
    toId,
    ...result,
    attackerId,
    defenderId
  };

  checkVictory(world, state, balance);
  return result;
}

export function runAITurn(world, state, balance) {
  const summary = { attacks: 0, captures: 0, eliminations: 0, reinforcements: 0, recruits: 0 };

  for (const country of Object.values(state.countries)) {
    if (!country.ai || !country.alive) continue;
    if (state.status !== 'playing') break;

    const owned = getOwnedProvinceIds(state, country.id);
    if (owned.length === 0) continue;

    const border = owned.filter((id) => hasEnemyNeighbor(world, state, id, country.id));
    if (border.length === 0) continue;

    // Найм: крупные страны могут позволить себе больше пополнений за ход.
    const recruitAttempts = Math.min(4, 1 + Math.floor(country.income / 50));
    for (let attempt = 0; attempt < recruitAttempts; attempt += 1) {
      if (country.treasury < balance.economy.recruitCost) break;
      if (country.manpower < balance.economy.recruitManpower) break;
      if (!chance(state, 0.65)) continue;
      const target = chooseRecruitProvince(world, state, country, border);
      if (target) {
        const result = recruit(world, state, target, balance);
        if (result.ok) summary.recruits += 1;
      }
    }

    if (state.turn <= 1) continue;

    const aggression = AGGRESSION[country.aiProfile] ?? AGGRESSION.opportunist;
    const maxAttacks = Math.min(4, 1 + Math.floor(owned.length / 4));
    let attacks = 0;
    for (let slot = 0; slot < maxAttacks && state.status === 'playing'; slot += 1) {
      const candidates = collectAIAttackCandidates(world, state, country, owned, balance);
      candidates.sort((a, b) => b.score - a.score);
      const best = candidates[0];
      if (!best || best.score < 0.9 || !chance(state, aggression)) break;

      const result = attackProvince(world, state, best.fromId, best.toId, balance);
      if (!result.ok) break;
      attacks += 1;
      summary.attacks += 1;
      if (result.captured) summary.captures += 1;
    }

    if (attacks === 0) {
      const reinforced = reinforce(world, state, country, border, balance);
      if (reinforced) summary.reinforcements += 1;
    }

    if (state.countries[state.playerId]?.provinceCount === 0) {
      checkVictory(world, state, balance);
      break;
    }
  }

  if (summary.attacks > 0 || summary.captures > 0) {
    addLog(
      state,
      `Ход ИИ: атак — ${summary.attacks}, захвачено провинций — ${summary.captures}.`,
      'ai'
    );
  }

  return summary;
}

export function endTurn(world, state, balance) {
  if (state.status !== 'playing') {
    return { ok: false, reason: 'Партия завершена', summary: null };
  }

  const ai = runAITurn(world, state, balance);
  collectIncome(world, state, balance);
  state.turn += 1;

  for (const province of Object.values(state.provinces)) {
    province.moved = false;
  }

  refreshCountryStats(world, state, balance);
  checkVictory(world, state, balance);
  return { ok: true, ai, summary: ai };
}

export function checkVictory(world, state, balance) {
  if (state.status !== 'playing') return state.status;

  refreshCountryStats(world, state, balance);
  const player = state.countries[state.playerId];

  if (!player || player.provinceCount === 0) {
    state.status = 'lost';
    addLog(state, 'Ваша страна потеряла все провинции. Кампания окончена.', 'result');
    return state.status;
  }

  if (state.stats.playerShare >= balance.victoryShare) {
    state.status = 'won';
    addLog(
      state,
      `Победа: под вашим контролем ${Math.round(state.stats.playerShare * 100)}% провинций мира.`,
      'result'
    );
    return state.status;
  }

  if (
    state.stats.leaderId !== state.playerId &&
    state.stats.leaderShare >= balance.aiVictoryShare
  ) {
    state.status = 'lost';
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
  state.log.push({ turn: state.turn, text, kind });
  if (state.log.length > LOG_LIMIT) state.log.splice(0, state.log.length - LOG_LIMIT);
}

export function profileFor(countryId) {
  const hash = hashString(countryId) % 100;
  if (hash < 33) return 'aggressive';
  if (hash < 72) return 'opportunist';
  return 'defensive';
}

function collectAIAttackCandidates(world, state, country, owned, balance) {
  const candidates = [];
  for (const fromId of owned) {
    const source = state.provinces[fromId];
    if (source.moved || source.regiments < 3) continue;
    const from = world.provincesById.get(fromId);
    if (!from) continue;

    for (const toId of [...from.neighbors, ...from.seaNeighbors]) {
      const target = state.provinces[toId];
      if (!target || target.ownerId === country.id) continue;
      const check = canAttack(world, state, fromId, toId, balance);
      if (!check.ok) continue;

      const targetStatic = world.provincesById.get(toId);
      const defenders = target.regiments;
      const attackers = source.regiments - 1;
      const attackPower = attackers * balance.combat.attackPower *
        (check.sea ? 1 - balance.combat.seaAttackPenalty : 1);
      const terrain = balance.terrainDefense[targetStatic.terrain] ?? 1;
      const capital = targetStatic.isCapital ? 1 + balance.combat.capitalDefenseBonus : 1;
      const defensePower = Math.max(1, (defenders + 1) * balance.combat.defensePower * terrain * capital);
      candidates.push({ fromId, toId, score: attackPower / defensePower, sea: check.sea });
    }
  }
  return candidates;
}

function chooseRecruitProvince(world, state, country, border) {
  const capitalId = world.countriesById.get(country.id)?.capitalProvinceId;
  const capital = border.find((id) => id === capitalId);
  if (capital && state.provinces[capital].regiments <= 2) return capital;

  const sorted = [...border].sort(
    (a, b) => state.provinces[a].regiments - state.provinces[b].regiments
  );
  return sorted[0] ?? null;
}

function reinforce(world, state, country, border, balance) {
  for (const targetId of border) {
    const target = state.provinces[targetId];
    if (target.regiments > 2) continue;
    const province = world.provincesById.get(targetId);
    if (!province) continue;

    for (const neighborId of [...province.neighbors, ...province.seaNeighbors]) {
      const neighbor = state.provinces[neighborId];
      if (!neighbor || neighbor.ownerId !== country.id) continue;
      if (neighbor.moved || neighbor.regiments < 3) continue;

      neighbor.regiments -= 1;
      neighbor.moved = true;
      target.regiments += 1;
      target.moved = true;
      refreshCountryStats(world, state, balance);
      return true;
    }
  }
  return false;
}
