# IRON ATLAS — данные

Единый источник правды по форматам. Все игровые числа и тексты должны жить в `data/`, а не в коде логики.

## 1. Источники

| Файл | Источник | Размер | В git |
|---|---|---|---|
| `data/geo/admin1-10m.geojson` | Natural Earth 1:10m Admin 1 States/Provinces | ~40 МБ | нет |
| `data/geo/countries.geojson` | Natural Earth 1:50m Admin 0 Countries | ~3 МБ | да (исторически) |
| `data/geo/populated-places.geojson` | Natural Earth Populated Places | ~5 МБ | нет |

Сырые файлы скачиваются в `data/geo/` и не коммитятся: они большие и воспроизводимы. Временные файлы `mapshaper` лежат в `data/world/.build/` и тоже игнорируются.

Лицензия Natural Earth — public domain.

## 2. Генерация мира (M1)

Скрипт: `tools/build-provinces.mjs`. Требует Node.js и `mapshaper` (devDependency).

```powershell
$env:Path = "C:\Program Files\nodejs;" + $env:Path
$env:NODE_OPTIONS = "--max-old-space-size=4096"
node tools/build-provinces.mjs --target=420 --simplify=12% --sea=1.5
```

Что делает скрипт:

1. Читает admin-1 (4578 регионов), admin-0 (241 страна) и populated places.
2. Отбрасывает Антарктиду и территории без страны admin-0.
3. Определяет столицу страны по `adm0cap = 1` из populated places.
4. Кластеризует admin-1 внутри каждой страны: сначала по соседству, затем присоединяет мелкие кластеры к ближайшим, пока не достигнуто целевое число провинций.
5. Растворяет внутренние границы через `mapshaper -dissolve pid`.
6. Упрощает геометрию до 12%, округляет координаты до 0.0001°.
7. Строит сухопутное соседство по общим границам, морское — по расстоянию между берегами (1.5°).
8. Считает население, ВВП, доход и гарнизон каждой провинции.
9. Помечает `playable` страны, у которых есть сухопутная или морская связь с другой страной.
10. Записывает `countries.json`, `provinces.json`, `provinces.geojson`, `manifest.json`.

Текущий результат: **241 страна, 418 провинций, 206 играбельных, 132 морских связи, 0 несимметричных связей**.

## 3. `data/world/provinces.json`

Справочник для логики. Геометрии здесь нет.

```json
{
  "id": "de-berlin",
  "name": "Берлин",
  "nameEn": "Berlin",
  "countryId": "de",
  "neighbors": ["de-bavaria", "de-north-rhine-westphalia", "dk", "nl-north-holland"],
  "seaNeighbors": ["se-stockholm"],
  "terrain": "hills",
  "coastal": true,
  "isCapital": true,
  "population": 32291184,
  "gdp": 1499772,
  "areaKm2": 138428,
  "income": 13,
  "center": [13.3996, 52.5238],
  "regiments": 4
}
```

| Поле | Назначение |
|---|---|
| `id` | Стабильный идентификатор: `iso-слаг`, только латиница, цифры и дефис |
| `name`, `nameEn` | Русское и английское названия |
| `countryId` | Страна-владелец на старте |
| `neighbors` | Сухопутные соседи, симметричный граф |
| `seaNeighbors` | Морские проливы и десантные переходы, симметричный граф |
| `terrain` | `plains`, `hills`, `mountains`, `forest`, `desert`, `marsh`, `urban` |
| `coastal` | Есть ли выход к морю |
| `isCapital` | Столичная провинция: +25% к защите, бейдж столицы |
| `population` | Население провинции, человек |
| `gdp` | ВВП провинции, млн долларов |
| `areaKm2` | Площадь, км² |
| `income` | Доход в казну за ход |
| `center` | `[lon, lat]` для бейджа полков и фокуса камеры |
| `regiments` | Стартовый гарнизон |

Стартовый гарнизон: **2 полка + 1 за столицу + 1, если население провинции больше 30 млн**. Доход: `1 + floor(sqrt(население_млн) × 1.8) + 2 за столицу`.

`center` всегда лежит внутри bbox итоговой геометрии: после упрощения мелких островов центр переносится в крупнейший сохранившийся полигон. Это проверяет `tests/world.test.mjs`.

## 4. `data/world/countries.json`

```json
{
  "id": "de",
  "iso": "DE",
  "name": "Германия",
  "nameEn": "Germany",
  "continent": "Европа",
  "subregion": "Western Europe",
  "color": "#4d533f",
  "capitalProvinceId": "de-berlin",
  "capitalName": "Berlin",
  "population": 83132799,
  "gdp": 3861123,
  "areaKm2": 356163,
  "income": 32,
  "provinceCount": 3,
  "playable": true
}
```

| Поле | Назначение |
|---|---|
| `id` | ISO-код в нижнем регистре (для составных стран — свой слаг) |
| `iso` | ISO 3166-1 alpha-2 в верхнем регистре |
| `name`, `nameEn` | Названия |
| `continent`, `subregion` | Регион; континент локализован |
| `color` | Цвет заливки на карте |
| `capitalProvinceId` | Стабильная ссылка на столичную провинцию |
| `capitalName` | Название столицы из populated places |
| `population`, `gdp`, `areaKm2` | Суммарные значения страны |
| `income` | Суммарный доход провинций |
| `provinceCount` | Число провинций |
| `playable` | `true`, если есть связь с другой страной |

`country.playable = false` означает, что страна полностью изолирована и в M1 не может участвовать в кампании. На карте она остаётся.

## 5. `data/world/cities.json`

