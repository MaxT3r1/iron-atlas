// Игровой HUD: ресурсы страны, досье провинции, приказы, журнал и итог.

import { formatCount, formatPopulation } from '../util/format.js';

const TERRAIN_RU = {
  plains: 'Равнины',
  forest: 'Леса',
  hills: 'Холмы',
  mountains: 'Горы',
  desert: 'Пустыня',
  marsh: 'Болота',
  urban: 'Городская застройка'
};

const MONTHS_RU = [
  'январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
  'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'
];

export class Hud {
  constructor() {
    this.world = null;
    this.game = null;

    this.gameUi = document.getElementById('game-ui');
    this.countryEl = document.getElementById('hud-country');
    this.swatchEl = document.getElementById('hud-country-swatch');
    this.treasuryEl = document.getElementById('hud-treasury');
    this.incomeEl = document.getElementById('hud-income');
    this.manpowerEl = document.getElementById('hud-manpower');
    this.turnEl = document.getElementById('hud-turn');
    this.provincesEl = document.getElementById('hud-provinces');
    this.shareEl = document.getElementById('hud-share');
    this.endTurnButton = document.getElementById('end-turn');
    this.menuButton = document.getElementById('menu-button');
    this.saveIndicator = document.getElementById('save-indicator');

    this.panel = document.getElementById('province-panel');
    this.ownerEl = document.getElementById('province-owner');
    this.ownerSwatchEl = document.getElementById('province-owner-swatch');
    this.nameEl = document.getElementById('province-name');
    this.metaEl = document.getElementById('province-meta');
    this.regimentsEl = document.getElementById('province-regiments');
    this.incomeElPanel = document.getElementById('province-income');
    this.terrainEl = document.getElementById('province-terrain');
    this.populationEl = document.getElementById('province-population');
    this.hintEl = document.getElementById('province-hint');
    this.recruitButton = document.getElementById('action-recruit');
    this.recruitCostEl = document.getElementById('recruit-cost');
    this.moveButton = document.getElementById('action-move');
    this.attackButton = document.getElementById('action-attack');

    this.logPanel = document.getElementById('log-panel');
    this.logList = document.getElementById('log-list');
    this.tooltip = document.getElementById('map-tooltip');
    this.toastEl = document.getElementById('toast');

    this.loading = document.getElementById('loading');
    this.loadingText = document.getElementById('loading-text');
    this.loadingHint = document.getElementById('loading-hint');
    this.mapStatsEl = document.getElementById('map-stats');
    this.factProvincesEl = document.getElementById('fact-provinces');
    this.factCountriesEl = document.getElementById('fact-countries');
    this.factVictoryEl = document.getElementById('fact-victory');

    this.resultOverlay = document.getElementById('result-overlay');
    this.resultKicker = document.getElementById('result-kicker');
    this.resultTitle = document.getElementById('result-title');
    this.resultText = document.getElementById('result-text');
    this.resultStats = document.getElementById('result-stats');

    this.tooltipText = '';
    this.tooltipWidth = 0;
    this.tooltipHeight = 0;
    this.toastTimer = null;
    this.saveTimer = null;
  }

  setWorld(world) {
    this.world = world;
    if (this.recruitCostEl && world?.balance?.economy) {
      const { recruitCost, recruitManpower } = world.balance.economy;
      this.recruitCostEl.textContent = `${recruitCost} казны · ${recruitManpower} людей`;
    }
  }

  showGame() {
    if (this.gameUi) this.gameUi.hidden = false;
  }

  hideGame() {
    if (this.gameUi) this.gameUi.hidden = true;
  }

  setMapStats(countries, provinces) {
    if (this.mapStatsEl) {
      this.mapStatsEl.textContent = `${formatCount(provinces)} ${plural(provinces, 'провинция', 'провинции', 'провинций')} · ${formatCount(countries)} ${plural(countries, 'страна', 'страны', 'стран')}`;
    }
    if (this.factProvincesEl) this.factProvincesEl.textContent = formatCount(provinces);
    if (this.factCountriesEl) this.factCountriesEl.textContent = formatCount(countries);
    if (this.factVictoryEl && this.world?.balance) {
      this.factVictoryEl.textContent = `${Math.round(this.world.balance.victoryShare * 100)}%`;
    }
  }

