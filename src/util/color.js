// Выбор цвета территории, если в данных нет картографического индекса.

export function hashString(input) {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function pickPaletteColor(seed, palette) {
  return palette[hashString(seed) % palette.length];
}
