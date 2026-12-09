// Экономика: доход, содержание, людские ресурсы и найм.

export function refreshCountryStats(world, state, balance) {
  for (const country of Object.values(state.countries)) {
    country.provinceCount = 0;
    country.income = 0;
    country.upkeep = 0;
    country.regiments = 0;
    country.population = 0;
    country.alive = false;
  }

  for (const [provinceId, dynamic] of Object.entries(state.provinces)) {
    const country = state.countries[dynamic.ownerId];
    const province = world.provincesById.get(provinceId);
    if (!country || !province) continue;
    country.provinceCount += 1;
    country.income += province.income ?? 1;
    country.population += province.population ?? 0;
    country.regiments += dynamic.regiments;
    country.upkeep += dynamic.regiments * (balance.economy.regimentUpkeep ?? 1);
  }

  for (const country of Object.values(state.countries)) {
    country.alive = country.provinceCount > 0;
    country.netIncome = country.income - country.upkeep;
  }

  const total = world.provinces.length;
  let leaderId = state.playerId;
  let leaderCount = -1;
  for (const country of Object.values(state.countries)) {
    if (country.provinceCount > leaderCount) {
      leaderCount = country.provinceCount;
      leaderId = country.id;
    }
  }

  const player = state.countries[state.playerId];
  state.stats = {
    totalProvinces: total,
    playerProvinces: player?.provinceCount ?? 0,
    playerShare: total > 0 ? (player?.provinceCount ?? 0) / total : 0,
    leaderId,
    leaderShare: total > 0 ? Math.max(0, leaderCount) / total : 0
  };
}

export function collectIncome(world, state, balance) {
  refreshCountryStats(world, state, balance);
  for (const country of Object.values(state.countries)) {
    if (!country.alive) continue;
    country.treasury += country.income - country.upkeep;

    const growth = Math.max(
      balance.economy.minManpowerGrowth ?? 1,
      Math.round(
        ((country.population ?? 0) / 1_000_000) *
          (balance.economy.manpowerGrowthPerMillion ?? 0.08)
      )
    );
    country.manpower = Math.max(0, Math.round(country.manpower + growth));
  }
}

export function recruit(world, state, provinceId, balance) {
  if (state.status !== 'playing') return { ok: false, reason: 'Партия завершена' };
  const province = world.provincesById.get(provinceId);
  const dynamic = state.provinces[provinceId];
  if (!province || !dynamic) return { ok: false, reason: 'Провинция не найдена' };

  const country = state.countries[dynamic.ownerId];
  if (!country) return { ok: false, reason: 'У провинции нет владельца' };
  if (!country.alive) return { ok: false, reason: 'Страна уничтожена' };

  const max = balance.economy.maxRegimentsPerProvince ?? 12;
  if (dynamic.regiments >= max) {
    return { ok: false, reason: `В провинции уже ${max} полков — предел` };
  }
  if (country.treasury < balance.economy.recruitCost) {
    return { ok: false, reason: 'Не хватает казны' };
  }
  if (country.manpower < balance.economy.recruitManpower) {
    return { ok: false, reason: 'Не хватает людских ресурсов' };
  }

  country.treasury -= balance.economy.recruitCost;
  country.manpower -= balance.economy.recruitManpower;
  dynamic.regiments += 1;
  refreshCountryStats(world, state, balance);

  return { ok: true, provinceId, regiments: dynamic.regiments };
}