  updateTopbar(state) {
    this.game = state;
    if (!state) return;
    const player = this.world?.countriesById.get(state.playerId);
    const country = state.countries[state.playerId];
    if (!player || !country) return;

    if (this.countryEl) this.countryEl.textContent = player.name;
    if (this.swatchEl) this.swatchEl.style.background = player.color;

    if (this.treasuryEl) this.treasuryEl.textContent = formatCount(Math.round(country.treasury));
    if (this.incomeEl) {
      const net = Math.round(country.income - country.upkeep);
      this.incomeEl.textContent = `${net >= 0 ? '+' : ''}${formatCount(net)}`;
      this.incomeEl.classList.toggle('is-negative', net < 0);
    }
    if (this.manpowerEl) this.manpowerEl.textContent = formatCount(Math.round(country.manpower));
    if (this.turnEl) this.turnEl.textContent = formatTurn(state.turn, this.world?.balance);

    if (this.provincesEl) this.provincesEl.textContent = formatCount(country.provinceCount);
    if (this.shareEl) {
      const total = state.stats?.totalProvinces ?? 0;
      const share = total > 0 ? (country.provinceCount / total) * 100 : 0;
      this.shareEl.textContent = `${share.toFixed(1)}% мира`;
    }

    if (this.endTurnButton) {
      this.endTurnButton.disabled = state.status !== 'playing';
      if (state.status === 'playing') this.endTurnButton.textContent = 'Завершить ход';
    }
  }

  setEndTurnBusy(busy) {
    if (!this.endTurnButton) return;
    this.endTurnButton.disabled = busy;
    this.endTurnButton.textContent = busy ? 'Ход ИИ…' : 'Завершить ход';
  }

  showProvince({ feature, dynamic, state, actionMode = null }) {
    if (!this.panel) return;

    if (!feature || !dynamic || !this.world) {
      this.panel.classList.remove('has-selection');
      if (this.ownerEl) this.ownerEl.textContent = 'Карта мира';
      if (this.ownerSwatchEl) this.ownerSwatchEl.style.background = 'transparent';
      if (this.nameEl) this.nameEl.textContent = 'Выберите провинцию';
      if (this.metaEl) this.metaEl.textContent = 'Клик по провинции — досье и приказы.';
      if (this.regimentsEl) this.regimentsEl.textContent = '—';
      if (this.incomeElPanel) this.incomeElPanel.textContent = '—';
      if (this.terrainEl) this.terrainEl.textContent = '—';
      if (this.populationEl) this.populationEl.textContent = '—';
      this.setActions({ enabled: false, reason: '' });
      if (this.hintEl) {
        this.hintEl.textContent = 'Выберите свою провинцию, чтобы нанимать и наступать.';
      }
      return;
    }

    const owner = this.world.countriesById.get(dynamic.ownerId);
    const isPlayer = state?.playerId === dynamic.ownerId;
    const isPlaying = state?.status === 'playing';

    this.panel.classList.add('has-selection');
    if (this.ownerEl) {
      this.ownerEl.textContent = owner ? owner.name : 'Неизвестно';
    }
    if (this.ownerSwatchEl) {
      this.ownerSwatchEl.style.background = owner?.color ?? 'transparent';
    }
    if (this.nameEl) this.nameEl.textContent = feature.name;
    if (this.metaEl) {
      const parts = [];
      if (feature.isCapital) parts.push('Столица');
      parts.push(TERRAIN_RU[feature.terrain] ?? feature.terrain);
      if (feature.coastal) parts.push('побережье');
      if (isPlayer) parts.push('ваша провинция');
      this.metaEl.textContent = parts.join(' · ');
    }

    if (this.regimentsEl) this.regimentsEl.textContent = `${dynamic.regiments} полк${plural(dynamic.regiments, '', 'а', 'ов')}`;
    if (this.incomeElPanel) this.incomeElPanel.textContent = `+${formatCount(feature.income ?? 0)}`;
    if (this.terrainEl) this.terrainEl.textContent = TERRAIN_RU[feature.terrain] ?? feature.terrain;
    if (this.populationEl) this.populationEl.textContent = formatPopulation(feature.population);

    const source = this.world.provincesById.get(feature.id);
    const ownNeighbors = source
      ? [...source.neighbors, ...source.seaNeighbors].filter(
          (id) => state?.provinces[id]?.ownerId === state?.playerId
        )
      : [];
    const enemyNeighbors = source
      ? [...source.neighbors, ...source.seaNeighbors].filter(
          (id) => state?.provinces[id]?.ownerId !== state?.playerId
        )
      : [];

    const country = state?.countries[state.playerId];
    const recruitReason = !isPlaying
      ? 'Партия завершена.'
      : !isPlayer
        ? 'Нанимать можно только в своей провинции.'
        : !country
          ? 'Нет данных о стране.'
          : country.treasury < this.world.balance.economy.recruitCost
            ? `Не хватает казны: нужно ${this.world.balance.economy.recruitCost}.`
            : country.manpower < this.world.balance.economy.recruitManpower
              ? `Не хватает людских ресурсов: нужно ${this.world.balance.economy.recruitManpower}.`
              : dynamic.regiments >= this.world.balance.economy.maxRegimentsPerProvince
                ? 'Достигнут предел гарнизона в провинции.'
                : '';

    const movedReason = dynamic.moved ? 'Провинция уже действовала в этом ходу.' : '';
    const moveReason = !isPlaying
      ? 'Партия завершена.'
      : !isPlayer
        ? 'Перебрасывать можно только свои войска.'
        : movedReason
          || (dynamic.regiments < 2 ? 'Нужно минимум 2 полка.' : '')
          || (ownNeighbors.length === 0 ? 'Нет соседних своих провинций.' : '');
    const attackReason = !isPlaying
      ? 'Партия завершена.'
      : !isPlayer
        ? 'Атаковать можно только из своей провинции.'
        : movedReason
          || (dynamic.regiments < 3 ? 'Нужно минимум 3 полка: один остаётся в гарнизоне.' : '')
          || (enemyNeighbors.length === 0 ? 'Нет соседних вражеских провинций.' : '');

    this.setActions({
      enabled: isPlayer && isPlaying,
      recruitDisabled: Boolean(recruitReason),
      moveDisabled: Boolean(moveReason),
      attackDisabled: Boolean(attackReason),
      actionMode
    });

    if (this.recruitButton) this.recruitButton.title = recruitReason || 'Нанять один полк';
    if (this.moveButton) this.moveButton.title = moveReason || 'Перебросить войска в соседнюю свою провинцию';
    if (this.attackButton) this.attackButton.title = attackReason || 'Атаковать соседнюю вражескую провинцию';

    if (this.hintEl) {
      if (actionMode) {
        this.hintEl.textContent = actionMode === 'move'
          ? 'Выберите свою соседнюю провинцию на карте. Esc — отмена.'
          : 'Выберите вражескую соседнюю провинцию на карте. Esc — отмена.';
      } else if (!isPlayer) {
        this.hintEl.textContent = 'Чужая провинция — только просмотр. Приказы доступны в своих владениях.';
      } else if (movedReason) {
        this.hintEl.textContent = 'Провинция уже действовала в этом ходу. Завершите ход, чтобы восстановить приказы.';
      } else if (!moveReason || !attackReason) {
        const available = [];
        if (!moveReason) available.push('переброска');
        if (!attackReason) available.push('атака');
        this.hintEl.textContent = `Доступно: ${available.join(' и ')}. Найм не расходует действие.`;
      } else if (recruitReason) {
        this.hintEl.textContent = recruitReason;
      } else {
        this.hintEl.textContent = 'Найм не расходует действие. Переброска или атака — одно действие за ход.';
      }
    }
  }

