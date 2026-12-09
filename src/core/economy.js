// Экономика реального времени: доход, содержание дивизий, людские ресурсы,
// снаряжение, стройки и найм. Все начисления происходят раз в игровой месяц.

import {
  addUnits,
  detachUnits,
  emptyUnits,
  templateOf,
  totalUnits,
  unitUpkeep
} from './units.js';

export function emptyBuildings() {
  return { factory: 0, mine: 0, power: 0 };
}

export function startingBuildingsFor(country, balance) {
  const start = balance.buildings?.starting;
  if (!start) return emptyBuildings();
  const income = country.income ?? 0;
  return {
    factory: Math.min(start.maxFactory ?? 4, Math.max(0, Math.floor(income / (start.factoryPerIncome ?? 20)))),
    mine: Math.min(start.maxMine ?? 3, Math.max(0, Math.floor(income / (start.minePerIncome ?? 25)))),
    power: income >= (start.powerIncomeThreshold ?? 60) ? (start.maxPower ?? 1) : 0
  };
}

export function buildingCount(territory) {
  const buildings = territory?.buildings;
  if (!buildings) return 0;
  return (buildings.factory ?? 0) + (buildings.mine ?? 0) + (buildings.power ?? 0);
}

export function refreshPowerStats(world, state, balance) {
  for (const power of Object.values(state.powers)) {
    power.countryCount = 0;
    power.income = 0;
    power.population = 0;
    power.divisions = 0;
    power.upkeep = 0;
    power.factoryCount = 0;
    power.mineCount = 0;
    power.powerCount = 0;
    power.equipmentProduction = 0;
  }

  const buildingTypes = balance.buildings?.types ?? {};
  for (const [countryId, territory] of Object.entries(state.territories)) {
    const power = state.powers[territory.ownerId];
    const country = world.countriesById.get(countryId);
    if (!power || !country) continue;

    const buildings = territory.buildings ?? emptyBuildings();
    power.countryCount += 1;
    power.income += country.income ?? 0;
    power.income += (buildings.mine ?? 0) * (buildingTypes.mine?.incomePerMonth ?? 0);
    power.income += (buildings.power ?? 0) * (buildingTypes.power?.incomePerMonth ?? 0);
    power.population += country.population ?? 0;
    power.factoryCount += buildings.factory ?? 0;
    power.mineCount += buildings.mine ?? 0;
    power.powerCount += buildings.power ?? 0;
  }

  for (const army of state.armies) {
    const total = totalUnits(army.units);
    if (total <= 0) continue;
    const power = state.powers[army.ownerId];
    if (!power) continue;
    power.divisions += total;
    power.upkeep += unitUpkeep(army.units, balance);
  }

  for (const power of Object.values(state.powers)) {
    const baseEquipment = Math.max(
      balance.economy.minEquipmentProduction ?? 1,
      Math.round((power.income ?? 0) * (balance.economy.equipmentProductionPerIncome ?? 0.15))
    );
    const factoryEquipment =
      power.factoryCount * (buildingTypes.factory?.equipmentPerMonth ?? 0) +
      power.powerCount * (buildingTypes.power?.equipmentPerMonth ?? 0);
    power.equipmentProduction = baseEquipment + factoryEquipment;
    power.alive = power.countryCount > 0;
    power.netIncome = power.income - power.upkeep;
  }

  const total = world.countries.length;
  let leaderId = state.playerId;
  let leaderCount = -1;
  for (const power of Object.values(state.powers)) {
    if (power.countryCount > leaderCount) {
      leaderCount = power.countryCount;
      leaderId = power.id;
    }
  }

  const player = state.powers[state.playerId];
  state.stats = {
    totalCountries: total,
    playerCountries: player?.countryCount ?? 0,
    playerShare: total > 0 ? (player?.countryCount ?? 0) / total : 0,
    playerDivisions: player?.divisions ?? 0,
    leaderId,
    leaderShare: total > 0 ? Math.max(0, leaderCount) / total : 0
  };
}

export function collectMonthlyIncome(world, state, balance) {
  const events = [];

  // Сначала завершаем стройки, чтобы новые здания работали уже в этом месяце.
  for (const [countryId, territory] of Object.entries(state.territories)) {
    const construction = territory.construction;
    if (!construction) continue;
    construction.monthsLeft -= 1;
    if (construction.monthsLeft > 0) continue;

    const type = construction.type;
    territory.buildings[type] = (territory.buildings[type] ?? 0) + 1;
    territory.construction = null;
    events.push({
      type: 'construction',
      countryId,
      ownerId: territory.ownerId,
      buildingType: type
    });
  }

  refreshPowerStats(world, state, balance);

  for (const power of Object.values(state.powers)) {
    if (!power.alive) continue;

    const available = power.treasury + power.income;
    let removed = 0;
    while (power.upkeep > available && power.divisions > 0) {
      const removedNow = disbandDivisions(state, power.id, 1);
      if (removedNow <= 0) break;
      removed += removedNow;
      refreshPowerStats(world, state, balance);
    }
    if (removed > 0) {
      events.push({ type: 'disband', powerId: power.id, count: removed });
    }

    power.treasury = Math.max(0, Math.round(available - power.upkeep));

    const growth = Math.max(
      balance.economy.minManpowerGrowth ?? 1,
      Math.round(
        ((power.population ?? 0) / 1_000_000) *
          (balance.economy.manpowerGrowthPerMillion ?? 0.08)
      )
    );
    power.manpower = Math.max(0, Math.round(power.manpower + growth));
    power.equipment = Math.max(0, Math.round(power.equipment + power.equipmentProduction));
  }

  return { events };
}

