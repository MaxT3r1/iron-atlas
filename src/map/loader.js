// Загрузка мира M1: геометрия провинций, справочники и баланс.

import { WORLD_URLS } from '../config.js';
import { projectLonLat, projectRing } from './projection.js';
import { boundsOfRing, mergeBounds } from './geometry.js';

export async function loadWorld() {
  const [geo, provinces, countries, cities, balance] = await Promise.all([
    fetchJson(WORLD_URLS.provincesGeo, 'геометрию провинций'),
    fetchJson(WORLD_URLS.provinces, 'справочник провинций'),
    fetchJson(WORLD_URLS.countries, 'справочник стран'),
    fetchJson(WORLD_URLS.cities, 'справочник городов'),
    fetchJson(WORLD_URLS.balance, 'баланс')
  ]);

  if (!Array.isArray(geo?.features)) throw new Error('Файл провинций повреждён: нет features');
  if (!Array.isArray(provinces)) throw new Error('Справочник провинций пуст');
  if (!Array.isArray(countries)) throw new Error('Справочник стран пуст');
  if (!Array.isArray(cities)) throw new Error('Справочник городов пуст');

  const countriesById = new Map(countries.map((country) => [country.id, country]));
  const provincesById = new Map(provinces.map((province) => [province.id, province]));
  const features = [];
  let worldBounds = null;

  for (const feature of geo.features) {
    const id = feature.properties?.id;
    const meta = provincesById.get(id);
    if (!meta || !feature.geometry) continue;

    const polygons = geometryPolygons(feature.geometry);
    if (polygons.length === 0) continue;

    const prepared = [];
    let featureBounds = null;

    for (const rings of polygons) {
      const projected = rings
        .filter((ring) => Array.isArray(ring) && ring.length >= 3)
        .map((ring) => projectRing(ring));
      if (projected.length === 0 || projected[0].length < 3) continue;

      const bounds = boundsOfRing(projected[0]);
      prepared.push({ rings: projected, bounds });
      featureBounds = mergeBounds(featureBounds, bounds);
    }

    if (prepared.length === 0 || !featureBounds) continue;

    const [centerX, centerY] = projectLonLat(meta.center[0], meta.center[1]);
    const country = countriesById.get(meta.countryId);

    features.push({
      ...meta,
      country,
      color: country?.color ?? '#4d533f',
      polys: prepared,
      bbox: featureBounds,
      centerWorld: { x: centerX, y: centerY },
      path: buildPath(prepared)
    });

    worldBounds = mergeBounds(worldBounds, featureBounds);
  }

  if (features.length === 0) throw new Error('На карте нет провинций');

  // Крупные провинции рисуем первыми, мелкие — поверх и первыми в хит-тесте.
  features.sort((a, b) => boundsSize(b.bbox) - boundsSize(a.bbox));

  const preparedCities = cities
    .filter((city) => Number.isFinite(city.lon) && Number.isFinite(city.lat))
    .map((city) => {
      const [x, y] = projectLonLat(city.lon, city.lat);
      return { ...city, worldX: x, worldY: y };
    });

  return {
    features,
    featuresById: new Map(features.map((feature) => [feature.id, feature])),
    bounds: worldBounds,
    countries,
    countriesById,
    provinces,
    provincesById,
    cities: preparedCities,
    balance,
    totalProvinces: features.length
  };
}

async function fetchJson(url, label) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Не удалось загрузить ${label}: HTTP ${response.status}`);
  }
  return response.json();
}

function geometryPolygons(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates;
  return [];
}

function buildPath(polygons) {
  const path = new Path2D();
  for (const polygon of polygons) {
    for (const ring of polygon.rings) {
      if (ring.length < 3) continue;
      path.moveTo(ring[0][0], ring[0][1]);
      for (let i = 1; i < ring.length; i += 1) {
        path.lineTo(ring[i][0], ring[i][1]);
      }
      path.closePath();
    }
  }
  return path;
}

function boundsSize(bounds) {
  return Math.max(0, bounds.maxX - bounds.minX) * Math.max(0, bounds.maxY - bounds.minY);
}
