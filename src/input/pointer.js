// Управление камерой, выбором провинции и горячими клавишами.

import { CONFIG } from '../config.js';
import { pickFeature } from '../map/hit-test.js';

const DRAG_THRESHOLD = 5;
const KEYBOARD_PAN = 90;

export function setupInput({
  canvas,
  camera,
  features,
  renderer,
  hud,
  onSelect,
  onCancel,
  onEndTurn,
  onReset
}) {
  let hoveredId = null;
  let dragging = false;
  let moved = false;
  let activePointer = null;
  let lastX = 0;
  let lastY = 0;
  let downX = 0;
  let downY = 0;

  const canvasPoint = (event) => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const pickAt = (clientX, clientY) => {
    const rect = canvas.getBoundingClientRect();
    const world = camera.screenToWorld(clientX - rect.left, clientY - rect.top);
    return pickFeature(features, world.x, world.y);
  };

  const resetHover = () => {
    hoveredId = null;
    renderer.setState({ hoverId: null });
    hud.hideTooltip();
  };

  const refreshHover = (clientX, clientY) => {
    const feature = pickAt(clientX, clientY);
    const nextId = feature ? feature.id : null;
    const changed = nextId !== hoveredId;

    hoveredId = nextId;
    if (changed) {
      renderer.setState({ hoverId: nextId });
      canvas.style.cursor = feature ? 'pointer' : 'grab';
    }

    if (feature) hud.showTooltip(feature, clientX, clientY);
    else hud.hideTooltip();

    return feature;
  };

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;

    activePointer = event.pointerId;
    dragging = true;
    moved = false;
    lastX = downX = event.clientX;
    lastY = downY = event.clientY;
    canvas.setPointerCapture(event.pointerId);
    canvas.style.cursor = 'grabbing';
    hud.hideTooltip();
  });

  canvas.addEventListener('pointermove', (event) => {
    if (dragging && event.pointerId === activePointer) {
      const dx = event.clientX - lastX;
      const dy = event.clientY - lastY;
      lastX = event.clientX;
      lastY = event.clientY;

      if (!moved && Math.abs(event.clientX - downX) + Math.abs(event.clientY - downY) > DRAG_THRESHOLD) {
        moved = true;
      }

      if (moved) {
        camera.panBy(dx, dy);
        renderer.invalidate();
      }
      return;
    }

    refreshHover(event.clientX, event.clientY);
  });

  const finishPointer = (event) => {
    if (!dragging || event.pointerId !== activePointer) return;

    dragging = false;
    activePointer = null;
    try {
      canvas.releasePointerCapture(event.pointerId);
    } catch {
      // Захват уже мог быть снят браузером.
    }

    const feature = refreshHover(event.clientX, event.clientY);
    if (!moved) onSelect(feature);

    canvas.style.cursor = hoveredId ? 'pointer' : 'grab';
  };

  canvas.addEventListener('pointerup', finishPointer);
  canvas.addEventListener('pointercancel', () => {
    dragging = false;
    activePointer = null;
    canvas.style.cursor = hoveredId ? 'pointer' : 'grab';
  });

  canvas.addEventListener('pointerleave', () => {
    if (dragging) return;
    resetHover();
  });

  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const point = canvasPoint(event);
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      const factor = Math.exp(-delta * CONFIG.zoom.wheelSensitivity);
      camera.zoomAt(point.x, point.y, factor);
      renderer.invalidate();
      refreshHover(event.clientX, event.clientY);
    },
    { passive: false }
  );

  canvas.addEventListener('dblclick', (event) => {
    const point = canvasPoint(event);
    camera.zoomAt(point.x, point.y, CONFIG.zoom.doubleClickStep);
    renderer.invalidate();
    refreshHover(event.clientX, event.clientY);
  });

  window.addEventListener('keydown', (event) => {
    const target = event.target;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLButtonElement ||
      target instanceof HTMLSelectElement
    ) {
      return;
    }

    let handled = true;
    switch (event.code) {
      case 'Equal':
      case 'NumpadAdd':
        camera.zoomByCenter(CONFIG.zoom.buttonStep);
        break;
      case 'Minus':
      case 'NumpadSubtract':
        camera.zoomByCenter(1 / CONFIG.zoom.buttonStep);
        break;
      case 'Digit0':
      case 'KeyR':
        onReset();
        break;
      case 'ArrowLeft':
        camera.panBy(KEYBOARD_PAN, 0);
        break;
      case 'ArrowRight':
        camera.panBy(-KEYBOARD_PAN, 0);
        break;
      case 'ArrowUp':
        camera.panBy(0, KEYBOARD_PAN);
        break;
      case 'ArrowDown':
        camera.panBy(0, -KEYBOARD_PAN);
        break;
      case 'Space':
        onEndTurn?.();
        break;
      case 'Escape':
        onCancel?.();
        break;
      default:
        handled = false;
    }

    if (handled) {
      event.preventDefault();
      resetHover();
      renderer.invalidate();
    }
  });

  return { resetHover };
}
