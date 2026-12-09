// Сохранение партии. В localStorage лежит только динамика: владельцы,
// полки, казна и журнал. Геометрия и справочники остаются в data/world.

import { createGame } from './game.js';
import { refreshCountryStats } from './economy.js';

export const SAVE_KEY = 'iron-atlas-save-v1';
export const SAVE_VERSION = 1;

export function serializeSave(state) {
  return {
    version: SAVE_VERSION,
    seed: state.seed,
    rngState: state.rngState,
    turn: state.turn,
    playerId: state.playerId,
    status: state.status,
    log: state.log.slice(-80),
    countries: Object.fromEntries(
      Object.entries(state.countries).map(([id, country]) => [
        id,
        {
          treasury: country.treasury,
          manpower: country.manpower,
          alive: country.alive,
          capitalLost: country.capitalLost
        }
      ])
    ),
    provinces: Object.fromEntries(
      Object.entries(state.provinces).map(([id, province]) => [
        id,
        {
          ownerId: province.ownerId,
          regiments: province.regiments,
          moved: province.moved
        }
      ])
    )
  };
}

export function restoreGame(world, save, balance) {
  if (!save || save.version !== SAVE_VERSION) return null;
  if (!world.countriesById.has(save.playerId)) return null;

  const state = createGame(world, {
    playerId: save.playerId,
    seed: Number(save.seed) >>> 0,
    balance
  });

  if (Number.isFinite(Number(save.rngState))) state.rngState = Number(save.rngState) >>> 0;
  if (Number.isFinite(Number(save.turn)) && Number(save.turn) >= 1) state.turn = Math.floor(Number(save.turn));
  if (save.status === 'won' || save.status === 'lost') state.status = save.status;
  if (Array.isArray(save.log)) state.log = save.log.slice(-80);

  for (const [id, saved] of Object.entries(save.countries ?? {})) {
    const country = state.countries[id];
    if (!country) continue;
    if (Number.isFinite(Number(saved.treasury))) country.treasury = Number(saved.treasury);
    if (Number.isFinite(Number(saved.manpower))) country.manpower = Math.max(0, Number(saved.manpower));
    country.capitalLost = Boolean(saved.capitalLost);
  }

  for (const province of world.provinces) {
    const saved = save.provinces?.[province.id];
    if (!saved) return null;
    const dynamic = state.provinces[province.id];
    if (!dynamic || !state.countries[saved.ownerId]) return null;
    dynamic.ownerId = saved.ownerId;
    const regiments = Number(saved.regiments);
    dynamic.regiments = Number.isFinite(regiments)
      ? Math.max(0, Math.round(regiments))
      : province.regiments;
    dynamic.moved = Boolean(saved.moved);
  }

  refreshCountryStats(world, state, balance);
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
      turn: Number(save.turn) || 1,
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
