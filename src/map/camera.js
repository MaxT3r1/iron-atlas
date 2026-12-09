// Камера: панорама, зум, преобразование экран ↔ мир.

import { CONFIG } from '../config.js';

export class Camera {
  constructor() {
    this.x = 0;
    this.y = 0;
    this.zoom = 1;
    this.width = 1;
    this.height = 1;
    this.minZoom = 0.1;
    this.maxZoom = 100;
    this.fitZoom = 1;
    this.initialFitZoom = 1;
    this.bounds = { minX: -180, minY: -180, maxX: 180, maxY: 180 };
    this.initialized = false;
  }

  setBounds(bounds) {
    this.bounds = bounds;
  }

  setViewport(width, height) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    if (this.initialized) this.clampCenter();
  }

  fit(bounds = this.bounds, padding = 48) {
    const width = Math.max(0.0001, bounds.maxX - bounds.minX);
    const height = Math.max(0.0001, bounds.maxY - bounds.minY);
    const availableWidth = Math.max(1, this.width - padding * 2);
    const availableHeight = Math.max(1, this.height - padding * 2);
    const zoom = Math.min(availableWidth / width, availableHeight / height);

    this.fitZoom = zoom;
    this.minZoom = zoom * CONFIG.zoom.minFitFactor;
    this.maxZoom = zoom * CONFIG.zoom.maxFitFactor;
    this.zoom = zoom;
    this.x = (bounds.minX + bounds.maxX) / 2;
    this.y = (bounds.minY + bounds.maxY) / 2;
    this.initialized = true;
    this.clampCenter();
  }

  worldToScreen(x, y) {
    return {
      x: (x - this.x) * this.zoom + this.width / 2,
      y: (y - this.y) * this.zoom + this.height / 2
    };
  }

  screenToWorld(x, y) {
    return {
      x: this.x + (x - this.width / 2) / this.zoom,
      y: this.y + (y - this.height / 2) / this.zoom
    };
  }

  panBy(dx, dy) {
    this.x -= dx / this.zoom;
    this.y -= dy / this.zoom;
    this.clampCenter();
  }

  zoomAt(screenX, screenY, factor) {
    const before = this.screenToWorld(screenX, screenY);
    const zoom = clamp(this.zoom * factor, this.minZoom, this.maxZoom);
    if (zoom === this.zoom) return;

    this.zoom = zoom;
    this.x = before.x - (screenX - this.width / 2) / zoom;
    this.y = before.y - (screenY - this.height / 2) / zoom;
    this.clampCenter();
  }

  zoomByCenter(factor) {
    this.zoomAt(this.width / 2, this.height / 2, factor);
  }

  clampCenter() {
    const marginX = (this.bounds.maxX - this.bounds.minX) * 0.35;
    const marginY = (this.bounds.maxY - this.bounds.minY) * 0.35;
    this.x = clamp(this.x, this.bounds.minX - marginX, this.bounds.maxX + marginX);
    this.y = clamp(this.y, this.bounds.minY - marginY, this.bounds.maxY + marginY);
  }

  applyTransform(ctx, pixelRatio) {
    const scale = this.zoom;
    ctx.setTransform(
      pixelRatio * scale,
      0,
      0,
      pixelRatio * scale,
      pixelRatio * (this.width / 2 - this.x * scale),
      pixelRatio * (this.height / 2 - this.y * scale)
    );
  }
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