  setActions({
    enabled,
    recruitDisabled = true,
    moveDisabled = true,
    attackDisabled = true,
    actionMode = null
  }) {
    if (this.recruitButton) {
      this.recruitButton.disabled = !enabled || recruitDisabled;
      this.recruitButton.classList.toggle('is-active', actionMode === 'recruit');
    }
    if (this.moveButton) {
      this.moveButton.disabled = !enabled || moveDisabled;
      this.moveButton.classList.toggle('is-active', actionMode === 'move');
    }
    if (this.attackButton) {
      this.attackButton.disabled = !enabled || attackDisabled;
      this.attackButton.classList.toggle('is-active', actionMode === 'attack');
    }
  }

  renderLog(log) {
    if (!this.logList) return;
    const entries = Array.isArray(log) ? log.slice(-12) : [];
    if (entries.length === 0) {
      this.logList.innerHTML = '';
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const entry of entries) {
      const item = document.createElement('li');
      item.className = `log-entry log-${entry.kind ?? 'info'}`;
      const turn = document.createElement('span');
      turn.className = 'log-turn';
      turn.textContent = `Х${entry.turn}`;
      const text = document.createElement('span');
      text.textContent = entry.text;
      item.append(turn, text);
      fragment.append(item);
    }
    this.logList.replaceChildren(fragment);
    this.logList.scrollTop = this.logList.scrollHeight;
  }

