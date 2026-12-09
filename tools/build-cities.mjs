// Сборка компактного справочника крупных городов для слоя карты.
// Источник: Natural Earth Populated Places (public domain).
//
// Критерий «крупного» города: население от 1 млн или столица страны.
// Антарктические станции и точки без координат исключены.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = path.join(ROOT, 'data', 'geo', 'populated-places.geojson');
const OUTPUT = path.join(ROOT, 'data', 'world', 'cities.json');

if (!fs.existsSync(SOURCE)) {
  console.error(`Нет файла ${SOURCE}. Скачайте Natural Earth Populated Places.`);
  process.exit(1);
}

const collection = JSON.parse(fs.readFileSync(SOURCE, 'utf8'));
const cities = [];
const seen = new Set();

for (const feature of collection.features) {
  const props = feature.properties ?? {};
  const lon = Number(props.longitude);
  const lat = Number(props.latitude);
  const population = Number(props.pop_max) || Number(props.pop_min) || 0;
  const rank = Number(props.scalerank);
  const capital = Number(props.adm0cap) === 1;

  if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
  if (lon < -180 || lon > 180 || lat < -58 || lat > 85) continue;

  if (!capital && population < 1_000_000) continue;

  const neId = Number(props.ne_id);
  const id = Number.isFinite(neId) ? `city-${neId}` : `city-${cities.length + 1}`;
  if (seen.has(id)) continue;
  seen.add(id);

  const name = cleanName(props.name) || cleanName(props.nameascii) || id;
  const nameEn = cleanName(props.nameascii) || cleanName(props.name) || name;

  cities.push({
    id,
    name,
    nameEn,
    countryIso: normalizeIso(props.iso_a2),
    lon: round(lon, 4),
    lat: round(lat, 4),
    population: Math.round(population),
    capital,
    rank: Number.isFinite(rank) ? rank : 3
  });
}

// Мелкие точки рисуются первыми, крупные — поверх.
cities.sort((a, b) => a.population - b.population || a.name.localeCompare(b.name, 'en'));

fs.writeFileSync(OUTPUT, JSON.stringify(cities));
const capitals = cities.filter((city) => city.capital).length;
const million = cities.filter((city) => city.population >= 1_000_000).length;
console.log(`Городов: ${cities.length} (столиц: ${capitals}, миллионников: ${million})`);
console.log(`Файл: ${path.relative(ROOT, OUTPUT)} (${(fs.statSync(OUTPUT).size / 1024).toFixed(1)} КБ)`);

function cleanName(value) {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function normalizeIso(value) {
  const iso = String(value ?? '').toUpperCase();
  return iso.length === 2 && iso !== '-9' ? iso : null;
}

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
