// Загрузка GeoJSON и подготовка территорий к отрисовке и хит-тесту.

import { CONFIG } from '../config.js';
import { projectRing } from './projection.js';
import { boundsOfRing, mergeBounds } from './geometry.js';
import { CONTINENT_RU, SUBREGION_RU } from '../util/labels.js';
import { pickPaletteColor } from '../util/color.js';

export async function loadWorld(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Не удалось загрузить карту: HTTP ${response.status}`);
  }

  const geojson = await response.json();
  if (!geojson || !Array.isArray(geojson.features)) {
    throw new Error('Файл карты повреждён: нет списка features');
  }

  const features = [];
  const usedIds = new Set();
  let worldBounds = null;

  geojson.features.forEach((feature, index) => {
    const geometry = feature.geometry;
    if (!geometry) return;

    const polygons =
      geometry.type === 'Polygon'
        ? [geometry.coordinates]
        : geometry.type === 'MultiPolygon'
          ? geometry.coordinates
          : [];

    if (polygons.length === 0) return;

    const props = feature.properties ?? {};

    // Антарктида не участвует в кампании: она искажает кадр и не имеет
    // стратегической ценности. Оставляем её за пределами игрового мира.
    if (props.CONTINENT === 'Antarctica') return;

    const name = props.NAME_RU || props.NAME || props.ADMIN || `Территория ${index + 1}`;
    const nameEn = props.NAME_EN || props.NAME || '';
    const iso = normalizeIso(props.ISO_A2_EH, props.ISO_A2);

    const preparedPolygons = [];
    let featureBounds = null;

    for (const rings of polygons) {
      if (!Array.isArray(rings) || rings.length === 0) continue;

      const projected = rings
        .filter((ring) => Array.isArray(ring) && ring.length >= 3)
        .map((ring) => projectRing(ring));

      if (projected.length === 0 || projected[0].length < 3) continue;

      const polygonBounds = boundsOfRing(projected[0]);
      preparedPolygons.push({ rings: projected, bounds: polygonBounds });
      featureBounds = mergeBounds(featureBounds, polygonBounds);
    }

    if (preparedPolygons.length === 0 || !featureBounds) return;

    const baseId = `${(iso || 'territory').toLowerCase()}-${slugify(nameEn || name || String(index))}`;
    const id = usedIds.has(baseId) ? `${baseId}-${index}` : baseId;
    usedIds.add(id);

    const mapColor = Number(props.MAPCOLOR9);
    const color =
      Number.isFinite(mapColor) && mapColor > 0
        ? CONFIG.landPalette[(mapColor - 1) % CONFIG.landPalette.length]
        : pickPaletteColor(name, CONFIG.landPalette);

    features.push({
      id,
      name,
      nameEn,
      iso,
      continent: CONTINENT_RU[props.CONTINENT] ?? props.CONTINENT ?? '—',
      subregion: SUBREGION_RU[props.SUBREGION] ?? props.SUBREGION ?? '',
      population: normalizeNumber(props.POP_EST),
      gdp: normalizeNumber(props.GDP_MD),
      polys: preparedPolygons,
      bbox: featureBounds,
      color,
      path: buildPath(preparedPolygons)
    });

    worldBounds = mergeBounds(worldBounds, featureBounds);
  });

  if (features.length === 0) {
    throw new Error('На карте нет территорий');
  }

  // Крупные территории рисуем первыми, мелкие — поверх и первыми в хит-тесте.
  features.sort((a, b) => boundsSize(b.bbox) - boundsSize(a.bbox));

  return { features, bounds: worldBounds };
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

function normalizeIso(isoEh, iso) {
  if (isoEh && isoEh !== '-99') return isoEh;
  if (iso && iso !== '-99') return iso;
  return '';
}

function normalizeNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function slugify(value) {
  return String(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function boundsSize(bounds) {
  return Math.max(0, bounds.maxX - bounds.minX) * Math.max(0, bounds.maxY - bounds.minY);
}
