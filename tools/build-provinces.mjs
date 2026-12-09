// Сборка игровых провинций из Natural Earth admin-1.
//
// Этапы:
//   1. 4596 регионов admin-1 группируются по странам admin-0.
//   2. Внутри каждой страны регионы сливаются в N провинций по графу
//      соседства (мелкие — в более крупные, архипелаги — по близости).
//   3. mapshaper растворяет внутренние границы и топологически упрощает
//      геометрию, чтобы файл оставался компактным.
//   4. Строится граф сухопутного соседства и связей через узкие проливы.
//
// Запуск: node tools/build-provinces.mjs
// Исходники admin-1 в репозиторий не коммитятся (40 МБ), но результат — да.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mapshaper from 'mapshaper';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GEO = path.join(ROOT, 'data', 'geo');
const OUT = path.join(ROOT, 'data', 'world');
const BUILD = path.join(OUT, '.build');

const TARGET_PROVINCES = Number(process.argv.find((arg) => arg.startsWith('--target='))?.split('=')[1] ?? 420);
const SIMPLIFY = process.argv.find((arg) => arg.startsWith('--simplify='))?.split('=')[1] ?? '12%';
const SEA_DEGREES = Number(process.argv.find((arg) => arg.startsWith('--sea='))?.split('=')[1] ?? 1.5);

const PALETTE = [
  '#3f5a4c', '#4b5344', '#3d4f5e', '#574b44', '#4d533f', '#3c5254',
  '#5a4d3e', '#42505f', '#4f4554', '#475c48', '#5b5341', '#3b4c5c'
];

const MOUNTAIN_COUNTRIES = new Set([
  'NPL', 'BTN', 'CHE', 'AUT', 'GEO', 'ARM', 'KGZ', 'TJK', 'AFG', 'PAK',
  'CHL', 'PER', 'BOL', 'ECU', 'COL', 'MEX', 'IRN', 'TUR', 'ETH', 'KEN'
]);

const DESERT_COUNTRIES = new Set([
  'DZA', 'EGY', 'LBY', 'MAR', 'TUN', 'SAU', 'ARE', 'QAT', 'KWT', 'OMN',
  'YEM', 'JOR', 'IRQ', 'SYR', 'IRN', 'AFG', 'PAK', 'TKM', 'UZB', 'KAZ',
  'MNG', 'AUS', 'NER', 'TCD', 'SDN', 'MLI', 'MRT', 'BFA', 'SEN', 'SOM',
  'ETH', 'NAM', 'BWA', 'ERI', 'DJI'
]);

const CONTINENT_RU = {
  Africa: 'Африка',
  Asia: 'Азия',
  Europe: 'Европа',
  'North America': 'Северная Америка',
  'South America': 'Южная Америка',
  Oceania: 'Океания',
  Antarctica: 'Антарктида'
};

fs.mkdirSync(BUILD, { recursive: true });

const admin0 = readJson(path.join(GEO, 'countries.geojson'));
const admin1 = readJson(path.join(GEO, 'admin1-10m.geojson'));
const places = readJson(path.join(GEO, 'populated-places.geojson'));

// ---------------------------------------------------------------------------
// Страны
// ---------------------------------------------------------------------------

const countryFeatures = admin0.features.filter(
  (feature) => feature.geometry && feature.properties?.CONTINENT !== 'Antarctica'
);

const usedCountryIds = new Set();
const countries = [];
const countryByAdm0 = new Map();

for (const feature of countryFeatures) {
  const props = feature.properties;
  const iso = normalizeIso(props.ISO_A2_EH, props.ISO_A2, props.ADM0_A3);
  let id = slugify(iso) || slugify(props.ADM0_A3) || `country-${countries.length + 1}`;
  if (usedCountryIds.has(id)) id = `${id}-${slugify(props.ADM0_A3 || 'x')}`;
  let suffix = 2;
  const baseId = id;
  while (usedCountryIds.has(id)) id = `${baseId}-${suffix++}`;
  usedCountryIds.add(id);

  const polygons = geometryPolygons(feature.geometry);
  const areaKm2 = polygons.reduce((sum, rings) => sum + polygonAreaKm2(rings), 0);
  const mapColor = Number(props.MAPCOLOR9);
  const color = Number.isFinite(mapColor) && mapColor > 0
    ? PALETTE[(mapColor - 1) % PALETTE.length]
    : PALETTE[hashString(String(id)) % PALETTE.length];

  const country = {
    id,
    iso,
    adm0: props.ADM0_A3,
    name: props.NAME_RU || props.NAME || props.ADMIN || id,
    nameEn: props.NAME_EN || props.NAME || props.ADMIN || id,
    continent: CONTINENT_RU[props.CONTINENT] ?? props.CONTINENT ?? '—',
    subregion: props.SUBREGION ?? '',
    population: numberOr(props.POP_EST, 0),
    gdp: numberOr(props.GDP_MD, 0),
    areaKm2,
    color,
    mapColor: Number.isFinite(mapColor) ? mapColor : null,
    capitalPlace: null,
    capitalProvinceId: null,
    provinceCount: 0,
    geometry: feature.geometry
  };

  countries.push(country);
  countryByAdm0.set(props.ADM0_A3, country);
}

