// Экономика реального времени: доход, содержание дивизий, людские ресурсы,
// снаряжение и найм. Все начисления происходят раз в игровой месяц.

export function refreshPowerStats(world, state, balance) {
  for (const power of Object.values(state.powers)) {
    power.countryCount = 0;
    power.income = 0;
    power.population = 0;
    power.divisions = 0;
    power.upkeep = 0;
  }

  for (const [countryId, territory] of Object.entries(state.territories)) {
    const power = state.powers[territory.ownerId];
    const country = world.countriesById.get(countryId);
    if (!power || !country) continue;
    power.countryCount += 1;
    power.income += country.income ?? 0;
    power.population += country.population ?? 0;
  }

  const upkeepPerDivision = balance.economy.divisionUpkeep ?? 1;
  for (const army of state.armies) {
    if (!army.divisions) continue;
    const power = state.powers[army.ownerId];
    if (!power) continue;
    power.divisions += army.divisions;
    power.upkeep += army.divisions * upkeepPerDivision;
  }

  for (const power of Object.values(state.powers)) {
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
  refreshPowerStats(world, state, balance);
  const events = [];
  const upkeepPerDivision = balance.economy.divisionUpkeep ?? 1;

  for (const power of Object.values(state.powers)) {
    if (!power.alive) continue;

    const available = power.treasury + power.income;
    const maxDivisions = upkeepPerDivision > 0
      ? Math.floor(available / upkeepPerDivision)
      : power.divisions;

    if (power.divisions > maxDivisions) {
      const removed = disbandDivisions(state, power.id, power.divisions - maxDivisions);
      if (removed > 0) {
        events.push({ type: 'disband', powerId: power.id, count: removed });
        refreshPowerStats(world, state, balance);
      }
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

    const equipmentGain = Math.max(
      balance.economy.minEquipmentProduction ?? 1,
      Math.round(
        (power.income ?? 0) * (balance.economy.equipmentProductionPerIncome ?? 0.15)
      )
    );
    power.equipment = Math.max(0, Math.round(power.equipment + equipmentGain));
  }

  return { events };
}

export function disbandDivisions(state, powerId, count) {
  let remaining = count;
  const armies = state.armies
    .filter((army) => army.ownerId === powerId && army.divisions > 0)
    .sort((a, b) => b.divisions - a.divisions);

  for (const army of armies) {
    if (remaining <= 0) break;
    const take = Math.min(army.divisions, remaining);
    army.divisions -= take;
    remaining -= take;
  }

  // Армии в пути без дивизий исчезают; гарнизоны с нулём остаются,
  // чтобы в стране можно было снова нанять дивизию.
  state.armies = state.armies.filter((army) => army.divisions > 0 || !army.moving);
  return count - remaining;
}

export function getStationaryArmy(state, countryId, ownerId) {
  return state.armies.find(
    (army) => !army.moving && army.countryId === countryId && army.ownerId === ownerId
  ) ?? null;
}

export function recruitDivision(world, state, countryId, balance) {
  if (state.status !== 'playing') return { ok: false, reason: 'Кампания завершена' };

  const territory = state.territories[countryId];
  const power = state.powers[territory?.ownerId];
  if (!territory || !power) return { ok: false, reason: 'Страна не найдена' };
  if (!power.alive) return { ok: false, reason: 'Держава уничтожена' };

  const manpowerCost = balance.economy.divisionManpower ?? 20;
  const equipmentCost = balance.economy.divisionEquipment ?? 15;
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
  if (army && army.divisions >= max) {
    return { ok: false, reason: `В стране уже ${max} дивизий — предел` };
  }

  if (!army) {
    army = {
      id: `army-${state.nextArmyId++}`,
      ownerId: power.id,
      countryId,
      divisions: 0,
      moving: null,
      readyAt: 0
    };
    state.armies.push(army);
  }

  power.manpower = Math.max(0, power.manpower - manpowerCost);
  power.equipment = Math.max(0, power.equipment - equipmentCost);
  army.divisions += 1;
  refreshPowerStats(world, state, balance);

  return { ok: true, countryId, divisions: army.divisions, armyId: army.id };
}