export function disbandDivisions(state, powerId, count) {
  let remaining = count;
  const armies = state.armies
    .filter((army) => army.ownerId === powerId && totalUnits(army.units) > 0)
    .sort((a, b) => totalUnits(b.units) - totalUnits(a.units));

  for (const army of armies) {
    if (remaining <= 0) break;
    const take = Math.min(totalUnits(army.units), remaining);
    detachUnits(army.units, take);
    army.divisions = totalUnits(army.units);
    remaining -= take;
  }

  // Армии в пути без дивизий исчезают; гарнизоны с нулём остаются,
  // чтобы в стране можно было снова нанять дивизию.
  state.armies = state.armies.filter(
    (army) => totalUnits(army.units) > 0 || !army.moving
  );
  return count - remaining;
}

export function getStationaryArmy(state, countryId, ownerId) {
  return state.armies.find(
    (army) => !army.moving && army.countryId === countryId && army.ownerId === ownerId
  ) ?? null;
}

export function recruitDivision(world, state, countryId, templateId, balance) {
  if (state.status !== 'playing') return { ok: false, reason: 'Кампания завершена' };

  const territory = state.territories[countryId];
  const power = state.powers[territory?.ownerId];
  if (!territory || !power) return { ok: false, reason: 'Страна не найдена' };
  if (!power.alive) return { ok: false, reason: 'Держава уничтожена' };

  const template = templateOf(balance, templateId);
  if (!template) return { ok: false, reason: 'Неизвестный шаблон дивизии' };

  const manpowerCost = template.manpower ?? 20;
  const equipmentCost = template.equipment ?? 15;
  if (power.manpower < manpowerCost) {
    return { ok: false, reason: `Не хватает людей: нужно ${manpowerCost}` };
  }
  if (power.equipment < equipmentCost) {
    return { ok: false, reason: `Не хватает снаряжения: нужно ${equipmentCost}` };
  }

  let army = state.armies.find(
    (item) => item.ownerId === power.id && item.countryId === countryId && !item.moving
  );
  const max = balance.economy.maxDivisionsPerCountry ?? 12;
  if (army && totalUnits(army.units) >= max) {
    return { ok: false, reason: `В стране уже ${max} дивизий — предел` };
  }

  if (!army) {
    army = {
      id: `army-${state.nextArmyId++}`,
      ownerId: power.id,
      countryId,
      units: emptyUnits(),
      divisions: 0,
      moving: null,
      readyAt: 0
    };
    state.armies.push(army);
  }

  power.manpower = Math.max(0, power.manpower - manpowerCost);
  power.equipment = Math.max(0, power.equipment - equipmentCost);
  addUnits(army.units, { [templateId]: 1 });
  army.divisions = totalUnits(army.units);
  refreshPowerStats(world, state, balance);

  return {
    ok: true,
    countryId,
    templateId,
    divisions: army.divisions,
    armyId: army.id
  };
}

export function buildStructure(world, state, countryId, type, balance) {
  if (state.status !== 'playing') return { ok: false, reason: 'Кампания завершена' };

  const territory = state.territories[countryId];
  const power = state.powers[territory?.ownerId];
  if (!territory || !power) return { ok: false, reason: 'Страна не найдена' };
  if (!power.alive) return { ok: false, reason: 'Держава уничтожена' };

  const config = balance.buildings?.types?.[type];
  if (!config) return { ok: false, reason: 'Неизвестное сооружение' };
  if (territory.construction) {
    return { ok: false, reason: 'В стране уже идёт строительство' };
  }

  const max = balance.buildings?.maxPerCountry ?? 10;
  if (buildingCount(territory) >= max) {
    return { ok: false, reason: `В стране уже ${max} сооружений — предел` };
  }

  const treasuryCost = config.treasury ?? 0;
  const equipmentCost = config.equipment ?? 0;
  if (power.treasury < treasuryCost) {
    return { ok: false, reason: `Не хватает казны: нужно ${treasuryCost}` };
  }
  if (power.equipment < equipmentCost) {
    return { ok: false, reason: `Не хватает снаряжения: нужно ${equipmentCost}` };
  }

  power.treasury = Math.max(0, power.treasury - treasuryCost);
  power.equipment = Math.max(0, power.equipment - equipmentCost);
  territory.construction = {
    type,
    monthsLeft: config.months ?? 1,
    totalMonths: config.months ?? 1
  };

  return {
    ok: true,
    countryId,
    type,
    months: config.months ?? 1,
    treasuryCost,
    equipmentCost
  };
}
