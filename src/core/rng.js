// Детерминированный генератор случайных чисел.
// Состояние хранится в state.rngState, поэтому сохранение и загрузка
// продолжают ту же последовательность бросков.

export function nextRandom(state) {
  let t = (state.rngState = (state.rngState + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function chance(state, probability) {
  return nextRandom(state) < probability;
}

export function randomInt(state, maxExclusive) {
  return Math.floor(nextRandom(state) * maxExclusive);
}

export function hashString(value) {
  let hash = 2166136261;
  const text = String(value);
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
