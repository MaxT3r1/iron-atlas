// Точка входа: загрузка мира, выбор кампании, игровой цикл и интерфейс.

import { CONFIG, INITIAL_VIEW } from './config.js';
import { loadWorld } from './map/loader.js';
import { Camera } from './map/camera.js';
import { projectLonLat } from './map/projection.js';
import { Renderer } from './render/renderer.js';
import { Hud } from './ui/hud.js';
import { StartScreen } from './ui/start-screen.js';
import { setupInput } from './input/pointer.js';
import { addLog, attackProvince, createGame, endTurn, moveTroops } from './core/game.js';
import { recruit } from './core/economy.js';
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
let aiBusy = false;

async function boot() {
  try {
    world = await loadWorld();
    hud.setWorld(world);
    hud.setMapStats(world.countries.length, world.totalProvinces);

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
      onEndTurn: handleEndTurn,
      onReset: () => {
        fitInitialView();
        hud.hideTooltip();
      }
    });

    hud.hideLoading();
    openStartScreen();

    // Отладочный доступ из консоли разработчика и smoke-теста.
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
      endTurn: handleEndTurn,
      selectProvince: (provinceId) => {
        selectedId = provinceId;
        actionMode = null;
        targetIds = [];
        refreshUI();
      },
      fitInitialView,
      focusCountry
    };
  } catch (error) {
    hud.showError(error);
  }
}

function bindUi() {
  document.getElementById('end-turn')?.addEventListener('click', handleEndTurn);
  document.getElementById('menu-button')?.addEventListener('click', openMenu);
  document.getElementById('action-recruit')?.addEventListener('click', handleRecruit);
  document.getElementById('action-move')?.addEventListener('click', () => toggleActionMode('move'));
  document.getElementById('action-attack')?.addEventListener('click', () => toggleActionMode('attack'));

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

  window.addEventListener('resize', () => renderer?.resize());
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
  renderer.invalidate();
}

function openStartScreen() {
  actionMode = null;
  targetIds = [];
  selectedId = null;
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
  if (!game || aiBusy) return;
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
    hud.showToast('Эта держава изолирована: в M1 до неё нельзя добраться без флота.', 'danger');
    return false;
  }

  clearSavedGame();
  game = createGame(world, {
    playerId: countryId,
    seed: randomSeed(),
    balance: world.balance
  });
  selectedId = country.capitalProvinceId ?? null;
  actionMode = null;
  targetIds = [];

  startScreen.close();
  hud.hideResult();
  hud.showGame();
  focusCountry(countryId);
  refreshUI();
  autosave();

  const capital = world.featuresById.get(selectedId);
  hud.showToast(
    capital
      ? `Кампания началась: ${country.name}. Столица — ${capital.name}.`
      : `Кампания началась: ${country.name}.`,
    'success',
    3600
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
  selectedId = world.countriesById.get(game.playerId)?.capitalProvinceId ?? null;
  actionMode = null;
  targetIds = [];

  startScreen.close();
  hud.hideResult();
  hud.showGame();
  focusCountry(game.playerId);
  refreshUI();

  if (game.status !== 'playing') {
    handleGameEnd();
  } else {
    hud.showToast('Кампания загружена. Продолжайте наступление.', 'success');
  }
  return true;
}

function resumeCampaign() {
  if (!game) return;
  startScreen.close();
  hud.showGame();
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
    // Клик мимо цели — просто переключаем досье.
    actionMode = null;
    targetIds = [];
  }

  selectedId = feature ? feature.id : null;
  refreshUI();
}