// Столицы из populated places: adm0cap = 1.
const capitalByCountry = new Map();
for (const feature of places.features) {
  const props = feature.properties;
  if (Number(props.adm0cap) !== 1) continue;
  const country = countryByAdm0.get(props.adm0_a3);
  if (!country) continue;
  const candidate = {
    name: props.name || props.nameascii || '',
    lon: Number(props.longitude),
    lat: Number(props.latitude),
    pop: Number(props.pop_max) || 0
  };
  if (!Number.isFinite(candidate.lon) || !Number.isFinite(candidate.lat)) continue;
  const current = capitalByCountry.get(country.id);
  if (!current || candidate.pop > current.pop) capitalByCountry.set(country.id, candidate);
}
for (const country of countries) {
  country.capitalPlace = capitalByCountry.get(country.id) ?? null;
}

// ---------------------------------------------------------------------------
// Регионы admin-1
// ---------------------------------------------------------------------------

const unitFeatures = admin1.features.filter((feature) => {
  const props = feature.properties;
  return feature.geometry && props && countryByAdm0.has(props.adm0_a3);
});

const units = [];
const unitsByCountry = new Map();
const usedUnitCodes = new Set();

for (const feature of unitFeatures) {
  const props = feature.properties;
  const country = countryByAdm0.get(props.adm0_a3);
  const polygons = geometryPolygons(feature.geometry);
  if (polygons.length === 0) continue;

  let code = String(props.adm1_code || props.iso_3166_2 || '').trim();
  if (!code || usedUnitCodes.has(code)) code = `u${units.length + 1}`;
  usedUnitCodes.add(code);

  const areaKm2 = polygons.reduce((sum, rings) => sum + polygonAreaKm2(rings), 0);
  const center = unitCenter(props, polygons);
  const unit = {
    index: units.length,
    code,
    countryId: country.id,
    adm0: props.adm0_a3,
    name: props.name_ru || props.name || props.name_en || country.name,
    nameEn: props.name_en || props.name || props.name_ru || country.name,
    areaKm2,
    center,
    polygons
  };

  units.push(unit);
  if (!unitsByCountry.has(country.id)) unitsByCountry.set(country.id, []);
  unitsByCountry.get(country.id).push(unit);
}

console.log(`Стран: ${countries.length}, регионов admin-1: ${units.length}`);

// ---------------------------------------------------------------------------
// Соседство регионов по общим вершинам
// ---------------------------------------------------------------------------

const adjacency = buildUnitAdjacency(units);
console.log(`Рёбер соседства между регионами: ${adjacency.size}`);

// ---------------------------------------------------------------------------
// Распределение целевого числа провинций
// ---------------------------------------------------------------------------

const capacities = new Map();
for (const country of countries) {
  capacities.set(country.id, Math.max(0, (unitsByCountry.get(country.id)?.length ?? 1) - 1));
}

const extras = allocateExtras(countries, capacities, Math.max(0, TARGET_PROVINCES - countries.length));
for (const country of countries) {
  const unitCount = unitsByCountry.get(country.id)?.length ?? 0;
  country.targetProvinceCount = Math.min(unitCount || 1, 1 + (extras.get(country.id) ?? 0));
}

// ---------------------------------------------------------------------------
// Кластеризация регионов внутри стран
// ---------------------------------------------------------------------------

const unitToProvince = new Map();
const provinces = [];

