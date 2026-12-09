// Отрисовка карты стран: владельцы, армии-дивизии, приказы и города.

import { CONFIG } from '../config.js';
import { projectLonLat } from '../map/projection.js';

const PLAYER_GOLD = '#ffd166';
const MOVE_GREEN = '#6fe3a5';
const ATTACK_RED = '#ff7171';

export class Renderer {
  constructor(canvas, camera, world) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.camera = camera;
    this.world = world;
    this.features = world.features;
    this.featureById = new Map(this.features.map((feature) => [feature.id, feature]));
    this.cities = world.cities ?? [];
    this.state = {
      hoverId: null,
      selectedId: null,
      sourceId: null,
      actionMode: null,
      targetIds: [],
      game: null,
      previewCountryId: null
    };
    this.pixelRatio = 1;
    this.frameHandle = null;
    this.needsDraw = true;

    this.borderPath = new Path2D();
    for (const feature of this.features) this.borderPath.addPath(feature.path);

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
    const game = this.state.game;
    const selectedId = this.state.selectedId;
    const targets = new Set(this.state.targetIds);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const sea = ctx.createLinearGradient(0, 0, 0, height);
    sea.addColorStop(0, CONFIG.sea.top);
    sea.addColorStop(1, CONFIG.sea.bottom);
    ctx.fillStyle = sea;
    ctx.fillRect(0, 0, width, height);

    camera.applyTransform(ctx, dpr);

    this.drawGraticule();

    for (const feature of features) {
      const owner = this.ownerOf(feature);
      ctx.fillStyle = owner?.color ?? feature.color;
      ctx.fill(feature.path);
    }

    const playerId = game?.playerId ?? null;
    if (playerId) {
      ctx.fillStyle = CONFIG.colors.playerTint;
      for (const feature of features) {
        if (game.territories[feature.id]?.ownerId === playerId) ctx.fill(feature.path);
      }
    }

    if (this.state.previewCountryId) {
      ctx.fillStyle = 'rgba(255, 209, 102, 0.24)';
      const preview = this.featureById.get(this.state.previewCountryId);
      if (preview) ctx.fill(preview.path);
    }