function handleCancel() {
  if (!hud.resultOverlay?.hidden) {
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

function toggleActionMode(mode) {
  if (!game || game.status !== 'playing' || !selectedId) return;
  if (actionMode === mode) {
    cancelAction();
    return;
  }

  const feature = world.featuresById.get(selectedId);
  const dynamic = game.provinces[selectedId];
  if (!feature || !dynamic || dynamic.ownerId !== game.playerId) return;
  if (dynamic.moved) {
    hud.showToast('Эта провинция уже действовала в этом ходу.', 'danger');
    return;
  }

  if (mode === 'move') {
    if (dynamic.regiments < 2) {
      hud.showToast('Для переброски нужно минимум 2 полка.', 'danger');
      return;
    }
  } else if (mode === 'attack') {
    if (dynamic.regiments < 3) {
      hud.showToast('Для атаки нужно минимум 3 полка: один остаётся в гарнизоне.', 'danger');
      return;
    }
  }

  const candidates = [...feature.neighbors, ...feature.seaNeighbors].filter((id) => {
    const target = game.provinces[id];
    if (!target) return false;
    return mode === 'move'
      ? target.ownerId === game.playerId
      : target.ownerId !== game.playerId;
  });

  if (candidates.length === 0) {
    hud.showToast(
      mode === 'move'
        ? 'Нет соседних своих провинций для переброски.'
        : 'Нет соседних вражеских провинций для атаки.',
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
  if (!targetFeature) return;

  const result = mode === 'move'
    ? moveTroops(world, game, fromId, toId, world.balance)
    : attackProvince(world, game, fromId, toId, world.balance);

  if (!result.ok) {
    hud.showToast(result.reason ?? 'Приказ не выполнен.', 'danger');
    refreshUI();
    return;
  }

  if (mode === 'move') {
    selectedId = toId;
    hud.showToast(`Переброшено ${result.amount} полк${pluralRu(result.amount)} в ${targetFeature.name}.`, 'success', 2200);
  } else if (result.captured) {
    selectedId = toId;
    hud.showToast(`Провинция ${targetFeature.name} захвачена!`, 'success', 2600);
  } else {
    selectedId = fromId;
    hud.showToast(
      `Атака на провинцию ${targetFeature.name} отбита. Потери: ${result.attackerLoss} / ${result.defenderLoss} полков.`,
      'danger',
      3400
    );
  }

  refreshUI();
  autosave();
  if (game.status !== 'playing') handleGameEnd();
}

function handleRecruit() {
  if (!game || game.status !== 'playing' || !selectedId) return;
  const feature = world.featuresById.get(selectedId);
  const result = recruit(world, game, selectedId, world.balance);
  if (!result.ok) {
    hud.showToast(result.reason ?? 'Найм не удался.', 'danger');
    return;
  }

  addLog(game, `Нанят полк: ${feature?.name ?? selectedId} (гарнизон ${result.regiments}).`, 'recruit');
  refreshUI();
  autosave();
  hud.showToast(`Нанят полк в ${feature?.name ?? 'провинции'}.`, 'success', 1800);
}

function handleEndTurn() {
  if (!game || game.status !== 'playing' || aiBusy) return;
  if (startScreen.el && !startScreen.el.hidden) return;

  actionMode = null;
  targetIds = [];
  aiBusy = true;
  hud.setEndTurnBusy(true);

  // Даём браузеру перерисовать кнопку «Ход ИИ…» перед синхронным расчётом.
  window.setTimeout(() => {
    let outcome = null;
    let error = null;
    try {
      outcome = endTurn(world, game, world.balance);
    } catch (caught) {
      error = caught;
      console.error(caught);
    }

    aiBusy = false;
    if (error) {
      hud.updateTopbar(game);
      refreshUI();
      hud.showToast('Ошибка во время хода ИИ. Партия сохранена.', 'danger', 4200);
      return;
    }

    if (!outcome?.ok) {
      hud.updateTopbar(game);
      refreshUI();
      hud.showToast(outcome?.reason ?? 'Ход не завершён.', 'danger');
      return;
    }

    refreshUI();
    autosave();
    const ai = outcome.ai ?? {};
    hud.showToast(
      `Ход ${game.turn}. ИИ: атак — ${ai.attacks ?? 0}, захвачено провинций — ${ai.captures ?? 0}.`,
      'info',
      3000
    );
    if (game.status !== 'playing') handleGameEnd();
  }, 40);
}

function handleGameEnd() {
  if (!game || game.status === 'playing') return;
  clearSavedGame();
  hud.updateTopbar(game);
  hud.renderLog(game.log);
  window.setTimeout(() => hud.showResult(game), 450);
}

function refreshUI() {
  if (!game) return;
  const feature = selectedId ? world.featuresById.get(selectedId) ?? null : null;
  const dynamic = feature ? game.provinces[feature.id] ?? null : null;

  hud.updateTopbar(game);
  hud.renderLog(game.log);
  hud.showProvince({ feature, dynamic, state: game, actionMode });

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

function autosave() {
  if (!game || game.status !== 'playing') return;
  if (saveToStorage(game)) hud.showSaved();
}

function focusCountry(countryId) {
  const features = world.features.filter((feature) => feature.countryId === countryId);
  if (features.length === 0) return;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const feature of features) {
    minX = Math.min(minX, feature.bbox.minX);
    minY = Math.min(minY, feature.bbox.minY);
    maxX = Math.max(maxX, feature.bbox.maxX);
    maxY = Math.max(maxY, feature.bbox.maxY);
  }

  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  const minSpan = CONFIG.focus.minDegrees;
  const width = Math.max(maxX - minX, minSpan);
  const height = Math.max(maxY - minY, minSpan);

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

function pluralRu(value) {
  const n = Math.abs(value) % 100;
  const n1 = n % 10;
  if (n > 10 && n < 20) return 'ов';
  if (n1 > 1 && n1 < 5) return 'а';
  if (n1 === 1) return '';
  return 'ов';
}

boot();
