// Отрисовка карты: море, сетка координат, территории, подсветка.

import { CONFIG } from '../config.js';
import { projectLonLat } from '../map/projection.js';

export class Renderer {
  constructor(canvas, camera, features) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.camera = camera;
    this.features = features;
    this.featureById = new Map(features.map((feature) => [feature.id, feature]));
    this.state = { hoverId: null, selectedId: null };
    this.pixelRatio = 1;
    this.frameHandle = null;
    this.needsDraw = true;

    this.borderPath = new Path2D();
    for (const feature of features) this.borderPath.addPath(feature.path);

    this.resize();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));

    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2.5);
    this.canvas.width = Math.max(1, Math.round(width * this.pixelRatio));
    this.canvas.height = Math.max(1, Math.round(height * this.pixelRatio));
    this.camera.setViewport(width, height);
    this.invalidate();
    return { width, height };
  }

  setState(patch) {
    let changed = false;
    for (const [key, value] of Object.entries(patch)) {
      if (this.state[key] !== value) {
        this.state[key] = value;
        changed = true;
      }
    }
    if (changed) this.invalidate();
  }

  invalidate() {
    this.needsDraw = true;
    if (this.frameHandle !== null) return;
    this.frameHandle = requestAnimationFrame(() => {
      this.frameHandle = null;
      if (!this.needsDraw) return;
      this.needsDraw = false;
      this.draw();
    });
  }

  draw() {
    const { ctx, camera, features } = this;
    const { width, height } = camera;
    const dpr = this.pixelRatio;
    const zoom = camera.zoom;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const sea = ctx.createLinearGradient(0, 0, 0, height);
    sea.addColorStop(0, CONFIG.sea.top);
    sea.addColorStop(1, CONFIG.sea.bottom);
    ctx.fillStyle = sea;
    ctx.fillRect(0, 0, width, height);

    camera.applyTransform(ctx, dpr);

    this.drawGraticule();

    for (const feature of features) {
      ctx.fillStyle = feature.color;
      ctx.fill(feature.path);
    }

    if (this.state.hoverId && this.state.hoverId !== this.state.selectedId) {
      const hovered = this.featureById.get(this.state.hoverId);
      if (hovered) {
        ctx.fillStyle = CONFIG.colors.hoverFill;
        ctx.fill(hovered.path);
      }
    }

    ctx.strokeStyle = CONFIG.colors.border;
    ctx.lineWidth = 0.9 / zoom;
    ctx.lineJoin = 'round';
    ctx.stroke(this.borderPath);

    const selected = this.state.selectedId ? this.featureById.get(this.state.selectedId) : null;
    if (selected) {
      ctx.fillStyle = CONFIG.colors.selectedFill;
      ctx.fill(selected.path);

      ctx.strokeStyle = CONFIG.colors.selectedStroke;
      ctx.lineWidth = 2.4 / zoom;
      ctx.lineJoin = 'round';
      ctx.stroke(selected.path);
    }
  }

  drawGraticule() {
    const { ctx, camera } = this;
    const zoom = camera.zoom;

    ctx.beginPath();
    for (let lon = -180; lon <= 180; lon += 30) {
      const [x1, y1] = projectLonLat(lon, -85);
      const [x2, y2] = projectLonLat(lon, 85);
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      if (lat === 0) continue;
      const [x1, y1] = projectLonLat(-180, lat);
      const [x2, y2] = projectLonLat(180, lat);
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
    ctx.strokeStyle = CONFIG.colors.graticule;
    ctx.lineWidth = 1 / zoom;
    ctx.stroke();

    const [ex1, ey1] = projectLonLat(-180, 0);
    const [ex2, ey2] = projectLonLat(180, 0);
    ctx.beginPath();
    ctx.moveTo(ex1, ey1);
    ctx.lineTo(ex2, ey2);
    ctx.strokeStyle = CONFIG.colors.equator;
    ctx.stroke();
  }
}
