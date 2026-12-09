// Общие настройки отрисовки и карты.

export const WORLD_GEOJSON_URL = new URL('../data/geo/countries.geojson', import.meta.url);

export const CONFIG = {
  sea: {
    top: '#0a1624',
    bottom: '#060d17'
  },
  colors: {
    graticule: 'rgba(110, 150, 190, 0.10)',
    equator: 'rgba(130, 170, 210, 0.22)',
    border: 'rgba(4, 8, 13, 0.72)',
    hoverFill: 'rgba(255, 255, 255, 0.09)',
    selectedFill: 'rgba(255, 206, 102, 0.26)',
    selectedStroke: '#ffd166'
  },
  // Приглушённая картографическая палитра. Индекс цвета берётся из MAPCOLOR9
  // Natural Earth, поэтому соседние страны не окрашиваются одинаково.
  landPalette: [
    '#3f5a4c',
    '#4b5344',
    '#3d4f5e',
    '#574b44',
    '#4d533f',
    '#3c5254',
    '#5a4d3e',
    '#42505f',
    '#4f4554',
    '#475c48',
    '#5b5341',
    '#3b4c5c'
  ],
  zoom: {
    wheelSensitivity: 0.0015,
    buttonStep: 1.6,
    doubleClickStep: 1.8,
    minFitFactor: 0.85,
    maxFitFactor: 80
  }
};

// Стартовый вид: весь мир без Антарктиды — так карта лучше заполняет экран.
export const INITIAL_VIEW = {
  lonMin: -180,
  lonMax: 180,
  latMin: -58,
  latMax: 84
};
