// Точка входа: загрузка мира, выбор кампании, реальное время и интерфейс.

import { CONFIG, INITIAL_VIEW } from './config.js';
import { loadWorld } from './map/loader.js';
import { Camera } from './map/camera.js';
import { projectLonLat } from './map/projection.js';
import { Renderer } from './render/renderer.js';
import { Hud } from './ui/hud.js';
import { StartScreen } from './ui/start-screen.js';
import { setupInput } from './input/pointer.js';
import {
  addLog,
  advanceTime,
  createGame,
  orderAttack,
  orderMove,
  setSpeed,
  togglePause
} from './core/game.js';
import { buildStructure, recruitDivision } from './core/economy.js';
import { addUnits, emptyUnits, totalUnits } from './core/units.js';
import {
  clearSavedGame,
  loadFromStorage,
  readSaveSummary,
  saveToStorage
} from './core/save.js';

const canvas = document.getElementById('map');
const hud = new Hud();
const startScreen = new StartScreen();

let world = null;
let camera = null;
let renderer = null;
let game = null;
let selectedId = null;
let actionMode = null;
let targetIds = [];
let lastFrame = 0;
let lastHudUpdate = 0;
let lastAutosave = 0;
let resultShown = false;
let menuResumeSpeed = 0;

async function boot() {
  try {
    world = await loadWorld();
    hud.setWorld(world);
    hud.setMapStats(world.countries.length, world.cities.length);

    camera = new Camera();
    camera.setBounds(world.bounds);
    renderer = new Renderer(canvas, camera, world);

    fitInitialView();
    bindUi();

    startScreen.init({
      world,
      onStart: startCampaign,
      onContinue: continueCampaign,
      onResume: resumeCampaign,
      onPreview: previewCountry
    });

    setupInput({
      canvas,
      camera,
      features: world.features,
      renderer,
      hud,
      onSelect: handleSelect,
      onCancel: handleCancel,
      onTogglePause: handleTogglePause,
      onReset: () => {
        fitInitialView();
        hud.hideTooltip();
      }
    });

    hud.hideLoading();
    openStartScreen();
    initUpdater();

    window.__IRON_ATLAS__ = {
      camera,
      world,
      renderer,
      hud,
      startScreen,
      get game() {
        return game;
      },
      startGame: startCampaign,
      continueGame: continueCampaign,
      advance: (months = 1) => advanceGame(months),
      setSpeed: (speed) => handleSpeed(speed),
      togglePause: handleTogglePause,
      selectProvince: (featureId) => {
        selectedId = featureId;
        actionMode = null;
        targetIds = [];
        refreshUI();
      },
      fitInitialView,
      focusCountry
    };

    requestAnimationFrame(gameLoop);
  } catch (error) {
    hud.showError(error);
  }
}

function initUpdater() {
  const banner = document.getElementById('update-banner');
  const text = document.getElementById('update-text');
  const installButton = document.getElementById('update-install');
  const dismissButton = document.getElementById('update-dismiss');
  const updater = window.ironAtlasUpdater;
  if (!banner || !text || !installButton || !updater) return;

  installButton.addEventListener('click', () => updater.install());
  dismissButton?.addEventListener('click', () => {
    banner.hidden = true;
  });

  updater.onStatus((status) => {
    if (!status) return;
    if (status.state === 'available') {
      banner.hidden = false;
      installButton.hidden = true;
      text.textContent = `Доступно обновление ${status.version}. Загрузка…`;
    } else if (status.state === 'downloading') {
      banner.hidden = false;
      installButton.hidden = true;
      text.textContent = `Загрузка обновления… ${status.percent ?? 0}%`;
    } else if (status.state === 'downloaded') {
      banner.hidden = false;
      installButton.hidden = false;
      text.textContent = `Обновление ${status.version ?? ''} готово. Перезапустите игру.`;
    } else if (status.state === 'none' || status.state === 'checking' || status.state === 'error') {
      banner.hidden = true;
    }
  });
}

