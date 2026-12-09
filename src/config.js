// Общие настройки отрисовки и карты.

export const WORLD_URLS = {
  provincesGeo: new URL('../data/world/provinces.geojson', import.meta.url),
  provinces: new URL('../data/world/provinces.json', import.meta.url),
  countries: new URL('../data/world/countries.json', import.meta.url),
  cities: new URL('../data/world/cities.json', import.meta.url),
  balance: new URL('../data/balance.json', import.meta.url)
};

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
    selectedStroke: '#ffd166',
    attackStroke: 'rgba(255, 113, 113, 0.92)',
    moveStroke: 'rgba(111, 227, 165, 0.88)',
    badge: 'rgba(4, 9, 15, 0.9)',
    badgeText: '#f2f7fc',
    playerTint: 'rgba(255, 209, 102, 0.045)'
  },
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
  },
  focus: {
    minDegrees: 7,
    padding: 100
  },
  badges: {
    showAllAtZoomFactor: 2.2
  }
};

// Стартовый вид: весь мир без Антарктиды — так карта лучше заполняет экран.
export const INITIAL_VIEW = {
  lonMin: -180,
  lonMax: 180,
  latMin: -58,
  latMax: 84
};
