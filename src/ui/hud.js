// Интерфейс: досье территории, подсказка у курсора, загрузка и ошибки.

import { formatCount, formatGdp, formatPopulation } from '../util/format.js';

export class Hud {
  constructor() {
    this.panel = document.getElementById('info-panel');
    this.nameEl = document.getElementById('info-name');
    this.regionEl = document.getElementById('info-region');
    this.popEl = document.getElementById('stat-pop');
    this.gdpEl = document.getElementById('stat-gdp');
    this.isoEl = document.getElementById('stat-iso');
    this.mapStatsEl = document.getElementById('map-stats');
    this.tooltip = document.getElementById('map-tooltip');
    this.loading = document.getElementById('loading');
    this.loadingText = document.getElementById('loading-text');
    this.loadingHint = document.getElementById('loading-hint');
    this.tooltipText = '';
    this.tooltipWidth = 0;
    this.tooltipHeight = 0;
  }

  setMapStats(count) {
    if (this.mapStatsEl) this.mapStatsEl.textContent = `${formatCount(count)} территорий`;
  }

  showCountry(feature) {
    if (!feature) {
      this.panel.classList.remove('has-selection');
      this.nameEl.textContent = 'Выберите страну';
      this.regionEl.textContent = 'Клик по карте — досье территории';
      this.popEl.textContent = '—';
      this.gdpEl.textContent = '—';
      this.isoEl.textContent = '—';
      return;
    }

    this.panel.classList.add('has-selection');
    this.nameEl.textContent = feature.name;
    this.regionEl.textContent = [feature.continent, feature.subregion].filter(Boolean).join(' · ');
    this.popEl.textContent = formatPopulation(feature.population);
    this.gdpEl.textContent = formatGdp(feature.gdp);
    this.isoEl.textContent = feature.iso || '—';
  }

  showTooltip(feature, clientX, clientY) {
    if (feature.name !== this.tooltipText) {
      this.tooltip.textContent = feature.name;
      this.tooltipText = feature.name;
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
    if (this.tooltip.hidden) return;
    this.tooltip.hidden = true;
    this.tooltipText = '';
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
