// Состав армий: дивизии разных шаблонов. Модуль не знает о DOM и Canvas.

export const UNIT_TYPES = ['infantry', 'artillery', 'motorized', 'armor'];

const FALLBACK_TEMPLATE = {
  name: 'Пехотная',
  manpower: 20,
  equipment: 15,
  attack: 1,
  defense: 1,
  speed: 1,
  upkeep: 1
};

export function templateOf(balance, type) {
  return balance?.divisions?.templates?.[type] ?? FALLBACK_TEMPLATE;
}

export function emptyUnits() {
  return { infantry: 0, artillery: 0, motorized: 0, armor: 0 };
}

export function createUnits(infantry = 0) {
  const units = emptyUnits();
  units.infantry = Math.max(0, Math.floor(infantry));
  return units;
}

export function totalUnits(units) {
  if (!units) return 0;
  return UNIT_TYPES.reduce((sum, type) => sum + (units[type] ?? 0), 0);
}

export function addUnits(target, source) {
  for (const type of UNIT_TYPES) {
    target[type] = (target[type] ?? 0) + (source?.[type] ?? 0);
  }
  return target;
}

export function subtractUnits(target, source) {
  for (const type of UNIT_TYPES) {
    target[type] = Math.max(0, (target[type] ?? 0) - (source?.[type] ?? 0));
  }
  return target;
}

// Забирает count дивизий из units и возвращает их отдельным составом.
// Приоритет: пехота, затем моторизованные, затем танки.
export function detachUnits(units, count) {
  const detached = emptyUnits();
  let remaining = Math.max(0, Math.floor(count));
  for (const type of UNIT_TYPES) {
    if (remaining <= 0) break;
    const take = Math.min(units[type] ?? 0, remaining);
    if (take <= 0) continue;
    units[type] -= take;
    detached[type] = take;
    remaining -= take;
  }
  return detached;
}

export function weightedStat(units, balance, key) {
  const total = totalUnits(units);
  if (total <= 0) return 1;
  let sum = 0;
  for (const type of UNIT_TYPES) {
    sum += (units[type] ?? 0) * (templateOf(balance, type)[key] ?? 1);
  }
  return sum / total;
}

export function unitUpkeep(units, balance) {
  let upkeep = 0;
  for (const type of UNIT_TYPES) {
    upkeep += (units[type] ?? 0) * (templateOf(balance, type).upkeep ?? 1);
  }
  return upkeep;
}

const SHORT_NAMES = {
  infantry: 'пех.',
  artillery: 'арт.',
  motorized: 'мот.',
  armor: 'танк.'
};

export function describeUnits(units, balance) {
  const parts = [];
  for (const type of UNIT_TYPES) {
    const count = units?.[type] ?? 0;
    if (count <= 0) continue;
    parts.push(`${count} ${SHORT_NAMES[type] ?? templateOf(balance, type).name ?? type}`);
  }
  return parts.join(' · ');
}