Справочник крупных городов для слоя карты. Генерируется `tools/build-cities.mjs` из Natural Earth Populated Places.

```json
{
  "id": "city-1159127243",
  "name": "Vatican City",
  "nameEn": "Vatican City",
  "countryIso": "VA",
  "lon": 12.4534,
  "lat": 41.9033,
  "population": 832,
  "capital": true,
  "rank": 8
}
```

| Поле | Назначение |
|---|---|
| `id` | Стабильный `city-<ne_id>` |
| `name`, `nameEn` | Английское название из Natural Earth (метки пока не выводятся) |
| `countryIso` | ISO 3166-1 alpha-2 страны или `null` |
| `lon`, `lat` | Координаты города |
| `population` | Население из `pop_max` |
| `capital` | `true`, если это столица страны |
| `rank` | Картографический ранг Natural Earth |

Критерий отбора: столица страны **или** население от 1 млн. Сейчас **492 города**, из них 200 столиц и 395 миллионников. Антарктические станции исключены. Точки рисуются жёлтым поверх карты; размер зависит от населения и зума.

## 6. `data/world/provinces.geojson`

FeatureCollection только с геометрией. Каждый feature:

```json
{
  "type": "Feature",
  "properties": { "id": "de-berlin" },
  "geometry": { "type": "MultiPolygon", "coordinates": [] }
}
```

Используется рендерером и хит-тестом. Загрузчик `src/map/loader.js` объединяет геометрию со справочником по `id`, проецирует координаты в Меркатор и строит `Path2D`.

## 7. `data/world/manifest.json`

Служебные метаданные сборки:

```json
{
  "version": 1,
  "generatedAt": "2026-12-09T15:20:54.377Z",
  "source": "Natural Earth 1:10m admin-1 + 1:50m admin-0",
  "targetProvinces": 420,
  "simplify": "12%",
  "seaDegrees": 1.5,
  "countries": 241,
  "provinces": 418,
  "points": 85278
}
```

## 8. `data/balance.json`

Все числа, которые можно менять без правки кода:

```json
{
  "version": 1,
  "startYear": 2026,
  "monthsPerTurn": 1,
  "victoryShare": 0.25,
  "aiVictoryShare": 0.55,
  "economy": {
    "recruitCost": 25,
    "recruitManpower": 20,
    "regimentUpkeep": 1,
    "maxRegimentsPerProvince": 12,
    "startingTreasury": 25,
    "startingTreasuryPerIncome": 1,
    "startingManpowerBase": 20,
    "startingManpowerPerMillion": 0.3,
    "manpowerGrowthPerMillion": 0.08,
    "minManpowerGrowth": 1
  },
  "combat": {
    "attackPower": 4,
    "defensePower": 5,
    "capitalDefenseBonus": 0.25,
    "seaAttackPenalty": 0.3,
    "maxRounds": 6,
    "minAttackers": 2
  },
  "terrainDefense": {
    "plains": 1.0,
    "forest": 1.15,
    "hills": 1.2,
    "mountains": 1.35,
    "desert": 1.05,
    "marsh": 1.15,
    "urban": 1.25
  }
}
```

| Ключ | Смысл |
|---|---|
| `victoryShare` | Доля провинций мира для победы игрока |
| `aiVictoryShare` | Доля, после которой лидер ИИ побеждает |
| `recruitCost`, `recruitManpower` | Цена найма полка |
| `regimentUpkeep` | Содержание полка за ход |
| `startingTreasury` + `startingTreasuryPerIncome` | Стартовая казна |
| `startingManpowerBase` + `startingManpowerPerMillion` | Стартовые людские ресурсы |
| `manpowerGrowthPerMillion`, `minManpowerGrowth` | Рост людских ресурсов |
| `attackPower`, `defensePower` | База вероятности убийства в бою |
| `capitalDefenseBonus` | Бонус защиты столицы |
| `seaAttackPenalty` | Штраф морской атаки |
| `maxRounds` | Лимит раундов боя |
| `minAttackers` | Минимум атакующих полков |
| `terrainDefense` | Множитель защиты по местности |

## 9. Сохранение (M1)

Ключ localStorage: `iron-atlas-save-v1`. Версия схемы: `1`.

```json
{
  "version": 1,
  "seed": 184467,
  "rngState": 91234,
  "turn": 12,
  "playerId": "de",
  "status": "playing",
  "log": [{ "turn": 12, "text": "Вы захватили …", "kind": "capture" }],
  "countries": {
    "de": {
      "treasury": 80,
      "manpower": 64,
      "alive": true,
      "capitalLost": false
    }
  },
  "provinces": {
    "de-berlin": {
      "ownerId": "de",
      "regiments": 4,
      "moved": false
    }
  }
}
```

Правила:

- Геометрия и справочники в сохранение не дублируются — только стабильные `id`.
- `seed` и `rngState` обеспечивают продолжение детерминированной последовательности.
- `status`: `playing`, `won` или `lost`.
- Загружается только сохранение с текущей `version`; чужая версия игнорируется.
- Автосохранение — после каждого действия и конца хода.
- При завершении кампании сохранение удаляется, чтобы не начинать заново с экрана победы.

## 10. Соглашения

- Кодировка всех JSON и JS — UTF-8.
- Деньги — целые числа в условных единицах, никаких float в казне.
- Вероятности и броски — только через seeded RNG (`src/core/rng.js`).
- Интерфейс на русском; английские названия сохраняются для отладки и будущей локализации.
- Сгенерированные `data/world/*` коммитятся, сырые `data/geo/*` — нет.
