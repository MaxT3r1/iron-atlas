// Сохранение партии. В localStorage лежат только динамика: владельцы стран,
// армии, сооружения, ресурсы и журнал. Геометрия и справочники остаются в data/world.

import { createGame } from './game.js';
import { emptyBuildings, refreshPowerStats } from './economy.js';
import { UNIT_TYPES, totalUnits } from './units.js';

export const SAVE_KEY = 'iron-atlas-save-v4';
export const SAVE_VERSION = 4;

export function serializeSave(state) {
  return {
    version: SAVE_VERSION,
    seed: state.seed,
    rngState: state.rngState,
    time: state.time,
    monthAccumulator: state.monthAccumulator,
    playerId: state.playerId,
    status: state.status,
    nextArmyId: state.nextArmyId,
    log: state.log.slice(-100),
    powers: Object.fromEntries(
      Object.entries(state.powers).map(([id, power]) => [
        id,
        {
          treasury: power.treasury,
          manpower: power.manpower,
          equipment: power.equipment,
          alive: power.alive
        }
      ])
    ),
    territories: Object.fromEntries(
      Object.entries(state.territories).map(([id, territory]) => [
        id,
        {
          ownerId: territory.ownerId,
          buildings: { ...(territory.buildings ?? emptyBuildings()) },
          construction: territory.construction ? { ...territory.construction } : null
        }
      ])
    ),
    armies: state.armies.map((army) => ({
      id: army.id,
      ownerId: army.ownerId,
      countryId: army.countryId,
      units: { ...army.units },
      moving: army.moving ? { ...army.moving } : null,
      readyAt: army.readyAt ?? 0
    }))
  };
}

export function restoreGame(world, save, balance) {
  if (!save || save.version !== SAVE_VERSION) return null;
  if (!world.countriesById.has(save.playerId)) return null;
  if (!Number.isFinite(Number(save.time)) || Number(save.time) < 1) return null;

  const state = createGame(world, {
    playerId: save.playerId,
    seed: Number(save.seed) >>> 0,
    balance
  });

  if (Number.isFinite(Number(save.rngState))) state.rngState = Number(save.rngState) >>> 0;
  state.time = Number(save.time);
  state.monthAccumulator = Number.isFinite(Number(save.monthAccumulator))
    ? Math.max(0, Math.min(0.999, Number(save.monthAccumulator)))
    : 0;
  state.speed = 0;
  state.lastSpeed = 1;
  if (save.status === 'won' || save.status === 'lost') state.status = save.status;
  if (Array.isArray(save.log)) state.log = save.log.slice(-100);
  if (Number.isFinite(Number(save.nextArmyId))) state.nextArmyId = Number(save.nextArmyId);

  for (const [id, saved] of Object.entries(save.powers ?? {})) {
    const power = state.powers[id];
    if (!power) continue;
    if (Number.isFinite(Number(saved.treasury))) power.treasury = Math.max(0, Number(saved.treasury));
    if (Number.isFinite(Number(saved.manpower))) power.manpower = Math.max(0, Number(saved.manpower));
    if (Number.isFinite(Number(saved.equipment))) power.equipment = Math.max(0, Number(saved.equipment));
    power.alive = Boolean(saved.alive);
  }

  for (const [id, saved] of Object.entries(save.territories ?? {})) {
    const territory = state.territories[id];
    if (!territory || !saved || !state.powers[saved.ownerId]) return null;
    territory.ownerId = saved.ownerId;
    territory.buildings = {
      factory: Math.max(0, Math.floor(Number(saved.buildings?.factory) || 0)),
      mine: Math.max(0, Math.floor(Number(saved.buildings?.mine) || 0)),
      power: Math.max(0, Math.floor(Number(saved.buildings?.power) || 0))
    };

    if (saved.construction) {
      const type = saved.construction.type;
      const monthsLeft = Math.floor(Number(saved.construction.monthsLeft));
      if (!balance.buildings?.types?.[type] || !Number.isFinite(monthsLeft) || monthsLeft < 0) {
        return null;
      }
      territory.construction = {
        type,
        monthsLeft,
        totalMonths: Math.max(monthsLeft, Math.floor(Number(saved.construction.totalMonths) || monthsLeft))
      };
    } else {
      territory.construction = null;
    }
  }

  if (Array.isArray(save.armies)) {
    const armies = [];
    for (const saved of save.armies) {
      if (!saved || !state.powers[saved.ownerId]) return null;
      if (!world.countriesById.has(saved.countryId)) return null;

      const units = {};
      for (const type of UNIT_TYPES) {
        const count = Number(saved.units?.[type]);
        if (!Number.isFinite(count) || count < 0) return null;
        units[type] = Math.floor(count);
      }

      let moving = null;
      if (saved.moving) {
        if (!world.countriesById.has(saved.moving.fromId)) return null;
        if (!world.countriesById.has(saved.moving.toId)) return null;
        const progress = Number(saved.moving.progress);
        if (!Number.isFinite(progress) || progress < 0 || progress > 1) return null;
        moving = {
          fromId: saved.moving.fromId,
          toId: saved.moving.toId,
          progress,
          sea: Boolean(saved.moving.sea),
          duration: Number.isFinite(Number(saved.moving.duration))
            ? Number(saved.moving.duration)
            : undefined
        };
      }

      armies.push({
        id: String(saved.id),
        ownerId: saved.ownerId,
        countryId: saved.countryId,
        units,
        divisions: totalUnits(units),
        moving,
        readyAt: Number.isFinite(Number(saved.readyAt)) ? Number(saved.readyAt) : 0
      });
    }
    state.armies = armies;
  }

  refreshPowerStats(world, state, balance);
  return state;
}

export function saveToStorage(state) {
  if (typeof localStorage === 'undefined') return false;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(serializeSave(state)));
    return true;
  } catch {
    return false;
  }
}

export function loadFromStorage(world, balance) {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    return restoreGame(world, JSON.parse(raw), balance);
  } catch {
    return null;
  }
}

export function readSaveSummary() {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const save = JSON.parse(raw);
    if (!save || save.version !== SAVE_VERSION || !save.playerId) return null;
    return {
      playerId: save.playerId,
      time: Number(save.time) || 1,
      status: save.status ?? 'playing'
    };
  } catch {
    return null;
  }
}

export function hasSavedGame() {
  return Boolean(readSaveSummary());
}

export function clearSavedGame() {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    // Приватный режим или запрет хранилища — не критично для игры.
  }
}