function bindUi() {
  document.getElementById('time-pause')?.addEventListener('click', handleTogglePause);
  document.getElementById('speed-1')?.addEventListener('click', () => handleSpeed(1));
  document.getElementById('speed-2')?.addEventListener('click', () => handleSpeed(2));
  document.getElementById('speed-4')?.addEventListener('click', () => handleSpeed(4));
  document.getElementById('menu-button')?.addEventListener('click', openMenu);
  document.getElementById('action-recruit')?.addEventListener('click', handleRecruit);
  document.getElementById('action-move')?.addEventListener('click', () => toggleActionMode('move'));
  document.getElementById('action-attack')?.addEventListener('click', () => toggleActionMode('attack'));
  document.getElementById('division-template')?.addEventListener('change', refreshUI);
  document.getElementById('build-factory')?.addEventListener('click', () => handleBuild('factory'));
  document.getElementById('build-mine')?.addEventListener('click', () => handleBuild('mine'));
  document.getElementById('build-power')?.addEventListener('click', () => handleBuild('power'));

  document.getElementById('zoom-in')?.addEventListener('click', () => {
    camera.zoomByCenter(CONFIG.zoom.buttonStep);
    renderer.invalidate();
  });
  document.getElementById('zoom-out')?.addEventListener('click', () => {
    camera.zoomByCenter(1 / CONFIG.zoom.buttonStep);
    renderer.invalidate();
  });
  document.getElementById('zoom-reset')?.addEventListener('click', () => {
    fitInitialView();
    hud.hideTooltip();
  });

  document.getElementById('result-menu')?.addEventListener('click', () => {
    hud.hideResult();
    openStartScreen();
  });
  document.getElementById('result-close')?.addEventListener('click', () => {
    hud.hideResult();
    hud.showToast('Кампания завершена. Откройте меню, чтобы начать заново.', 'info', 4200);
  });

  window.addEventListener('resize', () => {
    renderer?.resize();
    refreshUI();
  });

  document.addEventListener('visibilitychange', () => {
    if (!game || game.status !== 'playing') return;
    if (document.hidden) {
      setSpeed(game, 0);
      hud.updateSpeedButtons(game);
      autosave();
    }
    lastFrame = performance.now();
  });
}

function gameLoop(now) {
  const dt = lastFrame > 0 ? Math.min(2, Math.max(0, (now - lastFrame) / 1000)) : 0;
  lastFrame = now;

  if (game && game.status === 'playing' && game.speed > 0) {
    const monthsPerSecond = world.balance.time?.monthsPerSecond ?? 1;
    const months = dt * game.speed * monthsPerSecond;

    if (months > 0) {
      const result = advanceTime(world, game, world.balance, months);
      if (result.events?.length) handleEvents(result.events);
      renderer.invalidate();

      if (now - lastHudUpdate > 250) {
        hud.updateTopbar(game);
        lastHudUpdate = now;
      }
      if (now - lastAutosave > 10000) {
        autosave({ silent: true });
        lastAutosave = now;
      }
      if (game.status !== 'playing') handleGameEnd();
    }
  }

  requestAnimationFrame(gameLoop);
}

function advanceGame(months) {
  if (!game) return null;
  const result = advanceTime(world, game, world.balance, months);
  if (result.events?.length) handleEvents(result.events);
  refreshUI();
  autosave();
  if (game.status !== 'playing') handleGameEnd();
  return result;
}

function handleEvents(events) {
  for (const event of events) {
    if (event.type === 'capture') {
      const target = world.featuresById.get(event.toId);
      if (event.attackerId === game.playerId) {
        hud.showToast(`Захвачена страна: ${target?.name ?? '—'}.`, 'success', 2600);
      } else if (event.defenderId === game.playerId) {
        hud.showToast(`Потеряна страна: ${target?.name ?? '—'}.`, 'danger', 3200);
      }
    } else if (event.type === 'battle') {
      const target = world.featuresById.get(event.toId);
      if (event.attackerId === game.playerId) {
        hud.showToast(
          `Атака на страну ${target?.name ?? '—'} отбита. Потери: ${event.attackerLoss} / ${event.defenderLoss} див.`,
          'danger',
          3200
        );
      } else if (event.defenderId === game.playerId) {
        hud.showToast(`Атака на страну ${target?.name ?? '—'} отбита!`, 'success', 3000);
      }
    } else if (event.type === 'construction' && event.ownerId === game.playerId) {
      const country = world.countriesById.get(event.countryId);
      const building = world.balance.buildings?.types?.[event.buildingType]?.name ?? 'Сооружение';
      hud.showToast(`${building} построен: ${country?.name ?? '—'}.`, 'success', 3000);
    } else if (event.type === 'disband' && event.powerId === game.playerId) {
      hud.showToast(
        `Не хватило денег на содержание: расформировано ${event.count} див.`,
        'danger',
        3600
      );
    }
  }

  refreshUI();
  if (game.status !== 'playing') handleGameEnd();
}

