// Точка входа: загрузка мира, камера, интерфейс, ввод.

import { CONFIG, INITIAL_VIEW, WORLD_GEOJSON_URL } from './config.js';
import { loadWorld } from './map/loader.js';
import { Camera } from './map/camera.js';
import { projectLonLat } from './map/projection.js';
import { Renderer } from './render/renderer.js';
import { Hud } from './ui/hud.js';
import { setupInput } from './input/pointer.js';

const canvas = document.getElementById('map');
const hud = new Hud();

async function start() {
  try {
    const { features, bounds } = await loadWorld(WORLD_GEOJSON_URL);
    const camera = new Camera();
    camera.setBounds(bounds);

    const renderer = new Renderer(canvas, camera, features);
    hud.setMapStats(features.length);
    hud.showCountry(null);

    const fitInitialView = () => {
      const northWest = projectLonLat(INITIAL_VIEW.lonMin, INITIAL_VIEW.latMax);
      const southEast = projectLonLat(INITIAL_VIEW.lonMax, INITIAL_VIEW.latMin);
      const view = {
        minX: northWest[0],
        minY: northWest[1],
        maxX: southEast[0],
        maxY: southEast[1]
      };
      camera.fit(view, Math.min(56, camera.width * 0.06));
      renderer.invalidate();
    };

    fitInitialView();

    const selectFeature = (feature) => {
      renderer.setState({ selectedId: feature ? feature.id : null });
      hud.showCountry(feature);
    };

    const input = setupInput({
      canvas,
      camera,
      features,
      renderer,
      hud,
      onSelect: selectFeature,
      onReset: () => {
        fitInitialView();
        hud.hideTooltip();
      }
    });

    window.addEventListener('resize', () => {
      renderer.resize();
    });

    document.getElementById('zoom-in').addEventListener('click', () => {
      camera.zoomByCenter(CONFIG.zoom.buttonStep);
      renderer.invalidate();
      input.resetHover();
    });

    document.getElementById('zoom-out').addEventListener('click', () => {
      camera.zoomByCenter(1 / CONFIG.zoom.buttonStep);
      renderer.invalidate();
      input.resetHover();
    });

    document.getElementById('zoom-reset').addEventListener('click', () => {
      fitInitialView();
      input.resetHover();
    });

    hud.hideLoading();

    // Отладочный доступ из консоли разработчика. Не влияет на игру.
    window.__IRON_ATLAS__ = { camera, features, renderer, selectFeature, fitInitialView };
  } catch (error) {
    hud.showError(error);
  }
}

start();
