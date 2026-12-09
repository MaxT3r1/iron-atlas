import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { nextRandom } from '../src/core/rng.js';
import {
  advanceTime,
  createGame,
  getDefendingDivisions,
  orderAttack,
  orderMove,
  setSpeed,
  togglePause
} from '../src/core/game.js';
import { collectMonthlyIncome, recruitDivision } from '../src/core/economy.js';
import { serializeSave, restoreGame } from '../src/core/save.js';

const baseBalance = JSON.parse(
  fs.readFileSync(new URL('../data/balance.json', import.meta.url), 'utf8')
);

const testBalance = {
  ...baseBalance,
  victoryShare: 1,
  aiVictoryShare: 1,
  army: {
    ...baseBalance.army,
    startingDivisions: 3
  }
};

function makeWorld() {
  const countries = [
    {
      id: 'a', iso: 'AA', name: 'Альфа', nameEn: 'Alpha', color: '#4d533f',
      population: 20_000_000, income: 30, terrain: 'plains',
      neighbors: ['b'], seaNeighbors: [], playable: true
    },
    {
      id: 'b', iso: 'BB', name: 'Бета', nameEn: 'Beta', color: '#3d4f5e',
      population: 10_000_000, income: 10, terrain: 'hills',
      neighbors: ['a', 'c'], seaNeighbors: [], playable: true
    },
    {
      id: 'c', iso: 'CC', name: 'Гамма', nameEn: 'Gamma', color: '#5a4d3e',
      population: 5_000_000, income: 5, terrain: 'desert',
      neighbors: ['b', 'd'], seaNeighbors: [], playable: true
    },
    {
      id: 'd', iso: 'DD', name: 'Дельта', nameEn: 'Delta', color: '#42505f',
      population: 2_000_000, income: 2, terrain: 'forest',
      neighbors: ['c'], seaNeighbors: ['a'], playable: true
    }
  ];

  return {
    countries,
    countriesById: new Map(countries.map((country) => [country.id, country]))
  };
}

function calmAI(state) {
  for (const power of Object.values(state.powers)) power.ai = false;
}

function playerArmy(state, countryId = 'a') {
  return state.armies.find(
    (army) => army.ownerId === state.playerId && army.countryId === countryId && !army.moving
  );
}

test('RNG детерминирован при одинаковом состоянии', () => {
  const left = { rngState: 123456 };
  const right = { rngState: 123456 };
  const a = Array.from({ length: 20 }, () => nextRandom(left));
  const b = Array.from({ length: 20 }, () => nextRandom(right));
  assert.deepEqual(a, b);
  assert.notEqual(a[0], a[1]);
});

test('createGame расставляет владельцев, армии и ресурсы', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 42, balance: testBalance });

  assert.equal(state.territories.a.ownerId, 'a');
  assert.equal(state.territories.b.ownerId, 'b');
  assert.equal(state.stats.playerCountries, 1);
  assert.equal(state.stats.totalCountries, 4);
  assert.equal(state.powers.a.alive, true);
  assert.equal(state.powers.a.income, 30);
  assert.equal(state.powers.a.divisions, 3);
  assert.equal(playerArmy(state).divisions, 3);
  assert.ok(state.powers.a.manpower >= 26);
  assert.ok(state.powers.a.equipment >= 18);
});

test('приказы: нужна своя армия минимум из двух дивизий и соседство', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 42, balance: testBalance });
  calmAI(state);
  const army = playerArmy(state);

  army.divisions = 1;
  const weak = orderAttack(world, state, army.id, 'b', testBalance);
  assert.equal(weak.ok, false);
  assert.match(weak.reason, /минимум 2/);

  army.divisions = 3;
  const far = orderAttack(world, state, army.id, 'd', testBalance);
  assert.equal(far.ok, false);
  assert.match(far.reason, /не граничат/);

  const own = orderMove(world, state, army.id, 'b', testBalance);
  assert.equal(own.ok, false);
  assert.match(own.reason, /противнику/);
});

test('переброска: одна дивизия остаётся, остальные идут в свою страну', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 42, balance: testBalance });
  calmAI(state);

  // Делаем Бету своей и ставим туда гарнизон.
  state.territories.b.ownerId = 'a';
  state.armies = state.armies.filter((army) => army.ownerId !== 'b');
  state.armies.push({
    id: 'test-b',
    ownerId: 'a',
    countryId: 'b',
    divisions: 1,
    moving: null,
    readyAt: 0
  });

  const army = playerArmy(state, 'a');
  const result = orderMove(world, state, army.id, 'b', testBalance);
  assert.equal(result.ok, true);
  assert.equal(result.amount, 2);
  assert.equal(army.divisions, 1);
  assert.equal(state.armies.find((item) => item.id === 'test-b').divisions, 1);

  advanceTime(world, state, testBalance, 1.2);
  assert.equal(state.armies.find((item) => item.id === 'test-b').divisions, 3);
  assert.equal(playerArmy(state, 'a').divisions, 1);
});

