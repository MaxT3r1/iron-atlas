// Проекция Меркатора. Мировые координаты — «градусы Меркатора»:
// x растёт на восток, y растёт на юг (удобно для Canvas).

export const MAX_LATITUDE = 85.05112878;

export function projectLonLat(lon, lat) {
  const clampedLat = Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, lat));
  const mercatorY = Math.log(Math.tan((90 + clampedLat) * Math.PI / 360)) * (180 / Math.PI);
  return [lon, -mercatorY];
}

export function projectRing(ring) {
  const projected = new Array(ring.length);
  for (let i = 0; i < ring.length; i += 1) {
    const point = ring[i];
    projected[i] = projectLonLat(point[0], point[1]);
  }
  return projected;
}
