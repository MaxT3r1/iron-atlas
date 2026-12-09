// Форматирование чисел для интерфейса.

const compactFormatter = new Intl.NumberFormat('ru-RU', {
  notation: 'compact',
  maximumFractionDigits: 1
});

const decimalFormatter = new Intl.NumberFormat('ru-RU', {
  maximumFractionDigits: 1
});

export function formatPopulation(value) {
  if (!Number.isFinite(value) || value < 0) return '—';
  return compactFormatter.format(value);
}

// GDP_MD в Natural Earth — миллионы долларов США.
export function formatGdp(millions) {
  if (!Number.isFinite(millions) || millions < 0) return '—';
  if (millions >= 1_000_000) return `${decimalFormatter.format(millions / 1_000_000)} трлн $`;
  if (millions >= 1_000) return `${decimalFormatter.format(millions / 1_000)} млрд $`;
  return `${decimalFormatter.format(millions)} млн $`;
}

export function formatCount(value) {
  return new Intl.NumberFormat('ru-RU').format(value);
}
