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
import {
  buildStructure,
  collectMonthlyIncome,
  recruitDivision
} from '../src/core/economy.js';
import { serializeSave, restoreGame } from '../src/core/save.js';
import { totalUnits } from '../src/core/units.js';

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

function stationaryArmy(state, countryId, ownerId = state.playerId) {
  return state.armies.find(
    (army) => army.ownerId === ownerId && army.countryId === countryId && !army.moving
  );
}

function infantry(count) {
  return { infantry: count, artillery: 0, motorized: 0, armor: 0 };
}

test('RNG детерминирован при одинаковом состоянии', () => {
  const left = { rngState: 123456 };
  const right = { rngState: 123456 };
  const a = Array.from({ length: 20 }, () => nextRandom(left));
  const b = Array.from({ length: 20 }, () => nextRandom(right));
  assert.deepEqual(a, b);
  assert.notEqual(a[0], a[1]);
});

test('createGame расставляет владельцев, армии, сооружения и ресурсы', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 42, balance: testBalance });

  assert.equal(state.territories.a.ownerId, 'a');
  assert.equal(state.territories.b.ownerId, 'b');
  assert.equal(state.territories.a.buildings.factory, 1);
  assert.equal(state.territories.a.buildings.mine, 1);
  assert.equal(state.territories.a.construction, null);

  const army = stationaryArmy(state, 'a');
  assert.equal(totalUnits(army.units), 3);
  assert.equal(army.units.infantry, 3);
  assert.equal(state.powers.a.income, 32);
  assert.equal(state.powers.a.upkeep, 3);
  assert.equal(state.powers.a.equipmentProduction, 7);
  assert.equal(state.stats.totalCountries, 4);
});

test('приказы: нужна своя армия минимум из двух дивизий и соседство', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 42, balance: testBalance });
  calmAI(state);
  const army = stationaryArmy(state, 'a');

  army.units = infantry(1);
  army.divisions = 1;
  const weak = orderAttack(world, state, army.id, 'b', testBalance);
  assert.equal(weak.ok, false);
  assert.match(weak.reason, /минимум 2/);

  army.units = infantry(3);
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

  state.territories.b.ownerId = 'a';
  state.armies = state.armies.filter((army) => army.ownerId !== 'b');
  state.armies.push({
    id: 'test-b',
    ownerId: 'a',
    countryId: 'b',
    units: infantry(1),
    divisions: 1,
    moving: null,
    readyAt: 0
  });

  const army = stationaryArmy(state, 'a');
  const result = orderMove(world, state, army.id, 'b', testBalance);
  assert.equal(result.ok, true);
  assert.equal(result.amount, 2);
  assert.equal(totalUnits(army.units), 1);

  advanceTime(world, state, testBalance, 1.2);
  assert.equal(totalUnits(stationaryArmy(state, 'b').units), 3);
  assert.equal(totalUnits(stationaryArmy(state, 'a').units), 1);
});

test('атака без защитников захватывает страну', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 7, balance: testBalance });
  calmAI(state);
  state.armies = state.armies.filter((army) => army.ownerId !== 'b');

  const army = stationaryArmy(state, 'a');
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

  const defender = stationaryArmy(state, 'b', 'b');
  defender.units = infantry(10);
  defender.divisions = 10;

  const army = stationaryArmy(state, 'a');
  const result = orderAttack(world, state, army.id, 'b', testBalance);
  assert.equal(result.ok, true);

  advanceTime(world, state, testBalance, 1.2);
  assert.equal(state.territories.b.ownerId, 'b');
  assert.equal(state.powers.a.countryCount, 1);
  assert.ok(totalUnits(stationaryArmy(state, 'a').units) >= 1);
  assert.ok(totalUnits(stationaryArmy(state, 'b', 'b').units) <= 10);
});

test('шаблоны дивизий: пехота, артиллерия, моторизованные и танки', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 42, balance: testBalance });
  calmAI(state);
  const power = state.powers.a;
  power.manpower = 500;
  power.equipment = 500;

  for (const templateId of ['infantry', 'artillery', 'motorized', 'armor']) {
    const result = recruitDivision(world, state, 'a', templateId, testBalance);
    assert.equal(result.ok, true, `${templateId}: ${result.reason}`);
  }

  const army = stationaryArmy(state, 'a');
  assert.equal(army.units.infantry, 4);
  assert.equal(army.units.artillery, 1);
  assert.equal(army.units.motorized, 1);
  assert.equal(army.units.armor, 1);
  assert.equal(totalUnits(army.units), 7);
  assert.equal(power.manpower, 400);
  assert.equal(power.equipment, 365);
});

test('экономика: доход, содержание, снаряжение и найм', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 42, balance: testBalance });
  calmAI(state);
  const power = state.powers.a;

  const treasury = power.treasury;
  const manpower = power.manpower;
  const equipment = power.equipment;
  collectMonthlyIncome(world, state, testBalance);

  assert.equal(power.income, 32);
  assert.equal(power.upkeep, 3);
  assert.equal(power.treasury, treasury + 29);
  assert.equal(power.manpower, manpower + 2);
  assert.equal(power.equipment, equipment + 7);

  power.manpower = 100;
  power.equipment = 100;
  const beforeDivisions = totalUnits(stationaryArmy(state, 'a').units);
  const result = recruitDivision(world, state, 'a', 'infantry', testBalance);
  assert.equal(result.ok, true);
  assert.equal(totalUnits(stationaryArmy(state, 'a').units), beforeDivisions + 1);
  assert.equal(power.manpower, 80);
  assert.equal(power.equipment, 85);
});

test('найм отклоняется без снаряжения', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 42, balance: testBalance });
  calmAI(state);
  state.powers.a.equipment = 0;
  const result = recruitDivision(world, state, 'a', 'infantry', testBalance);
  assert.equal(result.ok, false);
  assert.match(result.reason, /снаряжения/);
});

test('сооружения: шахта усиливает доход, завод — производство снаряжения', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 42, balance: testBalance });
  calmAI(state);
  const power = state.powers.a;
  power.treasury = 500;
  power.equipment = 500;

  const mine = buildStructure(world, state, 'a', 'mine', testBalance);
  assert.equal(mine.ok, true);
  assert.equal(state.territories.a.construction.type, 'mine');
  assert.equal(state.territories.a.construction.monthsLeft, 2);
  assert.equal(buildStructure(world, state, 'a', 'factory', testBalance).ok, false);

  advanceTime(world, state, testBalance, 2);
  assert.equal(state.territories.a.buildings.mine, 2);
  assert.equal(state.territories.a.construction, null);
  assert.equal(power.income, 34);

  const factory = buildStructure(world, state, 'a', 'factory', testBalance);
  assert.equal(factory.ok, true);
  advanceTime(world, state, testBalance, 3);
  assert.equal(state.territories.a.buildings.factory, 2);
  assert.equal(power.equipmentProduction, 9);
});

test('сохранение и загрузка возвращают то же состояние', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 7, balance: testBalance });
  calmAI(state);
  state.armies = state.armies.filter((army) => army.ownerId !== 'b');
  state.powers.a.treasury = 500;
  state.powers.a.equipment = 500;
  recruitDivision(world, state, 'a', 'armor', testBalance);
  buildStructure(world, state, 'a', 'mine', testBalance);

  const army = stationaryArmy(state, 'a');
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

  const army = stationaryArmy(state, 'a');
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