    if (this.state.hoverId && this.state.hoverId !== selectedId) {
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

    if (playerId) {
      ctx.strokeStyle = 'rgba(255, 209, 102, 0.55)';
      ctx.lineWidth = 1.1 / zoom;
      for (const feature of features) {
        if (game.territories[feature.id]?.ownerId === playerId) ctx.stroke(feature.path);
      }
    }

    // Подсветка целей текущего приказа.
    if (this.state.actionMode) {
      const color = this.state.actionMode === 'move' ? MOVE_GREEN : ATTACK_RED;
      const fill = this.state.actionMode === 'move'
        ? 'rgba(111, 227, 165, 0.2)'
        : 'rgba(255, 113, 113, 0.2)';
      ctx.fillStyle = fill;
      for (const targetId of targets) {
        const feature = this.featureById.get(targetId);
        if (feature) ctx.fill(feature.path);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.8 / zoom;
      for (const targetId of targets) {
        const feature = this.featureById.get(targetId);
        if (feature) ctx.stroke(feature.path);
      }
    }

    const selected = selectedId ? this.featureById.get(selectedId) : null;
    if (selected) {
      ctx.fillStyle = CONFIG.colors.selectedFill;
      ctx.fill(selected.path);

      ctx.strokeStyle = CONFIG.colors.selectedStroke;
      ctx.lineWidth = 2.4 / zoom;
      ctx.lineJoin = 'round';
      ctx.stroke(selected.path);
    }

    this.drawCities();

    if (this.state.actionMode && selected) {
      this.drawSeaRoutes(selected, targets);
    }

    if (game) this.drawArmies(game);
  }

  ownerOf(feature) {
    const game = this.state.game;
    const dynamic = game?.territories[feature.id];
    if (!dynamic) return feature.country;
    return this.world.countriesById.get(dynamic.ownerId) ?? feature.country;
  }

  // Жёлтые точки крупных городов. Размер зависит от населения и зума,
  // но остаётся экранным, чтобы точки не превращались в кляксы.
  drawCities() {
    if (this.cities.length === 0) return;
    const { ctx, camera } = this;
    const dpr = this.pixelRatio;
    const zoomScale = Math.min(1.9, Math.max(0.9, camera.zoom / Math.max(0.0001, camera.initialFitZoom)));

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    for (const city of this.cities) {
      const point = camera.worldToScreen(city.worldX, city.worldY);
      if (point.x < -8 || point.y < -8 || point.x > camera.width + 8 || point.y > camera.height + 8) {
        continue;
      }

      const base = city.population >= 10_000_000
        ? 3.2
        : city.population >= 5_000_000
          ? 2.8
          : city.population >= 1_000_000
            ? 2.3
            : 1.7;
      const radius = base * zoomScale;

      ctx.beginPath();
      ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd166';
      ctx.fill();
      ctx.lineWidth = 0.9;
      ctx.strokeStyle = 'rgba(6, 13, 22, 0.9)';
      ctx.stroke();
    }

    ctx.restore();
  }

  drawArmies(game) {
    const { ctx, camera } = this;
    const dpr = this.pixelRatio;
    const zoom = camera.zoom;
    const showAll = zoom >= camera.initialFitZoom * CONFIG.badges.showAllAtZoomFactor;
    const selectedId = this.state.selectedId;
    const hoverId = this.state.hoverId;
    const sourceId = this.state.sourceId;
    const targets = new Set(this.state.targetIds);
    const playerId = game.playerId;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 10px "Segoe UI", system-ui, sans-serif';

    // Стоящие гарнизоны.
    for (const army of game.armies) {
      if (army.moving || army.divisions <= 0) continue;
      const feature = this.featureById.get(army.countryId);
      if (!feature) continue;

      const isPlayer = army.ownerId === playerId;
      const highlighted =
        feature.id === selectedId ||
        feature.id === hoverId ||
        feature.id === sourceId ||
        targets.has(feature.id);
      if (!showAll && !isPlayer && !highlighted) continue;

      const point = camera.worldToScreen(feature.centerWorld.x, feature.centerWorld.y);
      if (point.x < -20 || point.y < -20 || point.x > camera.width + 20 || point.y > camera.height + 20) {
        continue;
      }

      const owner = this.world.countriesById.get(army.ownerId);
      const color = isPlayer ? PLAYER_GOLD : (owner?.color ?? '#dce6f1');
      const resting = army.readyAt > game.time;
      this.drawArmyBadge(point, army.divisions, color, highlighted, resting && !highlighted);
    }

    // Армии в пути.
    for (const army of game.armies) {
      if (!army.moving || army.divisions <= 0) continue;
      const from = this.featureById.get(army.moving.fromId);
      const to = this.featureById.get(army.moving.toId);
      if (!from || !to) continue;

      const isPlayer = army.ownerId === playerId;
      const highlighted =
        army.moving.fromId === selectedId ||
        army.moving.toId === selectedId ||
        army.moving.fromId === hoverId ||
        targets.has(army.moving.toId);
      if (!showAll && !isPlayer && !highlighted) continue;

      const a = camera.worldToScreen(from.centerWorld.x, from.centerWorld.y);
      const b = camera.worldToScreen(to.centerWorld.x, to.centerWorld.y);
      if (Math.abs(b.x - a.x) > camera.width * 0.7) continue;

      const t = Math.max(0, Math.min(1, army.moving.progress));
      const point = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      if (point.x < -30 || point.y < -30 || point.x > camera.width + 30 || point.y > camera.height + 30) {
        continue;
      }

      const owner = this.world.countriesById.get(army.ownerId);
      const color = isPlayer ? PLAYER_GOLD : (owner?.color ?? '#dce6f1');

      ctx.save();
      ctx.setLineDash([5, 7]);
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = 0.45;
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();

      this.drawArmyBadge(point, army.divisions, color, highlighted, false);
    }

    ctx.restore();
  }

  drawArmyBadge(point, divisions, color, highlighted, dimmed) {
    const { ctx } = this;
    const radius = highlighted ? 11 : 9.5;
    ctx.globalAlpha = dimmed ? 0.55 : 1;

    ctx.beginPath();
    ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = CONFIG.colors.badge;
    ctx.fill();
    ctx.lineWidth = highlighted ? 1.8 : 1.3;
    ctx.strokeStyle = color;
    ctx.stroke();

    ctx.fillStyle = CONFIG.colors.badgeText;
    ctx.fillText(String(divisions), point.x, point.y + 0.5);
    ctx.globalAlpha = 1;
  }

  drawSeaRoutes(source, targets) {
    const { ctx, camera } = this;
    const dpr = this.pixelRatio;
    const mode = this.state.actionMode;
    const color = mode === 'move' ? MOVE_GREEN : ATTACK_RED;
    const a = camera.worldToScreen(source.centerWorld.x, source.centerWorld.y);

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.setLineDash([7, 7]);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.75;

    for (const targetId of targets) {
      if (!source.seaNeighbors.includes(targetId)) continue;
      const target = this.featureById.get(targetId);
      if (!target) continue;
      const b = camera.worldToScreen(target.centerWorld.x, target.centerWorld.y);
      if (Math.abs(b.x - a.x) > camera.width * 0.7) continue;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    ctx.restore();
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