test('атака без защитников захватывает страну', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 7, balance: testBalance });
  calmAI(state);
  state.armies = state.armies.filter((army) => army.ownerId !== 'b');

  const army = playerArmy(state);
  const result = orderAttack(world, state, army.id, 'b', testBalance);
  assert.equal(result.ok, true);
  assert.equal(result.amount, 2);

  advanceTime(world, state, testBalance, 1.2);
  assert.equal(state.territories.b.ownerId, 'a');
  assert.equal(state.powers.a.countryCount, 2);
  assert.equal(getDefendingDivisions(state, 'b'), 2);
  assert.equal(state.powers.b.countryCount, 0);
  assert.equal(state.powers.b.alive, false);
});

test('неудачный бой возвращает выживших и не меняет владельца', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 99, balance: testBalance });
  calmAI(state);
  world.countriesById.get('b').terrain = 'mountains';

  const defender = state.armies.find((army) => army.ownerId === 'b');
  defender.divisions = 10;

  const army = playerArmy(state);
  const result = orderAttack(world, state, army.id, 'b', testBalance);
  assert.equal(result.ok, true);

  advanceTime(world, state, testBalance, 1.2);
  assert.equal(state.territories.b.ownerId, 'b');
  assert.equal(state.powers.a.countryCount, 1);
  assert.ok(playerArmy(state, 'a').divisions >= 1);
  assert.ok(defender.divisions <= 10);
});

test('экономика: доход, содержание, снаряжение и найм дивизии', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 42, balance: testBalance });
  calmAI(state);
  const power = state.powers.a;

  const treasury = power.treasury;
  const manpower = power.manpower;
  const equipment = power.equipment;
  collectMonthlyIncome(world, state, testBalance);

  assert.equal(power.income, 30);
  assert.equal(power.upkeep, 3);
  assert.equal(power.treasury, treasury + 27);
  assert.equal(power.manpower, manpower + 2);
  assert.equal(power.equipment, equipment + 5);

  power.manpower = 100;
  power.equipment = 100;
  const beforeDivisions = playerArmy(state).divisions;
  const result = recruitDivision(world, state, 'a', testBalance);
  assert.equal(result.ok, true);
  assert.equal(playerArmy(state).divisions, beforeDivisions + 1);
  assert.equal(power.manpower, 80);
  assert.equal(power.equipment, 85);
});

test('найм отклоняется без снаряжения', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 42, balance: testBalance });
  calmAI(state);
  state.powers.a.equipment = 0;
  const result = recruitDivision(world, state, 'a', testBalance);
  assert.equal(result.ok, false);
  assert.match(result.reason, /снаряжения/);
});

test('сохранение и загрузка возвращают то же состояние', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 7, balance: testBalance });
  calmAI(state);
  state.armies = state.armies.filter((army) => army.ownerId !== 'b');
  const army = playerArmy(state);
  orderAttack(world, state, army.id, 'b', testBalance);
  advanceTime(world, state, testBalance, 1.2);
  state.powers.a.treasury = 123;

  const save = serializeSave(state);
  const restored = restoreGame(world, save, testBalance);
  assert.ok(restored);
  assert.deepEqual(serializeSave(restored), save);
});

test('ИИ детерминирован при одинаковом seed', () => {
  const world = makeWorld();
  const left = createGame(world, { playerId: 'a', seed: 31415, balance: testBalance });
  const right = createGame(world, { playerId: 'a', seed: 31415, balance: testBalance });
  advanceTime(world, left, testBalance, 3);
  advanceTime(world, right, testBalance, 3);
  assert.deepEqual(serializeSave(left), serializeSave(right));
});

test('победа наступает при достижении доли стран', () => {
  const world = makeWorld();
  const custom = { ...testBalance, victoryShare: 0.5 };
  const state = createGame(world, { playerId: 'a', seed: 7, balance: custom });
  calmAI(state);
  state.armies = state.armies.filter((army) => army.ownerId !== 'b');

  const army = playerArmy(state);
  orderAttack(world, state, army.id, 'b', custom);
  advanceTime(world, state, custom, 1.2);
  assert.equal(state.status, 'won');
  assert.equal(state.speed, 0);
});

test('время: пауза и скорости переключаются', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 42, balance: testBalance });
  assert.equal(state.speed, 1);
  assert.equal(togglePause(state), 0);
  assert.equal(togglePause(state), 1);
  assert.equal(setSpeed(state, 4), 4);
  assert.equal(setSpeed(state, 0), 0);
  assert.equal(togglePause(state), 4);
});