for (const country of countries) {
  const countryUnits = unitsByCountry.get(country.id) ?? [];
  if (countryUnits.length === 0) continue;

  const target = country.targetProvinceCount;
  let clusters = clusterUnits(countryUnits, target, adjacency, country.id);
  clusters = mergeUnnamedClusters(clusters, country);
  const countryProvinceIds = [];

  for (const cluster of clusters) {
    const name = cluster.units.length === 1
      ? (clusters.length === 1 ? country.name : cluster.units[0].name)
      : cluster.units[0].name;
    const nameEn = cluster.units[0].nameEn;
    let id;
    if (clusters.length === 1) {
      id = country.id;
    } else {
      id = `${country.id}-${slugify(nameEn || name || String(provinces.length + 1)) || `p${provinces.length + 1}`}`;
    }
    const baseId = id;
    let suffix = 2;
    while (provinces.some((province) => province.id === id)) id = `${baseId}-${suffix++}`;

    const areaKm2 = cluster.units.reduce((sum, unit) => sum + unit.areaKm2, 0);
    const totalCountryArea = countryUnits.reduce((sum, unit) => sum + unit.areaKm2, 0) || 1;
    const share = areaKm2 / totalCountryArea;
    const center = cluster.units[0].center;

    const province = {
      id,
      name,
      nameEn,
      countryId: country.id,
      areaKm2,
      population: country.population * share,
      gdp: country.gdp * share,
      center,
      terrain: terrainOf(country, center),
      isCapital: false,
      units: cluster.units.map((unit) => unit.index),
      neighbors: [],
      seaNeighbors: []
    };

    provinces.push(province);
    countryProvinceIds.push(id);
    for (const unit of cluster.units) unitToProvince.set(unit.index, id);
  }

  country.provinceCount = countryProvinceIds.length;

  // Столица: регион, в котором лежит столичный город.
  let capitalId = null;
  let capitalUnit = null;
  if (country.capitalPlace) {
    const unit = findUnitAt(countryUnits, country.capitalPlace.lon, country.capitalPlace.lat);
    if (unit) {
      capitalUnit = unit;
      capitalId = unitToProvince.get(unit.index) ?? null;
    }
  }
  if (!capitalId) {
    const largest = [...countryUnits].sort((a, b) => b.areaKm2 - a.areaKm2)[0];
    capitalUnit = largest;
    capitalId = unitToProvince.get(largest.index) ?? countryProvinceIds[0];
  }
  country.capitalProvinceId = capitalId;
  const capitalProvince = provinces.find((province) => province.id === capitalId);
  if (capitalProvince) {
    capitalProvince.isCapital = true;
    if (country.capitalPlace) {
      // Для столичной провинции центр — сам город: бейдж армии и маркер
      // столицы должны стоять в узнаваемой точке, а не в геометрическом
      // центре самого крупного региона кластера.
      capitalProvince.center = [country.capitalPlace.lon, country.capitalPlace.lat];
    }
    if (clusters.length === 1) {
      capitalProvince.name = country.name;
    } else if (capitalUnit && capitalUnit.name && capitalUnit.name !== country.name) {
      // Кластер с исчезнувшей столицей называем по столичному региону,
      // а не по самому крупному региону, который в него попал.
      capitalProvince.name = capitalUnit.name;
      capitalProvince.nameEn = capitalUnit.nameEn;
    }

    // У столичной провинции должен быть узнаваемый id: de-berlin, а не
    // de-lower-saxony из-за самого крупного региона в кластере.
    if (clusters.length > 1 && capitalUnit?.nameEn) {
      const candidate = `${country.id}-${slugify(capitalUnit.nameEn)}`;
      const occupied = provinces.some(
        (province) => province.id === candidate && province !== capitalProvince
      );
      if (!occupied && candidate !== capitalProvince.id) {
        const oldId = capitalProvince.id;
        const index = countryProvinceIds.indexOf(oldId);
        if (index >= 0) countryProvinceIds[index] = candidate;
        capitalProvince.id = candidate;
        for (const unitIndex of capitalProvince.units) unitToProvince.set(unitIndex, candidate);
        country.capitalProvinceId = candidate;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Граф провинций
// ---------------------------------------------------------------------------

const provinceById = new Map(provinces.map((province) => [province.id, province]));
for (const [key, weight] of adjacency) {
  const [a, b] = key.split('|').map(Number);
  const provinceA = provinceById.get(unitToProvince.get(a));
  const provinceB = provinceById.get(unitToProvince.get(b));
  if (!provinceA || !provinceB || provinceA.id === provinceB.id) continue;
  if (weight < 2) continue; // касание углом — не общая граница
  addNeighbor(provinceA, provinceB.id);
  addNeighbor(provinceB, provinceA.id);
}

// ---------------------------------------------------------------------------
// Растворение и упрощение геометрии
// ---------------------------------------------------------------------------

const clustered = {
  type: 'FeatureCollection',
  features: units.map((unit) => ({
    type: 'Feature',
    properties: { pid: unitToProvince.get(unit.index) },
    geometry: {
      type: 'MultiPolygon',
      coordinates: unit.polygons.map((rings) => rings.map((ring) => ring.map(([lon, lat]) => [lon, lat])))
    }
  }))
};

const clusteredPath = path.join(BUILD, 'admin1-clustered.geojson');
const dissolvedPath = path.join(BUILD, 'provinces-dissolved.geojson');
fs.writeFileSync(clusteredPath, JSON.stringify(clustered));

console.log('mapshaper: dissolve + simplify…');
const t0 = Date.now();
await mapshaper.runCommands(
  `-i "${clusteredPath}" -dissolve pid -simplify ${SIMPLIFY} keep-shapes -o "${dissolvedPath}" format=geojson precision=0.0001`
);
console.log(`mapshaper готов за ${((Date.now() - t0) / 1000).toFixed(1)} с`);

const dissolved = readJson(dissolvedPath);
const geometryById = new Map();
let totalPoints = 0;
for (const feature of dissolved.features) {
  const pid = feature.properties?.pid;
  if (!pid || !feature.geometry) continue;
  geometryById.set(pid, feature.geometry);
  for (const rings of geometryPolygons(feature.geometry)) {
    for (const ring of rings) totalPoints += ring.length;
  }
}
console.log(`Провинций с геометрией: ${geometryById.size}; точек после упрощения: ${totalPoints}`);

// После упрощения мелкие острова могут исчезнуть, а центр провинции —
// остаться на них. Такой центр нельзя показывать на карте, поэтому
// переносим его в центр крупнейшего сохранившегося полигона.
for (const province of provinces) {
  const geometry = geometryById.get(province.id);
  if (!geometry) continue;
  const bbox = geometryBounds(geometry);
  const [lon, lat] = province.center;
  const margin = 0.05;
  const inside =
    lon >= bbox.minX - margin &&
    lon <= bbox.maxX + margin &&
    lat >= bbox.minY - margin &&
    lat <= bbox.maxY + margin;
  if (inside) continue;

  let largestRing = null;
  let largestArea = -Infinity;
  for (const rings of geometryPolygons(geometry)) {
    const area = Math.abs(planarRingArea(rings[0]));
    if (area > largestArea) {
      largestArea = area;
      largestRing = rings[0];
    }
  }
  if (largestRing) {
    const [x, y] = ringCentroid(largestRing);
    province.center = [x, y];
  }
}

// ---------------------------------------------------------------------------
// Морские связи через узкие проливы
// ---------------------------------------------------------------------------

const seaLinks = computeSeaNeighbors(provinces, geometryById, countryFeatures, SEA_DEGREES);
for (const [a, b] of seaLinks) {
  const provinceA = provinceById.get(a);
  const provinceB = provinceById.get(b);
  if (!provinceA || !provinceB) continue;
  if (provinceA.neighbors.includes(b)) continue;
  addNeighbor(provinceA, b, 'seaNeighbors');
  addNeighbor(provinceB, a, 'seaNeighbors');
}
console.log(`Морских связей: ${seaLinks.length}`);

// ---------------------------------------------------------------------------
// Стартовые параметры и проверки
// ---------------------------------------------------------------------------

for (const province of provinces) {
  province.neighbors.sort();
  province.seaNeighbors.sort();
  province.coastal = province.seaNeighbors.length > 0;
  // Два полка — базовый гарнизон, столица даёт ещё один, а густонаселённые
  // провинции — ещё один. Так столица сразу позволяет провести первую атаку,
  // но для наступления всё равно приходится нанимать войска.
  province.regiments = 2 + (province.isCapital ? 1 : 0) + (province.population > 30_000_000 ? 1 : 0);
  province.income = provinceIncome(province);
  province.population = Math.round(province.population);
  province.gdp = Math.round(province.gdp);
  province.areaKm2 = Math.round(province.areaKm2);
}

const countryById = new Map(countries.map((country) => [country.id, country]));
for (const country of countries) {
  country.neighborsSet = new Set();
  country.seaNeighborsSet = new Set();
  country.terrainWeights = new Map();
}

for (const province of provinces) {
  const country = countryById.get(province.countryId);
  if (!country) continue;
  country.terrainWeights.set(
    province.terrain,
    (country.terrainWeights.get(province.terrain) ?? 0) + province.areaKm2
  );

  for (const neighborId of province.neighbors) {
    const neighbor = provinceById.get(neighborId);
    if (!neighbor || neighbor.countryId === country.id) continue;
    country.neighborsSet.add(neighbor.countryId);
    countryById.get(neighbor.countryId)?.neighborsSet.add(country.id);
  }
  for (const neighborId of province.seaNeighbors) {
    const neighbor = provinceById.get(neighborId);
    if (!neighbor || neighbor.countryId === country.id) continue;
    if (country.neighborsSet.has(neighbor.countryId)) continue;
    country.seaNeighborsSet.add(neighbor.countryId);
    countryById.get(neighbor.countryId)?.seaNeighborsSet.add(country.id);
  }
}

for (const country of countries) {
  country.population = Math.round(country.population);
  country.gdp = Math.round(country.gdp);
  country.areaKm2 = Math.round(country.areaKm2);
  const owned = provinces.filter((province) => province.countryId === country.id);
  country.income = owned.reduce((sum, province) => sum + province.income, 0);
  country.neighbors = [...country.neighborsSet].sort();
  country.seaNeighbors = [...country.seaNeighborsSet]
    .filter((id) => !country.neighbors.includes(id))
    .sort();
  delete country.neighborsSet;
  delete country.seaNeighborsSet;
  // Играбельны только страны, у которых есть связь с другой страной по суше
  // или через узкий пролив. Полностью изолированные острова остаются на карте,
  // но не могут ни напасть, ни быть завоёванными без флота.
  country.playable = country.neighbors.length + country.seaNeighbors.length > 0;
  country.terrain = [...country.terrainWeights.entries()]
    .sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'plains';
  delete country.terrainWeights;
  country.center = country.capitalPlace
    ? [Number(country.capitalPlace.lon.toFixed(4)), Number(country.capitalPlace.lat.toFixed(4))]
    : geometryCenter(country.geometry);
  country.capitalName = country.capitalPlace?.name ?? null;
}

console.log(`Играбельных стран: ${countries.filter((country) => country.playable).length} из ${countries.length}`);

const missingGeometry = provinces.filter((province) => !geometryById.has(province.id));
if (missingGeometry.length > 0) {
  console.warn('Без геометрии:', missingGeometry.map((province) => province.id).join(', '));
}

const isolated = provinces.filter(
  (province) => province.neighbors.length === 0 && province.seaNeighbors.length === 0
);
console.log(`Всего провинций: ${provinces.length}; изолированных: ${isolated.length}`);
if (isolated.length > 0) {
  console.log('Изолированные:', isolated.map((province) => `${province.id} (${province.name})`).join(', '));
}

const seaOnly = provinces.filter(
  (province) => province.neighbors.length === 0 && province.seaNeighbors.length > 0
);
console.log(`Только морские связи: ${seaOnly.length}`);

// Проверка симметричности.
let asymmetric = 0;
for (const province of provinces) {
  for (const neighbor of province.neighbors) {
    if (!provinceById.get(neighbor)?.neighbors.includes(province.id)) asymmetric++;
  }
  for (const neighbor of province.seaNeighbors) {
    if (!provinceById.get(neighbor)?.seaNeighbors.includes(province.id)) asymmetric++;
  }
}
console.log(`Несимметричных связей: ${asymmetric}`);

// ---------------------------------------------------------------------------
// Запись
// ---------------------------------------------------------------------------

const geoFeatures = [];
for (const province of provinces) {
  const geometry = geometryById.get(province.id);
  if (!geometry) continue;
  geoFeatures.push({
    type: 'Feature',
    properties: { id: province.id },
    geometry
  });
}

const countryRaw = {
  type: 'FeatureCollection',
  features: countries
    .filter((country) => country.geometry)
    .map((country) => ({
      type: 'Feature',
      properties: { id: country.id },
      geometry: country.geometry
    }))
};
const countryRawPath = path.join(BUILD, 'countries-raw.geojson');
const countrySimplifiedPath = path.join(BUILD, 'countries-simplified.geojson');
writeJson(countryRawPath, countryRaw);
console.log('mapshaper: упрощение геометрии стран…');
await mapshaper.runCommands(
  `-i "${countryRawPath}" -simplify 30% keep-shapes -o "${countrySimplifiedPath}" format=geojson precision=0.001`
);
const simplifiedCountries = readJson(countrySimplifiedPath);
writeJson(path.join(OUT, 'countries.geojson'), simplifiedCountries);
console.log(`Стран с геометрией: ${simplifiedCountries.features.length}`);

writeJson(path.join(OUT, 'countries.json'), countries.map(countryOutput));
writeJson(path.join(OUT, 'provinces.json'), provinces.map(provinceOutput));
writeJson(path.join(OUT, 'provinces.geojson'), { type: 'FeatureCollection', features: geoFeatures });
writeJson(path.join(OUT, 'manifest.json'), {
  version: 2,
  generatedAt: new Date().toISOString(),
  source: 'Natural Earth 1:10m admin-1 + 1:50m admin-0',
  targetProvinces: TARGET_PROVINCES,
  simplify: SIMPLIFY,
  seaDegrees: SEA_DEGREES,
  countries: countries.length,
  provinces: provinces.length,
  points: totalPoints
});

console.log('Файлы записаны в data/world');
for (const name of ['countries.json', 'countries.geojson', 'provinces.json', 'provinces.geojson']) {
  const stat = fs.statSync(path.join(OUT, name));
  console.log(`  ${name}: ${(stat.size / 1024 / 1024).toFixed(2)} МБ`);
}

// ---------------------------------------------------------------------------
// Функции
// ---------------------------------------------------------------------------

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJson(file, value) {
  fs.writeFileSync(file, JSON.stringify(value));
}

function geometryPolygons(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates;
  return [];
}

function normalizeIso(...values) {
  for (const value of values) {
    const text = String(value ?? '').trim();
    if (text && text !== '-99' && text !== '-1') return text;
  }
  return '';
}

function numberOr(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}

function slugify(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function hashString(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function sphericalRingArea(ring) {
  const R = 6371.0088;
  const points = unwrapRing(ring);
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const [lon1, lat1] = points[i];
    const [lon2, lat2] = points[(i + 1) % points.length];
    sum += (deg(lon2) - deg(lon1)) * (2 + Math.sin(deg(lat1)) + Math.sin(deg(lat2)));
  }
  return Math.abs(sum * R * R / 2);
}

// Разворачивает кольцо, пересекающее 180-й меридиан, чтобы площадь
// и центр не прыгали на 360 градусов.
function unwrapRing(ring) {
  if (ring.length === 0) return ring;
  const points = [[ring[0][0], ring[0][1]]];
  let previous = ring[0][0];
  for (let i = 1; i < ring.length; i += 1) {
    let lon = ring[i][0];
    while (lon - previous > 180) lon -= 360;
    while (lon - previous < -180) lon += 360;
    points.push([lon, ring[i][1]]);
    previous = lon;
  }
  return points;
}

function deg(value) {
  return value * Math.PI / 180;
}

function polygonAreaKm2(rings) {
  if (rings.length === 0) return 0;
  let area = sphericalRingArea(rings[0]);
  for (let i = 1; i < rings.length; i += 1) area -= sphericalRingArea(rings[i]);
  return Math.max(0, area);
}

function ringCentroid(ring) {
  const points = unwrapRing(ring);
  let area = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const cross = points[j][0] * points[i][1] - points[i][0] * points[j][1];
    area += cross;
    cx += (points[j][0] + points[i][0]) * cross;
    cy += (points[j][1] + points[i][1]) * cross;
  }
  if (Math.abs(area) < 1e-12) return [points[0][0], points[0][1]];
  return [cx / (3 * area), cy / (3 * area)];
}

function unitCenter(props, polygons) {
  const lat = Number(props.latitude);
  const lon = Number(props.longitude);
  if (Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lat) <= 85) return [lon, lat];
  let weight = 0;
  let x = 0;
  let y = 0;
  for (const rings of polygons) {
    const area = Math.abs(planarRingArea(rings[0]));
    const [cx, cy] = ringCentroid(rings[0]);
    x += cx * area;
    y += cy * area;
    weight += area;
  }
  return weight > 0 ? [x / weight, y / weight] : [0, 0];
}

function planarRingArea(ring) {
  const points = unwrapRing(ring);
  let area = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    area += points[j][0] * points[i][1] - points[i][0] * points[j][1];
  }
  return area / 2;
}

function terrainOf(country, center) {
  const lat = center[1];
  if (MOUNTAIN_COUNTRIES.has(country.adm0)) return 'mountains';
  if (DESERT_COUNTRIES.has(country.adm0)) return 'desert';
  if (Math.abs(lat) < 15) return 'forest';
  if (Math.abs(lat) > 55) return 'forest';
  if (Math.abs(lat) > 35) return 'hills';
  return 'plains';
}

function provinceIncome(province) {
  const millions = Math.max(0, province.population) / 1_000_000;
  return 1 + Math.floor(Math.sqrt(millions) * 1.8) + (province.isCapital ? 2 : 0);
}

function buildUnitAdjacency(units) {
  const edgeWeights = new Map();
  const pointOwners = new Map();

  const addEdge = (a, b) => {
    if (a === b) return;
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    edgeWeights.set(key, (edgeWeights.get(key) ?? 0) + 1);
  };

  for (const unit of units) {
    for (const rings of unit.polygons) {
      for (const ring of rings) {
        for (const [lon, lat] of ring) {
          const key = `${lon.toFixed(4)},${lat.toFixed(4)}`;
          const existing = pointOwners.get(key);
          if (existing === undefined) {
            pointOwners.set(key, unit.index);
          } else if (typeof existing === 'number') {
            if (existing !== unit.index) {
              addEdge(existing, unit.index);
              pointOwners.set(key, [existing, unit.index]);
            }
          } else {
            let found = false;
            for (const other of existing) {
              if (other === unit.index) {
                found = true;
                continue;
              }
              addEdge(other, unit.index);
            }
            if (!found) existing.push(unit.index);
          }
        }
      }
    }
  }
  return edgeWeights;
}

function allocateExtras(countries, capacities, extras) {
  const result = new Map(countries.map((country) => [country.id, 0]));
  if (extras <= 0) return result;

  const weights = new Map();
  for (const country of countries) {
    // Население важно для плотности фронта, площадь — для стран с редким
    // населением. Степени подобраны так, чтобы Китай/Индия/США/Россия
    // получали заметно больше провинций, чем одна, но не весь запас.
    const population = Math.max(1, country.population / 1_000_000);
    const area = Math.max(1, country.areaKm2 / 1_000_000);
    weights.set(country.id, Math.pow(population, 0.5) * Math.pow(area, 0.3));
  }

  // Метод Sainte-Laguë: на каждом шаге дополнительная провинция уходит
  // стране с максимальным весом / (2 * уже_получено + 1). В отличие от
  // последовательного округления долей, он не сваливает остаток в одного
  // крупного игрока.
  let remaining = extras;
  while (remaining > 0) {
    let best = null;
    let bestScore = -Infinity;
    for (const country of countries) {
      const capacity = capacities.get(country.id) ?? 0;
      const current = result.get(country.id) ?? 0;
      if (current >= capacity) continue;
      const score = weights.get(country.id) / (2 * current + 1);
      if (score > bestScore) {
        bestScore = score;
        best = country;
      }
    }
    if (!best) break;
    result.set(best.id, (result.get(best.id) ?? 0) + 1);
    remaining -= 1;
  }

  return result;
}

function clusterUnits(countryUnits, target, adjacency, countryId) {
  const clusters = countryUnits.map((unit) => ({
    units: [unit],
    areaKm2: unit.areaKm2,
    center: unit.center,
    neighbors: new Map()
  }));
  const unitCluster = new Map(countryUnits.map((unit, index) => [unit.index, index]));

  const unitSet = new Set(countryUnits.map((unit) => unit.index));
  for (const [key, weight] of adjacency) {
    const [a, b] = key.split('|').map(Number);
    if (!unitSet.has(a) || !unitSet.has(b)) continue;
    const ca = unitCluster.get(a);
    const cb = unitCluster.get(b);
    if (ca === cb) continue;
    clusters[ca].neighbors.set(cb, (clusters[ca].neighbors.get(cb) ?? 0) + weight);
    clusters[cb].neighbors.set(ca, (clusters[cb].neighbors.get(ca) ?? 0) + weight);
  }

  let active = clusters.map((_, index) => index);

  while (active.length > target) {
    active.sort((a, b) => clusters[a].areaKm2 - clusters[b].areaKm2);
    let sourceIndex = active.find((index) => clusters[index].neighbors.size > 0);
    if (sourceIndex === undefined) sourceIndex = active[0];

    const source = clusters[sourceIndex];
    let targetIndex = null;

    if (source.neighbors.size > 0) {
      let bestScore = -Infinity;
      for (const [neighborIndex, weight] of source.neighbors) {
        if (!active.includes(neighborIndex)) continue;
        const score = weight - clusters[neighborIndex].areaKm2 * 1e-9;
        if (score > bestScore) {
          bestScore = score;
          targetIndex = neighborIndex;
        }
      }
    }

    if (targetIndex === null) {
      let bestDistance = Infinity;
      for (const candidate of active) {
        if (candidate === sourceIndex) continue;
        const distance = distanceLonLat(
          source.center[0], source.center[1],
          clusters[candidate].center[0], clusters[candidate].center[1]
        );
        if (distance < bestDistance) {
          bestDistance = distance;
          targetIndex = candidate;
        }
      }
    }

    if (targetIndex === null) break;

    const targetCluster = clusters[targetIndex];
    targetCluster.units.push(...source.units);
    const totalArea = targetCluster.areaKm2 + source.areaKm2;
    targetCluster.center = totalArea > 0
      ? [
          (targetCluster.center[0] * targetCluster.areaKm2 + source.center[0] * source.areaKm2) / totalArea,
          (targetCluster.center[1] * targetCluster.areaKm2 + source.center[1] * source.areaKm2) / totalArea
        ]
      : targetCluster.center;
    targetCluster.areaKm2 = totalArea;
    targetCluster.units.sort((a, b) => b.areaKm2 - a.areaKm2);

    for (const [neighborIndex, weight] of source.neighbors) {
      if (neighborIndex === targetIndex) continue;
      if (!active.includes(neighborIndex)) continue;
      targetCluster.neighbors.set(
        neighborIndex,
        (targetCluster.neighbors.get(neighborIndex) ?? 0) + weight
      );
      const neighbor = clusters[neighborIndex];
      neighbor.neighbors.delete(sourceIndex);
      neighbor.neighbors.set(
        targetIndex,
        (neighbor.neighbors.get(targetIndex) ?? 0) + weight
      );
    }
    targetCluster.neighbors.delete(sourceIndex);
    targetCluster.neighbors.delete(targetIndex);

    active = active.filter((index) => index !== sourceIndex);
  }

  return active.map((index) => clusters[index]);
}

function mergeUnnamedClusters(clusters, country) {
  if (clusters.length <= 1) return clusters;
  let result = clusters;
  let changed = true;

  while (changed && result.length > 1) {
    changed = false;
    const sourceIndex = result.findIndex(
      (cluster) => cluster.units.length === 1 && cluster.units[0].name === country.name
    );
    if (sourceIndex < 0) break;

    const source = result[sourceIndex];
    let targetIndex = -1;
    let bestDistance = Infinity;
    for (let i = 0; i < result.length; i += 1) {
      if (i === sourceIndex) continue;
      const distance = distanceLonLat(
        source.center[0], source.center[1],
        result[i].center[0], result[i].center[1]
      );
      if (distance < bestDistance) {
        bestDistance = distance;
        targetIndex = i;
      }
    }
    if (targetIndex < 0) break;

    const target = result[targetIndex];
    target.units.push(...source.units);
    target.units.sort((a, b) => b.areaKm2 - a.areaKm2);
    const totalArea = target.areaKm2 + source.areaKm2;
    target.center = totalArea > 0
      ? [
          (target.center[0] * target.areaKm2 + source.center[0] * source.areaKm2) / totalArea,
          (target.center[1] * target.areaKm2 + source.center[1] * source.areaKm2) / totalArea
        ]
      : target.center;
    target.areaKm2 = totalArea;

    result = result.filter((_, index) => index !== sourceIndex);
    changed = true;
  }

  return result;
}

function distanceLonLat(lon1, lat1, lon2, lat2) {
  const dLon = Math.abs(lon1 - lon2);
  const dLat = Math.abs(lat1 - lat2);
  return Math.hypot(Math.min(dLon, 360 - dLon), dLat);
}

function findUnitAt(countryUnits, lon, lat) {
  for (const unit of countryUnits) {
    for (const rings of unit.polygons) {
      if (pointInPolygon(lon, lat, rings)) return unit;
    }
  }
  let best = null;
  let bestDistance = Infinity;
  for (const unit of countryUnits) {
    const distance = distanceLonLat(lon, lat, unit.center[0], unit.center[1]);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = unit;
    }
  }
  return best;
}

function pointInPolygon(lon, lat, rings) {
  if (!rings.length || !pointInRing(lon, lat, rings[0])) return false;
  for (let i = 1; i < rings.length; i += 1) {
    if (pointInRing(lon, lat, rings[i])) return false;
  }
  return true;
}

function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const crosses = (yi > y) !== (yj > y);
    if (crosses && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function addNeighbor(province, neighborId, field = 'neighbors') {
  if (!province[field].includes(neighborId)) province[field].push(neighborId);
}

function computeSeaNeighbors(provinces, geometryById, countryFeatures, maxDegrees) {
  const cellSize = 0.5;
  const grid = new Map();
  const boundaryById = new Map();

  const keyOf = (ix, iy) => `${ix},${iy}`;
  const lonToIx = (lon) => Math.floor((lon + 180) / cellSize);
  const latToIy = (lat) => Math.floor((lat + 90) / cellSize);

  for (const province of provinces) {
    const geometry = geometryById.get(province.id);
    if (!geometry) continue;
    const points = [];
    for (const rings of geometryPolygons(geometry)) {
      for (const ring of rings) {
        for (const [lon, lat] of ring) points.push([lon, lat]);
      }
    }
    boundaryById.set(province.id, points);
    const seen = new Set();
    for (const [lon, lat] of points) {
      const ix = lonToIx(lon);
      const iy = latToIy(lat);
      const key = keyOf(ix, iy);
      if (seen.has(key)) continue;
      seen.add(key);
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push([province.id, lon, lat]);
    }
  }

  const candidatePairs = new Map();
  for (const [id, points] of boundaryById) {
    for (const [lon, lat] of points) {
      const ix = lonToIx(lon);
      const iy = latToIy(lat);
      const reach = Math.ceil(maxDegrees / cellSize);
      for (let dx = -reach; dx <= reach; dx += 1) {
        for (let dy = -reach; dy <= reach; dy += 1) {
          const cell = grid.get(keyOf(ix + dx, iy + dy));
          if (!cell) continue;
          for (const [otherId, otherLon, otherLat] of cell) {
            if (otherId === id) continue;
            const distance = distanceLonLat(lon, lat, otherLon, otherLat);
            if (distance > maxDegrees) continue;
            const key = id < otherId ? `${id}|${otherId}` : `${otherId}|${id}`;
            const current = candidatePairs.get(key);
            if (!current || distance < current.distance) {
              candidatePairs.set(key, {
                distance,
                lon: wrapLon((lon + shortestDelta(lon, otherLon) / 2)),
                lat: (lat + otherLat) / 2
              });
            }
          }
        }
      }
    }
  }

  const provinceById = new Map(provinces.map((province) => [province.id, province]));
  const countryBboxes = countryFeatures.map((feature) => ({
    feature,
    bbox: geometryBounds(feature.geometry)
  }));

  const candidates = [];
  for (const [key, pair] of candidatePairs) {
    const [a, b] = key.split('|');
    const provinceA = provinceById.get(a);
    const provinceB = provinceById.get(b);
    if (!provinceA || !provinceB) continue;
    if (provinceA.neighbors.includes(b)) continue;
    if (isLandPoint(pair.lon, pair.lat, countryBboxes)) continue;
    candidates.push({ a, b, distance: pair.distance });
  }

  candidates.sort((left, right) => left.distance - right.distance);
  const perProvince = new Map();
  const result = [];
  for (const candidate of candidates) {
    const countA = perProvince.get(candidate.a) ?? 0;
    const countB = perProvince.get(candidate.b) ?? 0;
    if (countA >= 4 || countB >= 4) continue;
    perProvince.set(candidate.a, countA + 1);
    perProvince.set(candidate.b, countB + 1);
    result.push([candidate.a, candidate.b]);
  }
  return result;
}

function shortestDelta(from, to) {
  let delta = to - from;
  while (delta > 180) delta -= 360;
  while (delta < -180) delta += 360;
  return delta;
}

function wrapLon(lon) {
  let value = lon;
  while (value > 180) value -= 360;
  while (value < -180) value += 360;
  return value;
}

function geometryBounds(geometry) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const rings of geometryPolygons(geometry)) {
    for (const ring of rings) {
      for (const [lon, lat] of ring) {
        if (lon < minX) minX = lon;
        if (lon > maxX) maxX = lon;
        if (lat < minY) minY = lat;
        if (lat > maxY) maxY = lat;
      }
    }
  }
  return { minX, minY, maxX, maxY };
}

