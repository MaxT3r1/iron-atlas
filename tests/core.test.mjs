import test from 'node:test';
import assert from 'node:assert/strict';

import { nextRandom } from '../src/core/rng.js';
import { createGame, attackProvince, endTurn, moveTroops } from '../src/core/game.js';
import { collectIncome, recruit } from '../src/core/economy.js';
import { serializeSave, restoreGame } from '../src/core/save.js';

const balance = {
  startYear: 2026,
  monthsPerTurn: 1,
  victoryShare: 0.25,
  aiVictoryShare: 0.55,
  economy: {
    recruitCost: 25,
    recruitManpower: 20,
    regimentUpkeep: 1,
    maxRegimentsPerProvince: 12,
    startingTreasury: 25,
    startingTreasuryPerIncome: 1,
    startingManpowerBase: 20,
    startingManpowerPerMillion: 0.3,
    manpowerGrowthPerMillion: 0.08,
    minManpowerGrowth: 1
  },
  combat: {
    attackPower: 4,
    defensePower: 5,
    capitalDefenseBonus: 0.25,
    seaAttackPenalty: 0.3,
    maxRounds: 6,
    minAttackers: 2
  },
  terrainDefense: {
    plains: 1,
    forest: 1.15,
    hills: 1.2,
    mountains: 1.35,
    desert: 1.05,
    marsh: 1.15,
    urban: 1.25
  }
};

function makeWorld() {
  const countries = [
    { id: 'a', name: 'Альфа', population: 20_000_000, income: 10, capitalProvinceId: 'a1' },
    { id: 'b', name: 'Бета', population: 10_000_000, income: 6, capitalProvinceId: 'b1' },
    { id: 'c', name: 'Гамма', population: 5_000_000, income: 4, capitalProvinceId: 'c1' }
  ];

  const provinces = [
    {
      id: 'a1', name: 'А1', countryId: 'a', neighbors: ['a2', 'b1'], seaNeighbors: [],
      terrain: 'plains', isCapital: true, income: 4, regiments: 5, population: 8_000_000
    },
    {
      id: 'a2', name: 'А2', countryId: 'a', neighbors: ['a1', 'b2'], seaNeighbors: ['c1'],
      terrain: 'forest', isCapital: false, income: 3, regiments: 2, population: 6_000_000
    },
    {
      id: 'b1', name: 'Б1', countryId: 'b', neighbors: ['a1', 'b2'], seaNeighbors: [],
      terrain: 'hills', isCapital: true, income: 3, regiments: 1, population: 5_000_000
    },
    {
      id: 'b2', name: 'Б2', countryId: 'b', neighbors: ['a2', 'b1', 'c1'], seaNeighbors: [],
      terrain: 'plains', isCapital: false, income: 3, regiments: 2, population: 5_000_000
    },
    {
      id: 'c1', name: 'Ц1', countryId: 'c', neighbors: ['b2'], seaNeighbors: ['a2'],
      terrain: 'desert', isCapital: true, income: 4, regiments: 1, population: 5_000_000
    }
  ];

  return {
    countries,
    provinces,
    countriesById: new Map(countries.map((country) => [country.id, country])),
    provincesById: new Map(provinces.map((province) => [province.id, province]))
  };
}

test('RNG детерминирован при одинаковом состоянии', () => {
  const left = { rngState: 123456 };
  const right = { rngState: 123456 };
  const a = Array.from({ length: 20 }, () => nextRandom(left));
  const b = Array.from({ length: 20 }, () => nextRandom(right));
  assert.deepEqual(a, b);
  assert.notEqual(a[0], a[1]);
});

test('createGame расставляет владельцев и считает статистику', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 42, balance });
  assert.equal(state.provinces.a1.ownerId, 'a');
  assert.equal(state.provinces.b1.ownerId, 'b');
  assert.equal(state.stats.playerProvinces, 2);
  assert.equal(state.stats.totalProvinces, 5);
  assert.equal(state.countries.a.alive, true);
});

test('атака требует минимум три полка и соседства', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 42, balance });
  state.provinces.a1.regiments = 2;
  const weak = attackProvince(world, state, 'a1', 'b1', balance);
  assert.equal(weak.ok, false);
  assert.match(weak.reason, /минимум/);

  state.provinces.a1.regiments = 5;
  const far = attackProvince(world, state, 'a1', 'c1', balance);
  assert.equal(far.ok, false);
  assert.match(far.reason, /не граничат/);
});