function fitInitialView() {
  if (!camera || !renderer) return;
  const northWest = projectLonLat(INITIAL_VIEW.lonMin, INITIAL_VIEW.latMax);
  const southEast = projectLonLat(INITIAL_VIEW.lonMax, INITIAL_VIEW.latMin);
  const view = {
    minX: northWest[0],
    minY: northWest[1],
    maxX: southEast[0],
    maxY: southEast[1]
  };
  camera.fit(view, Math.min(56, camera.width * 0.06));
  camera.initialFitZoom = camera.zoom;
  renderer.invalidate();
}

function openStartScreen() {
  actionMode = null;
  targetIds = [];
  selectedId = null;
  resultShown = false;
  if (game && game.status === 'playing') {
    menuResumeSpeed = game.speed;
    setSpeed(game, 0);
    hud.updateSpeedButtons(game);
  }
  hud.hideResult();
  hud.hideTooltip();
  hud.hideGame();
  startScreen.clearSelection();

  const summary = readSaveSummary();
  startScreen.open({
    hasSave: Boolean(summary),
    saveSummary: summary,
    canResume: Boolean(game && game.status === 'playing')
  });

  renderer.setState({
    selectedId: null,
    sourceId: null,
    actionMode: null,
    targetIds: [],
    previewCountryId: null
  });
  renderer.invalidate();
}

function openMenu() {
  if (!game) return;
  openStartScreen();
}

function previewCountry(countryId) {
  renderer.setState({ previewCountryId: countryId ?? null });
  renderer.invalidate();
}

function startCampaign(countryId) {
  const country = world?.countriesById.get(countryId);
  if (!country) {
    hud.showToast('Неизвестная держава.', 'danger');
    return false;
  }
  if (country.playable === false) {
    hud.showToast('Эта держава изолирована: до неё нельзя добраться без флота.', 'danger');
    return false;
  }

  clearSavedGame();
  game = createGame(world, {
    playerId: countryId,
    seed: randomSeed(),
    balance: world.balance
  });
  selectedId = countryId;
  actionMode = null;
  targetIds = [];
  resultShown = false;
  lastFrame = performance.now();
  lastAutosave = lastFrame;

  startScreen.close();
  hud.hideResult();
  hud.showGame();
  focusCountry(countryId);
  setSpeed(game, 1);
  refreshUI();
  autosave();

  hud.showToast(
    `Кампания началась: ${country.name}. Время пошло — Space ставит на паузу.`,
    'success',
    4200
  );
  return true;
}

function continueCampaign() {
  const restored = loadFromStorage(world, world.balance);
  if (!restored) {
    hud.showToast('Не удалось загрузить сохранение.', 'danger');
    return false;
  }

  game = restored;
  selectedId = game.playerId;
  actionMode = null;
  targetIds = [];
  resultShown = false;
  lastFrame = performance.now();
  setSpeed(game, 0);

  startScreen.close();
  hud.hideResult();
  hud.showGame();
  focusCountry(game.playerId);
  refreshUI();

  if (game.status !== 'playing') {
    handleGameEnd();
  } else {
    hud.showToast('Кампания загружена. Время на паузе — снимите её, когда будете готовы.', 'success', 4200);
  }
  return true;
}

function resumeCampaign() {
  if (!game) return;
  startScreen.close();
  hud.showGame();
  setSpeed(game, menuResumeSpeed > 0 ? menuResumeSpeed : 0);
  lastFrame = performance.now();
  refreshUI();
}

