// Игровой HUD: ресурсы державы, досье страны, приказы, время, журнал и итог.

import { formatCount, formatPopulation } from '../util/format.js';
import { describeUnits } from '../core/units.js';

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

const MONTHS_SHORT = [
  'янв', 'фев', 'мар', 'апр', 'май', 'июн',
  'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'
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
    this.equipmentEl = document.getElementById('hud-equipment');
    this.turnEl = document.getElementById('hud-turn');
    this.countriesEl = document.getElementById('hud-countries');
    this.shareEl = document.getElementById('hud-share');
    this.pauseButton = document.getElementById('time-pause');
    this.speedButtons = [
      { speed: 1, el: document.getElementById('speed-1') },
      { speed: 2, el: document.getElementById('speed-2') },
      { speed: 4, el: document.getElementById('speed-4') }
    ];
    this.menuButton = document.getElementById('menu-button');
    this.saveIndicator = document.getElementById('save-indicator');

    this.panel = document.getElementById('province-panel');
    this.ownerEl = document.getElementById('province-owner');
    this.ownerSwatchEl = document.getElementById('province-owner-swatch');
    this.nameEl = document.getElementById('province-name');
    this.metaEl = document.getElementById('province-meta');
    this.divisionsEl = document.getElementById('province-regiments');
    this.incomeElPanel = document.getElementById('province-income');
    this.terrainEl = document.getElementById('province-terrain');
    this.populationEl = document.getElementById('province-population');
    this.hintEl = document.getElementById('province-hint');
    this.recruitButton = document.getElementById('action-recruit');
    this.recruitCostEl = document.getElementById('recruit-cost');
    this.templateSelect = document.getElementById('division-template');
    this.templateStatsEl = document.getElementById('template-stats');
    this.moveButton = document.getElementById('action-move');
    this.attackButton = document.getElementById('action-attack');

    this.buildingSlotsEl = document.getElementById('building-slots');
    this.constructionStatusEl = document.getElementById('construction-status');
    this.buildingCounts = {
      factory: document.getElementById('building-factory'),
      mine: document.getElementById('building-mine'),
      power: document.getElementById('building-power')
    };
    this.buildButtons = {
      factory: document.getElementById('build-factory'),
      mine: document.getElementById('build-mine'),
      power: document.getElementById('build-power')
    };

    this.logList = document.getElementById('log-list');
    this.tooltip = document.getElementById('map-tooltip');
    this.toastEl = document.getElementById('toast');

    this.loading = document.getElementById('loading');
    this.loadingText = document.getElementById('loading-text');
    this.loadingHint = document.getElementById('loading-hint');
    this.mapStatsEl = document.getElementById('map-stats');
    this.factCountriesEl = document.getElementById('fact-countries');
    this.factCitiesEl = document.getElementById('fact-cities');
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
    const templates = world?.balance?.divisions?.templates ?? {};
    if (this.templateSelect) {
      const current = this.templateSelect.value;
      this.templateSelect.replaceChildren();
      for (const [id, template] of Object.entries(templates)) {
        const option = document.createElement('option');
        option.value = id;
        option.textContent = `${template.name} — ${template.manpower} людей · ${template.equipment} снар.`;
        this.templateSelect.append(option);
      }
      if (templates[current]) this.templateSelect.value = current;
    }
  }

  showGame() {
    if (this.gameUi) this.gameUi.hidden = false;
  }

  hideGame() {
    if (this.gameUi) this.gameUi.hidden = true;
  }

  setMapStats(countries, cities) {
    if (this.mapStatsEl) {
      this.mapStatsEl.textContent = `${formatCount(countries)} ${plural(countries, 'страна', 'страны', 'стран')} · ${formatCount(cities)} ${plural(cities, 'город', 'города', 'городов')}`;
    }
    if (this.factCountriesEl) this.factCountriesEl.textContent = formatCount(countries);
    if (this.factCitiesEl) this.factCitiesEl.textContent = formatCount(cities);
    if (this.factVictoryEl && this.world?.balance) {
      this.factVictoryEl.textContent = `${Math.round(this.world.balance.victoryShare * 100)}%`;
    }
  }

  updateTopbar(state) {
    this.game = state;
    if (!state) return;
    const player = this.world?.countriesById.get(state.playerId);
    const power = state.powers[state.playerId];
    if (!player || !power) return;

    if (this.countryEl) this.countryEl.textContent = player.name;
    if (this.swatchEl) this.swatchEl.style.background = player.color;

    if (this.treasuryEl) this.treasuryEl.textContent = formatCount(Math.round(power.treasury));
    if (this.incomeEl) {
      const net = Math.round(power.income - power.upkeep);
      this.incomeEl.textContent = `${net >= 0 ? '+' : ''}${formatCount(net)}`;
      this.incomeEl.classList.toggle('is-negative', net < 0);
    }
    if (this.manpowerEl) this.manpowerEl.textContent = formatCount(Math.round(power.manpower));
    if (this.equipmentEl) {
      this.equipmentEl.textContent = formatCount(Math.round(power.equipment));
      this.equipmentEl.title = `Производство: +${Math.round(power.equipmentProduction ?? 0)} в месяц`;
    }
    if (this.turnEl) this.turnEl.textContent = formatGameTime(state.time, this.world?.balance);

    if (this.countriesEl) this.countriesEl.textContent = formatCount(power.countryCount);
    if (this.shareEl) {
      const total = state.stats?.totalCountries ?? 0;
      const share = total > 0 ? (power.countryCount / total) * 100 : 0;
      this.shareEl.textContent = `${share.toFixed(1)}% мира`;
    }

    this.updateSpeedButtons(state);
  }

  updateSpeedButtons(state) {
    const playing = state?.status === 'playing';
    if (this.pauseButton) {
      this.pauseButton.disabled = !playing;
      this.pauseButton.classList.toggle('is-active', state?.speed === 0);
    }
    for (const { speed, el } of this.speedButtons) {
      if (!el) continue;
      el.disabled = !playing;
      el.classList.toggle('is-active', state?.speed === speed);
    }
  }

  showProvince({ feature, dynamic, army, state, actionMode = null }) {
    if (!this.panel) return;

    if (!feature || !dynamic || !this.world) {
      this.panel.classList.remove('has-selection');
      if (this.ownerEl) this.ownerEl.textContent = 'Карта мира';
      if (this.ownerSwatchEl) this.ownerSwatchEl.style.background = 'transparent';
      if (this.nameEl) this.nameEl.textContent = 'Выберите страну';
      if (this.metaEl) this.metaEl.textContent = 'Клик по стране — досье и приказы.';
      if (this.divisionsEl) this.divisionsEl.textContent = '—';
      if (this.incomeElPanel) this.incomeElPanel.textContent = '—';
      if (this.terrainEl) this.terrainEl.textContent = '—';
      if (this.populationEl) this.populationEl.textContent = '—';
      if (this.templateStatsEl) this.templateStatsEl.textContent = '—';
      if (this.buildingSlotsEl) {
        const max = this.world?.balance?.buildings?.maxPerCountry ?? 10;
        this.buildingSlotsEl.textContent = `0/${max}`;
      }
      for (const type of ['factory', 'mine', 'power']) {
        if (this.buildingCounts[type]) this.buildingCounts[type].textContent = '0';
        if (this.buildButtons[type]) {
          this.buildButtons[type].disabled = true;
          this.buildButtons[type].title = '';
        }
      }
      if (this.constructionStatusEl) this.constructionStatusEl.hidden = true;
      this.setActions({ enabled: false });
      if (this.hintEl) {
        this.hintEl.textContent = 'Выберите свою страну, чтобы создавать дивизии и наступать.';
      }
      return;
    }

    const owner = this.world.countriesById.get(dynamic.ownerId);
    const power = state?.powers?.[dynamic.ownerId];
    const playerPower = state?.powers?.[state?.playerId];
    const isPlayer = state?.playerId === dynamic.ownerId;
    const isPlaying = state?.status === 'playing';
    const economy = this.world.balance.economy;
    const templates = this.world.balance.divisions?.templates ?? {};
    const templateId = this.templateSelect?.value || 'infantry';
    const template = templates[templateId] ?? templates.infantry ?? {
      name: 'Пехотная',
      manpower: 20,
      equipment: 15,
      attack: 1,
      defense: 1,
      speed: 1,
      upkeep: 1
    };
    const buildings = dynamic.buildings ?? { factory: 0, mine: 0, power: 0 };
    const buildingTypes = this.world.balance.buildings?.types ?? {};
    const maxBuildings = this.world.balance.buildings?.maxPerCountry ?? 10;
    const totalBuildings = (buildings.factory ?? 0) + (buildings.mine ?? 0) + (buildings.power ?? 0);

    this.panel.classList.add('has-selection');
    if (this.ownerEl) this.ownerEl.textContent = owner ? owner.name : 'Неизвестно';
    if (this.ownerSwatchEl) this.ownerSwatchEl.style.background = owner?.color ?? 'transparent';
    if (this.nameEl) this.nameEl.textContent = feature.name;

    const movingFrom = state?.armies?.filter(
      (item) => item.moving && item.moving.fromId === feature.id
    ) ?? [];
    const movingTo = state?.armies?.filter(
      (item) => item.moving && item.moving.toId === feature.id
    ) ?? [];
    const movingDivisionsFrom = movingFrom.reduce((sum, item) => sum + item.divisions, 0);

    if (this.metaEl) {
      const parts = [];
      if (feature.capitalName) parts.push(`Столица: ${feature.capitalName}`);
      parts.push(TERRAIN_RU[feature.terrain] ?? feature.terrain);
      parts.push(isPlayer ? 'ваша страна' : 'владение противника');
      if (army?.units && army.divisions > 0) parts.push(describeUnits(army.units, this.world.balance));
      if (movingDivisionsFrom > 0) parts.push(`в пути: ${movingDivisionsFrom} див.`);
      if (movingTo.length > 0) {
        const incoming = movingTo.reduce((sum, item) => sum + item.divisions, 0);
        parts.push(`на подходе: ${incoming} див.`);
      }
      this.metaEl.textContent = parts.join(' · ');
    }

    const divisions = army?.divisions ?? 0;
    if (this.divisionsEl) {
      this.divisionsEl.textContent = `${divisions} ${plural(divisions, 'дивизия', 'дивизии', 'дивизий')}`;
    }
    const countryIncome =
      (feature.income ?? 0) +
      (buildings.mine ?? 0) * (buildingTypes.mine?.incomePerMonth ?? 0) +
      (buildings.power ?? 0) * (buildingTypes.power?.incomePerMonth ?? 0);
    if (this.incomeElPanel) this.incomeElPanel.textContent = `+${formatCount(countryIncome)}`;
    if (this.terrainEl) this.terrainEl.textContent = TERRAIN_RU[feature.terrain] ?? feature.terrain;
    if (this.populationEl) this.populationEl.textContent = formatPopulation(feature.population);

    if (this.templateStatsEl) {
      this.templateStatsEl.textContent =
        `${template.name}: атака ×${template.attack} · защита ×${template.defense} · ` +
        `скорость ×${template.speed} · содержание ${template.upkeep}/мес`;
    }
    if (this.recruitCostEl) {
      this.recruitCostEl.textContent =
        `${template.manpower} людей · ${template.equipment} снаряжения`;
    }

    const ownNeighbors = [...feature.neighbors, ...feature.seaNeighbors].filter(
      (id) => state?.territories?.[id]?.ownerId === state?.playerId
    );
    const enemyNeighbors = [...feature.neighbors, ...feature.seaNeighbors].filter(
      (id) => state?.territories?.[id]?.ownerId !== state?.playerId
    );

    const resting = army ? state.time < (army.readyAt ?? 0) : false;
    const recruitReason = !isPlaying
      ? 'Кампания завершена.'
      : !isPlayer
        ? 'Создавать дивизии можно только в своей стране.'
        : !playerPower
          ? 'Нет данных о державе.'
          : playerPower.manpower < template.manpower
            ? `Не хватает людей: нужно ${template.manpower}.`
            : playerPower.equipment < template.equipment
              ? `Не хватает снаряжения: нужно ${template.equipment}.`
              : divisions >= economy.maxDivisionsPerCountry
                ? `В стране уже ${economy.maxDivisionsPerCountry} дивизий — предел.`
                : '';

    const moveReason = !isPlaying
      ? 'Кампания завершена.'
      : !isPlayer
        ? 'Перебрасывать можно только свои войска.'
        : !army
          ? 'В стране нет вашей армии.'
          : resting
            ? 'Дивизии отдыхают после приказа — подождите или ускорьте время.'
            : army.divisions < 2
              ? 'Нужно минимум 2 дивизии: одна остаётся в стране.'
              : ownNeighbors.length === 0
                ? 'Нет соседних своих стран.'
                : '';

    const attackReason = !isPlaying
      ? 'Кампания завершена.'
      : !isPlayer
        ? 'Атаковать можно только из своей страны.'
        : !army
          ? 'В стране нет вашей армии.'
          : resting
            ? 'Дивизии отдыхают после приказа — подождите или ускорьте время.'
            : army.divisions < 2
              ? 'Нужно минимум 2 дивизии: одна остаётся в стране.'
              : enemyNeighbors.length === 0
                ? 'Нет соседних вражеских стран.'
                : '';

    this.setActions({
      enabled: isPlayer && isPlaying,
      recruitDisabled: Boolean(recruitReason),
      moveDisabled: Boolean(moveReason),
      attackDisabled: Boolean(attackReason),
      actionMode
    });

    if (this.recruitButton) this.recruitButton.title = recruitReason || `Создать дивизию: ${template.name}`;
    if (this.moveButton) this.moveButton.title = moveReason || 'Перебросить дивизии в соседнюю свою страну';
    if (this.attackButton) this.attackButton.title = attackReason || 'Атаковать соседнюю вражескую страну';

    if (this.buildingSlotsEl) {
      this.buildingSlotsEl.textContent = `${totalBuildings}/${maxBuildings}`;
    }
    for (const type of ['factory', 'mine', 'power']) {
      if (this.buildingCounts[type]) {
        this.buildingCounts[type].textContent = String(buildings[type] ?? 0);
      }
      const button = this.buildButtons[type];
      if (!button) continue;
      const config = buildingTypes[type];
      if (!config) {
        button.disabled = true;
        continue;
      }
      let reason = '';
      if (!isPlaying) reason = 'Кампания завершена.';
      else if (!isPlayer) reason = 'Строить можно только в своей стране.';
      else if (dynamic.construction) reason = 'В стране уже идёт строительство.';
      else if (totalBuildings >= maxBuildings) reason = `Достигнут предел: ${maxBuildings} сооружений.`;
      else if (!playerPower) reason = 'Нет данных о державе.';
      else if (playerPower.treasury < (config.treasury ?? 0)) {
        reason = `Не хватает казны: нужно ${config.treasury}.`;
      } else if (playerPower.equipment < (config.equipment ?? 0)) {
        reason = `Не хватает снаряжения: нужно ${config.equipment}.`;
      }

      button.disabled = Boolean(reason);
      button.textContent = String(config.treasury ?? 0);
      button.title = reason || `Построить: ${config.name} · ${config.treasury} казны` +
        (config.equipment ? ` · ${config.equipment} снаряжения` : '') +
        ` · ${config.months} мес.`;
    }

    if (this.constructionStatusEl) {
      const construction = dynamic.construction;
      if (construction && buildingTypes[construction.type]) {
        this.constructionStatusEl.hidden = false;
        this.constructionStatusEl.textContent =
          `Строится: ${buildingTypes[construction.type].name} · ${construction.monthsLeft} мес.`;
      } else {
        this.constructionStatusEl.hidden = true;
        this.constructionStatusEl.textContent = '';
      }
    }

    if (this.hintEl) {
      if (actionMode) {
        this.hintEl.textContent = actionMode === 'move'
          ? 'Выберите свою соседнюю страну на карте. Esc — отмена.'
          : 'Выберите вражескую соседнюю страну на карте. Esc — отмена.';
      } else if (!isPlayer) {
        this.hintEl.textContent = 'Чужая страна — только просмотр. Приказы доступны в своих владениях.';
      } else if (resting) {
        this.hintEl.textContent = 'Дивизии отдыхают после приказа. Время идёт — подождите или ускорьте его.';
      } else if (army && army.divisions < 2) {
        this.hintEl.textContent = 'Создайте ещё дивизию: для приказа нужно минимум две.';
      } else if (!moveReason || !attackReason) {
        const available = [];
        if (!moveReason) available.push('переброска');
        if (!attackReason) available.push('атака');
        this.hintEl.textContent = `Доступно: ${available.join(' и ')}. Создание дивизии не останавливает время.`;
      } else if (recruitReason) {
        this.hintEl.textContent = recruitReason;
      } else {
        this.hintEl.textContent = 'Создание дивизии не останавливает время. Переброска и атака занимают время.';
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
      const time = document.createElement('span');
      time.className = 'log-turn';
      time.textContent = formatGameTimeShort(entry.time ?? entry.turn, this.world?.balance);
      const text = document.createElement('span');
      text.textContent = entry.text;
      item.append(time, text);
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

    const territory = this.game?.territories[feature.id];
    const owner = territory
      ? this.world?.countriesById.get(territory.ownerId)
      : feature.country;
    const army = this.game?.armies?.find(
      (item) => !item.moving && item.countryId === feature.id && item.divisions > 0
    );
    const lines = [feature.name];
    if (owner && owner.name !== feature.name) lines.push(owner.name);
    if (army) {
      lines.push(`${army.divisions} ${plural(army.divisions, 'дивизия', 'дивизии', 'дивизий')}`);
      if (army.units) lines.push(describeUnits(army.units, this.world?.balance));
    }
    const buildings = territory?.buildings;
    if (buildings) {
      const parts = [];
      if (buildings.factory) parts.push(`заводы: ${buildings.factory}`);
      if (buildings.mine) parts.push(`шахты: ${buildings.mine}`);
      if (buildings.power) parts.push(`электростанции: ${buildings.power}`);
      if (parts.length > 0) lines.push(parts.join(' · '));
    }
    if (territory?.construction) {
      const name = this.world?.balance?.buildings?.types?.[territory.construction.type]?.name ?? 'сооружение';
      lines.push(`строится: ${name}`);
    }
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
        ? `${player?.name ?? 'Ваша держава'} контролирует ${(share * 100).toFixed(1)}% стран мира. Новый мировой порядок установлен.`
        : `${player?.name ?? 'Ваша держава'} не смогла удержать позиции. Кампания завершена — начните новый поход.`;
    }
    if (this.resultStats) {
      this.resultStats.innerHTML = '';
      const rows = [
        ['Время', formatGameTime(state.time, this.world?.balance)],
        ['Стран', String(stats.playerCountries ?? 0)],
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

export function formatGameTime(time, balance) {
  const startYear = balance?.startYear ?? 2026;
  const index = Math.max(0, Math.floor((Number(time) || 1) - 1));
  const year = startYear + Math.floor(index / 12);
  const month = MONTHS_RU[index % 12];
  return `${month} ${year}`;
}

export function formatGameTimeShort(time, balance) {
  const startYear = balance?.startYear ?? 2026;
  const index = Math.max(0, Math.floor((Number(time) || 1) - 1));
  const year = startYear + Math.floor(index / 12);
  const month = MONTHS_SHORT[index % 12];
  return `${month} ${year}`;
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
