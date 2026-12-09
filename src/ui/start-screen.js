// Стартовый экран: выбор играбельной державы и продолжение сохранения.

import { formatCount, formatPopulation } from '../util/format.js';
import { formatGameTime } from './hud.js';

export class StartScreen {
  constructor() {
    this.el = document.getElementById('start-screen');
    this.listEl = document.getElementById('start-list');
    this.searchEl = document.getElementById('country-search');
    this.recommendedEl = document.getElementById('start-recommended');
    this.countEl = document.getElementById('country-count');
    this.selectedEl = document.getElementById('selected-country');
    this.startButton = document.getElementById('start-campaign');
    this.continueButton = document.getElementById('continue-game');
    this.resumeButton = document.getElementById('resume-game');
    this.randomButton = document.getElementById('random-country');
    this.saveNote = document.getElementById('start-save-note');

    this.world = null;
    this.onStart = null;
    this.onContinue = null;
    this.onResume = null;
    this.onPreview = null;
    this.selectedId = null;
    this.built = false;
    this.playable = [];
  }

  init({ world, onStart, onContinue, onResume, onPreview }) {
    this.world = world;
    this.onStart = onStart;
    this.onContinue = onContinue;
    this.onResume = onResume;
    this.onPreview = onPreview ?? (() => {});
    this.playable = world.countries
      .filter((country) => country.playable !== false)
      .sort(
        (a, b) =>
          b.income - a.income ||
          b.population - a.population ||
          a.name.localeCompare(b.name, 'ru')
      );

    this.searchEl?.addEventListener('input', () => this.renderList());
    this.startButton?.addEventListener('click', () => this.startSelected());
    this.continueButton?.addEventListener('click', () => this.onContinue?.());
    this.resumeButton?.addEventListener('click', () => this.onResume?.());
    this.randomButton?.addEventListener('click', () => this.pickRandom());

    this.buildRecommended();
  }

  open({ hasSave = false, saveSummary = null, canResume = false } = {}) {
    if (!this.el) return;
    if (!this.built) {
      this.renderList();
      this.built = true;
    }

    if (this.resumeButton) this.resumeButton.hidden = !canResume;
    if (this.continueButton) this.continueButton.hidden = canResume || !hasSave;

    if (this.saveNote) {
      const savedCountry = saveSummary ? this.world?.countriesById.get(saveSummary.playerId) : null;
      this.saveNote.textContent = savedCountry
        ? `Сохранение: ${savedCountry.name}, ${formatGameTime(saveSummary.time, this.world?.balance)}.`
        : 'Сохранение появится автоматически после первого действия.';
    }

    if (this.selectedId) this.selectCountry(this.selectedId, { scroll: false });
    this.el.hidden = false;
  }

  close() {
    if (this.el) this.el.hidden = true;
    this.onPreview?.(null);
  }

  clearSelection() {
    this.selectedId = null;
    if (this.startButton) this.startButton.disabled = true;
    for (const row of this.listEl?.querySelectorAll('.country-row') ?? []) {
      row.classList.remove('is-selected');
      row.setAttribute('aria-selected', 'false');
    }
    if (this.selectedEl) {
      const empty = document.createElement('div');
      empty.className = 'selected-country-empty';
      empty.textContent = 'Выберите державу из списка или нажмите «Случайная держава».';
      this.selectedEl.replaceChildren(empty);
    }
    this.onPreview?.(null);
  }