function handleSelect(feature) {
  if (!game) return;

  if (actionMode) {
    if (!feature || feature.id === selectedId) {
      cancelAction();
      return;
    }
    if (targetIds.includes(feature.id)) {
      executeAction(feature.id);
      return;
    }
    actionMode = null;
    targetIds = [];
  }

  selectedId = feature ? feature.id : null;
  refreshUI();
}

function handleCancel() {
  if (hud.resultOverlay && !hud.resultOverlay.hidden) {
    hud.hideResult();
    return;
  }

  if (startScreen.el && !startScreen.el.hidden) {
    if (game) resumeCampaign();
    return;
  }

  if (actionMode) {
    cancelAction();
    return;
  }

  if (selectedId) {
    selectedId = null;
    refreshUI();
  }
}

function cancelAction() {
  actionMode = null;
  targetIds = [];
  refreshUI();
}

function handleTogglePause() {
  if (!game || game.status !== 'playing') return;
  if (startScreen.el && !startScreen.el.hidden) return;
  togglePause(game);
  hud.updateSpeedButtons(game);
  lastFrame = performance.now();
  autosave();
}

function handleSpeed(speed) {
  if (!game || game.status !== 'playing') return;
  setSpeed(game, speed);
  hud.updateSpeedButtons(game);
  lastFrame = performance.now();
  autosave();
}

function getPlayerArmy(countryId) {
  if (!game) return null;
  return game.armies.find(
    (army) => !army.moving && army.countryId === countryId && army.ownerId === game.playerId
  ) ?? null;
}

function getArmyForPanel(countryId) {
  if (!game) return null;
  const ownerId = game.territories[countryId]?.ownerId;
  if (!ownerId) return null;
  const armies = game.armies.filter(
    (army) => !army.moving && army.countryId === countryId && army.ownerId === ownerId
  );
  if (armies.length === 0) return null;
  const units = emptyUnits();
  for (const army of armies) addUnits(units, army.units);
  return {
    divisions: totalUnits(units),
    units,
    readyAt: Math.max(...armies.map((army) => army.readyAt ?? 0))
  };
}

function toggleActionMode(mode) {
  if (!game || game.status !== 'playing' || !selectedId) return;
  if (actionMode === mode) {
    cancelAction();
    return;
  }

  const feature = world.featuresById.get(selectedId);
  const dynamic = game.territories[selectedId];
  if (!feature || !dynamic || dynamic.ownerId !== game.playerId) return;

  const army = getPlayerArmy(selectedId);
  if (!army) {
    hud.showToast('В этой стране нет вашей армии.', 'danger');
    return;
  }
  if (game.time < (army.readyAt ?? 0)) {
    hud.showToast('Дивизии отдыхают после приказа. Подождите или ускорьте время.', 'danger');
    return;
  }
  if (army.divisions < 2) {
    hud.showToast('Нужно минимум 2 дивизии: одна остаётся в стране.', 'danger');
    return;
  }

  const candidates = [...feature.neighbors, ...feature.seaNeighbors].filter((id) => {
    const target = game.territories[id];
    if (!target) return false;
    return mode === 'move'
      ? target.ownerId === game.playerId
      : target.ownerId !== game.playerId;
  });

  if (candidates.length === 0) {
    hud.showToast(
      mode === 'move'
        ? 'Нет соседних своих стран для переброски.'
        : 'Нет соседних вражеских стран для атаки.',
      'danger'
    );
    return;
  }

  actionMode = mode;
  targetIds = candidates;
  refreshUI();
}

function executeAction(toId) {
  const fromId = selectedId;
  const mode = actionMode;
  actionMode = null;
  targetIds = [];

  if (!fromId || !mode) return;
  const targetFeature = world.featuresById.get(toId);
  const army = getPlayerArmy(fromId);
  if (!targetFeature || !army) return;

  const result = mode === 'move'
    ? orderMove(world, game, army.id, toId, world.balance)
    : orderAttack(world, game, army.id, toId, world.balance);

  if (!result.ok) {
    hud.showToast(result.reason ?? 'Приказ не выполнен.', 'danger');
    refreshUI();
    return;
  }

  hud.showToast(
    mode === 'move'
      ? `Отправлено ${result.amount} див. в страну ${targetFeature.name}.`
      : `${result.amount} див. выдвинулись: ${targetFeature.name}.`,
    'success',
    2600
  );

  refreshUI();
  autosave();
  if (game.status !== 'playing') handleGameEnd();
}