function geometryCenter(geometry) {
  let bestRing = null;
  let bestArea = -Infinity;
  for (const rings of geometryPolygons(geometry)) {
    const area = Math.abs(planarRingArea(rings[0]));
    if (area > bestArea) {
      bestArea = area;
      bestRing = rings[0];
    }
  }
  if (!bestRing) return [0, 0];
  const [x, y] = ringCentroid(bestRing);
  return [Number(x.toFixed(4)), Number(y.toFixed(4))];
}

function isLandPoint(lon, lat, countryBboxes) {
  for (const { feature, bbox } of countryBboxes) {
    if (lon < bbox.minX || lon > bbox.maxX || lat < bbox.minY || lat > bbox.maxY) continue;
    for (const rings of geometryPolygons(feature.geometry)) {
      if (pointInPolygon(lon, lat, rings)) return true;
    }
  }
  return false;
}

function countryOutput(country) {
  return {
    id: country.id,
    iso: country.iso,
    name: country.name,
    nameEn: country.nameEn,
    continent: country.continent,
    subregion: country.subregion,
    color: country.color,
    capital: country.center,
    capitalName: country.capitalName,
    population: country.population,
    gdp: country.gdp,
    areaKm2: country.areaKm2,
    income: country.income,
    terrain: country.terrain,
    neighbors: country.neighbors,
    seaNeighbors: country.seaNeighbors,
    playable: Boolean(country.playable)
  };
}

function provinceOutput(province) {
  return {
    id: province.id,
    name: province.name,
    nameEn: province.nameEn,
    countryId: province.countryId,
    neighbors: province.neighbors,
    seaNeighbors: province.seaNeighbors,
    terrain: province.terrain,
    coastal: province.coastal,
    isCapital: province.isCapital,
    population: province.population,
    gdp: province.gdp,
    areaKm2: province.areaKm2,
    income: province.income,
    center: [Number(province.center[0].toFixed(4)), Number(province.center[1].toFixed(4))],
    regiments: province.regiments
  };
}