test('бой детерминирован и меняет владельца при победе', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 7, balance });
  state.provinces.b1.regiments = 0;
  const result = attackProvince(world, state, 'a1', 'b1', balance);
  assert.equal(result.ok, true);
  assert.equal(result.captured, true);
  assert.equal(state.provinces.b1.ownerId, 'a');
  assert.equal(state.provinces.b1.regiments, result.attackerSurvivors);
  assert.equal(state.provinces.a1.regiments, 1);
});

test('неудачный бой возвращает выживших в исходную провинцию', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 99, balance });
  // Столица с горным гарнизоном должна выстоять против двух атакующих.
  state.provinces.a1.regiments = 3;
  world.provincesById.get('b1').terrain = 'mountains';
  state.provinces.b1.regiments = 8;
  const result = attackProvince(world, state, 'a1', 'b1', balance);
  assert.equal(result.ok, true);
  assert.equal(result.captured, false);
  assert.equal(state.provinces.b1.ownerId, 'b');
  assert.ok(state.provinces.a1.regiments >= 1);
});

test('переброска войск оставляет гарнизон и запрещает атаку своих', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 42, balance });
  state.provinces.a2.regiments = 2;
  const moved = moveTroops(world, state, 'a1', 'a2', balance);
  assert.equal(moved.ok, true);
  assert.equal(state.provinces.a1.regiments, 1);
  assert.equal(state.provinces.a2.regiments, 6);

  const enemy = moveTroops(world, state, 'a2', 'b1', balance);
  assert.equal(enemy.ok, false);
});

test('экономика: доход, содержание и найм', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 42, balance });
  state.countries.a.treasury = 100;
  state.countries.a.manpower = 50;

  const beforeTreasury = state.countries.a.treasury;
  collectIncome(world, state, balance);
  assert.equal(state.countries.a.income, 7);
  assert.equal(state.countries.a.upkeep, 7);
  assert.equal(state.countries.a.treasury, beforeTreasury);

  const recruited = recruit(world, state, 'a1', balance);
  assert.equal(recruited.ok, true);
  assert.equal(state.provinces.a1.regiments, 6);
  assert.equal(state.countries.a.treasury, 75);
  assert.equal(state.countries.a.manpower, 31);
});

test('найм отклоняется без казны', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 42, balance });
  state.countries.a.treasury = 0;
  const result = recruit(world, state, 'a1', balance);
  assert.equal(result.ok, false);
  assert.match(result.reason, /казны/);
});

test('сохранение и загрузка возвращают то же состояние', () => {
  const world = makeWorld();
  const state = createGame(world, { playerId: 'a', seed: 7, balance });
  state.provinces.b1.regiments = 0;
  attackProvince(world, state, 'a1', 'b1', balance);
  state.countries.a.treasury = 123;

  const save = serializeSave(state);
  const restored = restoreGame(world, save, balance);
  assert.ok(restored);
  assert.deepEqual(serializeSave(restored), save);
});

test('ИИ детерминирован при одинаковом seed', () => {
  const world = makeWorld();
  const left = createGame(world, { playerId: 'a', seed: 31415, balance });
  const right = createGame(world, { playerId: 'a', seed: 31415, balance });
  endTurn(world, left, balance);
  endTurn(world, right, balance);
  assert.deepEqual(serializeSave(left), serializeSave(right));
});

test('победа наступает при достижении доли провинций', () => {
  const world = makeWorld();
  const custom = { ...balance, victoryShare: 0.5 };
  const state = createGame(world, { playerId: 'a', seed: 7, balance: custom });
  state.provinces.b1.regiments = 0;
  attackProvince(world, state, 'a1', 'b1', custom);
  assert.equal(state.status, 'won');
});

test('уничтожение последней провинции выводит страну из войны', () => {
  const world = makeWorld();
  world.provincesById.get('b1').neighbors = ['a1'];
  const custom = { ...balance, victoryShare: 1 };
  const state = createGame(world, { playerId: 'a', seed: 7, balance: custom });
  state.provinces.b1.regiments = 0;
  // Захватываем Б1 и Б2, чтобы у Беты не осталось провинций.
  attackProvince(world, state, 'a1', 'b1', custom);
  state.provinces.a2.regiments = 5;
  state.provinces.a2.moved = false;
  attackProvince(world, state, 'a2', 'b2', custom);
  assert.equal(state.countries.b.provinceCount, 0);
  assert.equal(state.countries.b.alive, false);
});