function handleRecruit() {
  if (!game || game.status !== 'playing' || !selectedId) return;
  if (game.territories[selectedId]?.ownerId !== game.playerId) {
    hud.showToast('Создавать дивизии можно только в своей стране.', 'danger');
    return;
  }
  const feature = world.featuresById.get(selectedId);
  const templateId = document.getElementById('division-template')?.value || 'infantry';
  const template = world.balance.divisions?.templates?.[templateId];
  const result = recruitDivision(world, game, selectedId, templateId, world.balance);
  if (!result.ok) {
    hud.showToast(result.reason ?? 'Не удалось создать дивизию.', 'danger');
    return;
  }

  addLog(
    game,
    `Создана дивизия: ${template?.name ?? templateId} · ${feature?.name ?? selectedId} (${result.divisions}).`,
    'recruit'
  );
  refreshUI();
  autosave();
  hud.showToast(`Дивизия создана: ${template?.name ?? '—'} · ${feature?.name ?? '—'}.`, 'success', 2000);
}

function handleBuild(type) {
  if (!game || game.status !== 'playing' || !selectedId) return;
  if (game.territories[selectedId]?.ownerId !== game.playerId) {
    hud.showToast('Строить можно только в своей стране.', 'danger');
    return;
  }
  const feature = world.featuresById.get(selectedId);
  const config = world.balance.buildings?.types?.[type];
  const result = buildStructure(world, game, selectedId, type, world.balance);
  if (!result.ok) {
    hud.showToast(result.reason ?? 'Не удалось начать строительство.', 'danger');
    return;
  }

  addLog(
    game,
    `Начато строительство: ${config?.name ?? type} · ${feature?.name ?? selectedId} (${result.months} мес.).`,
    'build'
  );
  refreshUI();
  autosave();
  hud.showToast(
    `Строится: ${config?.name ?? type} · ${result.months} мес.`,
    'success',
    2600
  );
}

function handleGameEnd() {
  if (!game || game.status === 'playing' || resultShown) return;
  resultShown = true;
  setSpeed(game, 0);
  clearSavedGame();
  hud.updateTopbar(game);
  hud.renderLog(game.log);
  window.setTimeout(() => hud.showResult(game), 450);
}

function refreshUI() {
  if (!game) return;
  const feature = selectedId ? world.featuresById.get(selectedId) ?? null : null;
  const dynamic = feature ? game.territories[feature.id] ?? null : null;
  const army = feature ? getArmyForPanel(feature.id) : null;

  hud.updateTopbar(game);
  hud.renderLog(game.log);
  hud.showProvince({ feature, dynamic, army, state: game, actionMode });

  renderer.setState({
    game,
    selectedId,
    sourceId: actionMode ? selectedId : null,
    actionMode,
    targetIds,
    previewCountryId: null
  });
  renderer.invalidate();
}

function autosave({ silent = false } = {}) {
  if (!game || game.status !== 'playing') return;
  if (saveToStorage(game) && !silent) hud.showSaved();
}

function focusCountry(countryId) {
  const feature = world.featuresById.get(countryId);
  if (!feature) return;

  const centerX = (feature.bbox.minX + feature.bbox.maxX) / 2;
  const centerY = (feature.bbox.minY + feature.bbox.maxY) / 2;
  const minSpan = CONFIG.focus.minDegrees;
  const width = Math.max(feature.bbox.maxX - feature.bbox.minX, minSpan);
  const height = Math.max(feature.bbox.maxY - feature.bbox.minY, minSpan);

  camera.fit(
    {
      minX: centerX - width / 2,
      maxX: centerX + width / 2,
      minY: centerY - height / 2,
      maxY: centerY + height / 2
    },
    Math.min(90, camera.width * 0.08)
  );
  renderer.invalidate();
}

function randomSeed() {
  if (globalThis.crypto?.getRandomValues) {
    return globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
  }
  return (Math.random() * 0xffffffff) >>> 0;
}

boot();