  showTooltip(feature, clientX, clientY) {
    if (!feature) {
      this.hideTooltip();
      return;
    }

    const dynamic = this.game?.provinces[feature.id];
    const owner = dynamic
      ? this.world?.countriesById.get(dynamic.ownerId)
      : feature.country;
    const lines = [feature.name];
    if (owner) lines.push(owner.name);
    if (dynamic) lines.push(`${dynamic.regiments} полк${plural(dynamic.regiments, '', 'а', 'ов')}${dynamic.moved ? ' · действовали' : ''}`);
    const text = lines.join('\n');

    if (text !== this.tooltipText) {
      this.tooltip.textContent = text;
      this.tooltipText = text;
      this.tooltip.hidden = false;
      this.tooltipWidth = this.tooltip.offsetWidth;
      this.tooltipHeight = this.tooltip.offsetHeight;
    }

    const maxX = window.innerWidth - this.tooltipWidth - 12;
    const maxY = window.innerHeight - this.tooltipHeight - 12;
    this.tooltip.style.left = `${Math.max(8, Math.min(clientX + 16, maxX))}px`;
    this.tooltip.style.top = `${Math.max(8, Math.min(clientY + 18, maxY))}px`;
    this.tooltip.hidden = false;
  }

  hideTooltip() {
    if (!this.tooltip || this.tooltip.hidden) return;
    this.tooltip.hidden = true;
    this.tooltipText = '';
  }

  showToast(text, kind = 'info', duration = 2800) {
    if (!this.toastEl) return;
    this.toastEl.textContent = text;
    this.toastEl.className = `toast is-visible toast-${kind}`;
    if (this.toastTimer) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.className = 'toast';
      this.toastTimer = null;
    }, duration);
  }

  showSaved() {
    if (!this.saveIndicator) return;
    this.saveIndicator.textContent = '✓ сохранено';
    this.saveIndicator.classList.add('is-visible');
    if (this.saveTimer) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveIndicator.classList.remove('is-visible');
      this.saveTimer = null;
    }, 1800);
  }

  showResult(state) {
    if (!this.resultOverlay) return;
    const player = this.world?.countriesById.get(state.playerId);
    const won = state.status === 'won';
    const stats = state.stats ?? {};
    const share = stats.playerShare ?? 0;

    this.resultOverlay.classList.toggle('is-victory', won);
    this.resultOverlay.classList.toggle('is-defeat', !won);
    if (this.resultKicker) this.resultKicker.textContent = won ? 'Кампания завершена' : 'Кампания окончена';
    if (this.resultTitle) this.resultTitle.textContent = won ? 'Победа' : 'Поражение';
    if (this.resultText) {
      this.resultText.textContent = won
        ? `${player?.name ?? 'Ваша держава'} контролирует ${(share * 100).toFixed(1)}% провинций мира. Новый мировой порядок установлен.`
        : `${player?.name ?? 'Ваша держава'} не смогла удержать позиции. Кампания завершена — начните новый поход.`;
    }
    if (this.resultStats) {
      this.resultStats.innerHTML = '';
      const rows = [
        ['Ход', String(state.turn)],
        ['Провинций', String(stats.playerProvinces ?? 0)],
        ['Доля мира', `${(share * 100).toFixed(1)}%`],
        ['Лидер', this.world?.countriesById.get(stats.leaderId)?.name ?? '—']
      ];
      for (const [label, value] of rows) {
        const wrap = document.createElement('div');
        const dt = document.createElement('dt');
        dt.textContent = label;
        const dd = document.createElement('dd');
        dd.textContent = value;
        wrap.append(dt, dd);
        this.resultStats.append(wrap);
      }
    }

    this.resultOverlay.hidden = false;
    this.hideTooltip();
  }

  hideResult() {
    if (this.resultOverlay) this.resultOverlay.hidden = true;
  }

  hideLoading() {
    if (!this.loading) return;
    this.loading.classList.add('is-hidden');
    window.setTimeout(() => {
      this.loading.hidden = true;
    }, 450);
  }

  showError(error) {
    if (!this.loading || !this.loadingText) return;
    this.loading.classList.add('is-error');
    this.loadingText.textContent = 'Не удалось загрузить карту';
    if (this.loadingHint) {
      const isFileProtocol = window.location.protocol === 'file:';
      this.loadingHint.hidden = false;
      this.loadingHint.textContent = isFileProtocol
        ? 'Страница открыта как файл. Запустите локальный сервер:\nPowerShell: .\\tools\\serve.ps1'
        : String(error?.message ?? error);
    }
    console.error(error);
  }
}

function formatTurn(turn, balance) {
  const startYear = balance?.startYear ?? 2026;
  const index = Math.max(0, (Number(turn) || 1) - 1);
  const year = startYear + Math.floor(index / 12);
  const month = MONTHS_RU[index % 12];
  return `${turn} · ${month} ${year}`;
}

function plural(value, one, few, many) {
  const n = Math.abs(value) % 100;
  const n1 = n % 10;
  if (n > 10 && n < 20) return many;
  if (n1 > 1 && n1 < 5) return few;
  if (n1 === 1) return one;
  return many;
}

export { TERRAIN_RU };
