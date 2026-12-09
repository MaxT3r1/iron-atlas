// Поиск территории под курсором (мировые координаты).

import { pointInPolygon } from './geometry.js';

export function pickFeature(features, x, y) {
  for (let i = features.length - 1; i >= 0; i -= 1) {
    const feature = features[i];
    if (!containsPoint(feature.bbox, x, y)) continue;

    for (const polygon of feature.polys) {
      if (!containsPoint(polygon.bounds, x, y)) continue;
      if (pointInPolygon(x, y, polygon.rings)) return feature;
    }
  }
  return null;
}

function containsPoint(bounds, x, y) {
  return x >= bounds.minX && x <= bounds.maxX && y >= bounds.minY && y <= bounds.maxY;
}