  buildRecommended() {
    if (!this.recommendedEl) return;
    this.recommendedEl.replaceChildren();
    const top = this.playable.slice(0, 6);
    for (const country of top) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'recommended-chip';
      button.dataset.countryId = country.id;
      const swatch = document.createElement('span');
      swatch.className = 'country-swatch';
      swatch.style.background = country.color;
      const label = document.createElement('span');
      label.textContent = country.name;
      button.append(swatch, label);
      button.addEventListener('click', () => {
        this.selectCountry(country.id);
        this.searchEl?.focus();
      });
      this.recommendedEl.append(button);
    }
  }

  renderList() {
    if (!this.listEl) return;
    const query = (this.searchEl?.value ?? '').trim().toLocaleLowerCase('ru');
    const filtered = this.playable.filter((country) => {
      if (!query) return true;
      return (
        country.name.toLocaleLowerCase('ru').includes(query) ||
        (country.nameEn ?? '').toLocaleLowerCase('en').includes(query) ||
        country.iso.toLocaleLowerCase('en').includes(query)
      );
    });

    this.listEl.replaceChildren();
    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'country-empty';
      empty.textContent = 'Ничего не найдено. Попробуйте другое название.';
      this.listEl.append(empty);
    }

    const fragment = document.createDocumentFragment();
    for (const country of filtered) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'country-row';
      row.dataset.countryId = country.id;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(country.id === this.selectedId));
      if (country.id === this.selectedId) row.classList.add('is-selected');

      const swatch = document.createElement('span');
      swatch.className = 'country-swatch';
      swatch.style.background = country.color;

      const body = document.createElement('span');
      body.className = 'country-row-body';
      const name = document.createElement('span');
      name.className = 'country-row-name';
      name.textContent = country.name;
      const meta = document.createElement('span');
      meta.className = 'country-row-meta';
      const neighbors = country.neighbors.length + country.seaNeighbors.length;
      meta.textContent = `доход ${formatCount(country.income)} · ${neighbors} ${pluralNeighbor(neighbors)}`;
      body.append(name, meta);

      const difficulty = document.createElement('span');
      difficulty.className = `difficulty difficulty-${difficultyOf(country).tone}`;
      difficulty.textContent = difficultyOf(country).label;

      row.append(swatch, body, difficulty);
      row.addEventListener('click', () => this.selectCountry(country.id, { scroll: false }));
      row.addEventListener('dblclick', () => {
        this.selectCountry(country.id, { scroll: false });
        this.startSelected();
      });
      fragment.append(row);
    }

    this.listEl.append(fragment);
    if (this.countEl) {
      this.countEl.textContent = query
        ? `Найдено: ${filtered.length}`
        : `${this.playable.length} играбельных держав`;
    }
  }

  selectCountry(countryId, { scroll = true } = {}) {
    const country = this.world?.countriesById.get(countryId);
    if (!country || !this.playable.some((item) => item.id === countryId)) return;

    this.selectedId = countryId;
    for (const row of this.listEl?.querySelectorAll('.country-row') ?? []) {
      const selected = row.dataset.countryId === countryId;
      row.classList.toggle('is-selected', selected);
      row.setAttribute('aria-selected', String(selected));
    }

    if (scroll) {
      const row = this.listEl?.querySelector(`[data-country-id="${countryId}"]`);
      row?.scrollIntoView({ block: 'nearest' });
    }

    if (this.startButton) this.startButton.disabled = false;
    this.renderSelected(country);
    this.onPreview?.(countryId);
  }

  renderSelected(country) {
    if (!this.selectedEl) return;
    this.selectedEl.innerHTML = '';

    const top = document.createElement('div');
    top.className = 'selected-country-top';
    const swatch = document.createElement('span');
    swatch.className = 'country-swatch country-swatch-large';
    swatch.style.background = country.color;
    const name = document.createElement('span');
    name.className = 'selected-country-name';
    name.textContent = country.name;
    const difficulty = document.createElement('span');
    const info = difficultyOf(country);
    difficulty.className = `difficulty difficulty-${info.tone}`;
    difficulty.textContent = info.label;
    top.append(swatch, name, difficulty);

    const neighbors = country.neighbors.length + country.seaNeighbors.length;
    const meta = document.createElement('div');
    meta.className = 'selected-country-meta';
    const parts = [
      `доход ${formatCount(country.income)}`,
      `население ${formatPopulation(country.population)}`,
      `${neighbors} ${pluralNeighbor(neighbors)}`
    ];
    if (country.capitalName) parts.push(`столица ${country.capitalName}`);
    meta.textContent = parts.join(' · ');

    const hint = document.createElement('div');
    hint.className = 'selected-country-hint';
    hint.textContent =
      country.income >= 100
        ? 'Сверхдержава: много доходов, людей и соседей. Хороший выбор для первой кампании.'
        : country.income >= 40
          ? 'Крупная держава: хватает ресурсов на несколько фронтов и быстрый рост армии.'
          : country.income >= 15
            ? 'Средняя держава: есть пространство для манёвра, но каждый конфликт нужно выбирать.'
            : 'Малый старт. Придётся действовать быстро, беречь дивизии и искать слабых соседей.';

    this.selectedEl.append(top, meta, hint);
  }

  pickRandom() {
    if (this.playable.length === 0) return;
    const country = this.playable[Math.floor(Math.random() * this.playable.length)];
    this.selectCountry(country.id);
    this.searchEl?.focus();
  }

  startSelected() {
    if (!this.selectedId) return;
    this.onStart?.(this.selectedId);
  }
}

function difficultyOf(country) {
  if (country.income >= 100) return { label: 'Сверхдержава', tone: 'great' };
  if (country.income >= 40) return { label: 'Великая держава', tone: 'major' };
  if (country.income >= 15) return { label: 'Средняя держава', tone: 'medium' };
  return { label: 'Малый старт', tone: 'small' };
}

function pluralNeighbor(value) {
  const n = Math.abs(value) % 100;
  const n1 = n % 10;
  if (n > 10 && n < 20) return 'соседей';
  if (n1 > 1 && n1 < 5) return 'соседа';
  if (n1 === 1) return 'сосед';
  return 'соседей';
}
