# IRON ATLAS — данные

Единый источник правды по форматам. Все игровые числа и тексты должны жить в `data/`, а не в коде логики.

## 1. Источники

| Файл | Источник | Размер | В git |
|---|---|---|---|
| `data/geo/countries.geojson` | Natural Earth 1:50m Admin 0 Countries | ~3 МБ | да |
| `data/geo/admin1-10m.geojson` | Natural Earth 1:10m Admin 1 States/Provinces | ~40 МБ | нет |
| `data/geo/populated-places.geojson` | Natural Earth Populated Places | ~5 МБ | нет |

Сырые admin-1 и populated places скачиваются в `data/geo/` и не коммитятся: они большие и воспроизводимы. Временные файлы `mapshaper` лежат в `data/world/.build/` и тоже игнорируются.

Лицензия Natural Earth — public domain.

## 2. Генерация мира

Скрипт: `tools/build-provinces.mjs`. Требует Node.js и `mapshaper` (devDependency).

```powershell
$env:Path = "C:\Program Files\nodejs;" + $env:Path
$env:NODE_OPTIONS = "--max-old-space-size=4096"
node tools/build-provinces.mjs --target=420 --simplify=12% --sea=1.5
```

Что делает скрипт:

1. Читает admin-0 (241 страна), admin-1 (4578 регионов) и populated places.
2. Отбрасывает Антарктиду и территории без страны admin-0.
3. Определяет столицу страны по `adm0cap = 1` из populated places.
4. Кластеризует admin-1 внутри каждой страны и строит граф соседства.
5. **Сворачивает граф провинций в граф стран**: сухопутные и морские связи между провинциями разных стран становятся связями стран.
6. Считает доход, население и доминирующую местность каждой страны.
7. Упрощает геометрию стран до 30% и пишет `countries.geojson`.
8. Помечает `playable` страны, у которых есть сухопутная или морская связь.
9. Записывает `countries.json`, `countries.geojson`, `manifest.json`.

Провинции (`provinces.json`, `provinces.geojson`) остаются **промежуточными файлами сборки**: они нужны, чтобы получить соседство и доход, но в игру не загружаются и не коммитятся.

Текущий результат: **241 страна, 206 играбельных, 35 изолированных, 0 несимметричных связей**.

Города собираются отдельно:

```powershell
node tools/build-cities.mjs
```

Скрипт читает populated places и пишет `data/world/cities.json`: **1211 населённых пунктов** — все города и посёлки Natural Earth, от деревень до мегаполисов.

## 3. `data/world/countries.json`

Справочник стран и графа соседства.

```json
{
  "id": "de",
  "iso": "DE",
  "name": "Германия",
  "nameEn": "Germany",
  "continent": "Европа",
  "subregion": "Western Europe",
  "color": "#4d533f",
  "capital": [13.3996, 52.5238],
  "capitalName": "Berlin",
  "population": 83132799,
  "gdp": 3861123,
  "areaKm2": 356163,
  "income": 32,
  "terrain": "hills",
  "neighbors": ["at", "be", "ch", "cz", "dk", "fr", "lu", "nl", "pl"],
  "seaNeighbors": ["se"],
  "playable": true
}
```

| Поле | Назначение |
|---|---|
| `id` | Стабильный идентификатор: ISO в нижнем регистре или слаг |
| `iso` | ISO 3166-1 alpha-2 |
| `name`, `nameEn` | Русское и английское названия |
| `continent`, `subregion` | Регион; континент локализован |
| `color` | Цвет заливки на карте |
| `capital` | `[lon, lat]` столицы или геометрического центра |
| `capitalName` | Название столицы из Natural Earth (может быть `null`) |
| `population` | Население страны, человек |
| `gdp` | ВВП, млн долларов |
| `areaKm2` | Площадь, км² |
| `income` | Доход в казну за игровой месяц |
| `terrain` | Доминирующая местность: `plains`, `hills`, `mountains`, `forest`, `desert`, `marsh`, `urban` |
| `neighbors` | Сухопутные соседи, симметричный граф |
| `seaNeighbors` | Морские проливы и десантные переходы, симметричный граф |
| `playable` | `true`, если есть хотя бы одна связь с другой страной |

Доход: сумма доходов admin-1 регионов страны, `1 + floor(sqrt(население_млн) × 1.8) + 2 за столичный регион`. Значения фиксируются при сборке.

## 4. `data/world/countries.geojson`

FeatureCollection стран, упрощённый до 30%. Каждый feature:

```json
{
  "type": "Feature",
  "properties": { "id": "de" },
  "geometry": { "type": "MultiPolygon", "coordinates": [] }
}
```

Используется рендерером и хит-тестом. Загрузчик `src/map/loader.js` объединяет геометрию со справочником по `id`, проецирует координаты в Меркатор и строит `Path2D`.

## 5. `data/world/cities.json`

Справочник населённых пунктов для слоя ночных огней.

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

Отбор: все populated places с валидными координатами; Антарктические станции исключены. Сейчас **1211 населённых пунктов**, из них 200 столиц и 395 миллионников. Каждый пункт рисуется скоплением жёлтых огней с мягким свечением; плотность и разброс зависят от населения и зума. Маленькие посёлки дают 1–3 огонька, мегаполисы — десятки.

## 6. `data/world/manifest.json`

Служебные метаданные сборки:

```json
{
  "version": 2,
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

`provinces` — число промежуточных провинций, а не игровых территорий. Игра использует только `countries` и `countries.geojson`.

## 7. `data/balance.json`

Все числа, которые можно менять без правки кода:

```json
{
  "version": 4,
  "startYear": 2026,
  "victoryShare": 0.25,
  "aiVictoryShare": 0.55,
  "time": {
    "monthsPerSecond": 1,
    "speeds": [0, 1, 2, 4]
  },
  "economy": {
    "divisionManpower": 20,
    "divisionEquipment": 15,
    "divisionUpkeep": 1,
    "maxDivisionsPerCountry": 12,
    "startingTreasury": 25,
    "startingTreasuryPerIncome": 1,
    "startingManpowerBase": 20,
    "startingManpowerPerMillion": 0.3,
    "startingEquipmentBase": 10,
    "startingEquipmentPerIncome": 0.25,
    "manpowerGrowthPerMillion": 0.08,
    "minManpowerGrowth": 1,
    "equipmentProductionPerIncome": 0.15,
    "minEquipmentProduction": 1
  },
  "army": {
    "startingDivisions": 2,
    "populationBonusThreshold": 30000000,
    "incomeBonusThreshold": 50,
    "maxStartingDivisions": 4,
    "moveMonths": 1,
    "seaMoveMonths": 1.8,
    "cooldownMonths": 0.5,
    "minAttackDivisions": 2
  },
  "divisions": {
    "templates": {
      "infantry": { "name": "Пехотная", "manpower": 20, "equipment": 15, "attack": 1, "defense": 1, "speed": 1, "upkeep": 1 },
      "artillery": { "name": "Артиллерийская", "manpower": 25, "equipment": 35, "attack": 1.45, "defense": 0.85, "speed": 0.8, "upkeep": 2 },
      "motorized": { "name": "Моторизованная", "manpower": 25, "equipment": 30, "attack": 1.15, "defense": 0.95, "speed": 1.4, "upkeep": 2 },
      "armor": { "name": "Танковая", "manpower": 30, "equipment": 55, "attack": 1.7, "defense": 1.2, "speed": 1.2, "upkeep": 3 }
    }
  },
  "buildings": {
    "maxPerCountry": 10,
    "starting": {
      "factoryPerIncome": 20,
      "minePerIncome": 25,
      "powerIncomeThreshold": 60,
      "maxFactory": 4,
      "maxMine": 3,
      "maxPower": 1
    },
    "types": {
      "factory": { "name": "Завод", "treasury": 40, "equipment": 10, "months": 3, "incomePerMonth": 0, "equipmentPerMonth": 2 },
      "mine": { "name": "Шахта", "treasury": 25, "equipment": 0, "months": 2, "incomePerMonth": 2, "equipmentPerMonth": 0 },
      "power": { "name": "Электростанция", "treasury": 70, "equipment": 20, "months": 4, "incomePerMonth": 1, "equipmentPerMonth": 2 }
    }
  },
  "combat": {
    "attackPower": 4,
    "defensePower": 5,
    "seaAttackPenalty": 0.3,
    "maxRounds": 6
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
| `victoryShare` | Доля стран мира для победы игрока |
| `aiVictoryShare` | Доля, после которой лидер ИИ побеждает |
| `time.monthsPerSecond` | Месяцев за реальную секунду на скорости 1× |
| `time.speeds` | Доступные скорости; 0 — пауза |
| `divisions.templates` | Шаблоны дивизий: цена, атака, защита, скорость, содержание |
| `buildings.types` | Заводы, шахты и электростанции: цена, время, эффект |
| `buildings.maxPerCountry` | Предел сооружений в стране |
| `buildings.starting` | Стартовые сооружения по доходу |
| `maxDivisionsPerCountry` | Предел гарнизона |
| `startingTreasury` + `startingTreasuryPerIncome` | Стартовая казна |
| `startingManpowerBase` + `startingManpowerPerMillion` | Стартовые людские ресурсы |
| `startingEquipmentBase` + `startingEquipmentPerIncome` | Стартовое снаряжение |
| `manpowerGrowthPerMillion`, `minManpowerGrowth` | Рост людей за месяц |
| `equipmentProductionPerIncome`, `minEquipmentProduction` | Производство снаряжения за месяц |
| `startingDivisions` + бонусы | Стартовый гарнизон |
| `moveMonths`, `seaMoveMonths` | Длительность похода |
| `cooldownMonths` | Отдых после прибытия/приказа |
| `minAttackDivisions` | Минимум дивизий для приказа |
| `attackPower`, `defensePower` | База вероятности убийства в бою |
| `seaAttackPenalty` | Штраф морской атаки |
| `maxRounds` | Лимит раундов боя |
| `terrainDefense` | Множитель защиты по местности |

## 8. Сохранение (M1)

Ключ localStorage: `iron-atlas-save-v4`. Версия схемы: `4`.

```json
{
  "version": 4,
  "seed": 184467,
  "rngState": 91234,
  "time": 12.4,
  "monthAccumulator": 0.4,
  "playerId": "de",
  "status": "playing",
  "nextArmyId": 245,
  "log": [{ "time": 12.4, "turn": 13, "text": "Вы захватили страну …", "kind": "capture" }],
  "powers": {
    "de": {
      "treasury": 80,
      "manpower": 64,
      "equipment": 32,
      "alive": true
    }
  },
  "territories": {
    "de": {
      "ownerId": "de",
      "buildings": { "factory": 1, "mine": 1, "power": 0 },
      "construction": null
    },
    "at": {
      "ownerId": "de",
      "buildings": { "factory": 0, "mine": 1, "power": 0 },
      "construction": { "type": "mine", "monthsLeft": 1, "totalMonths": 2 }
    }
  },
  "armies": [
    {
      "id": "army-1",
      "ownerId": "de",
      "countryId": "de",
      "units": { "infantry": 3, "artillery": 0, "motorized": 0, "armor": 0 },
      "moving": null,
      "readyAt": 0
    }
  ]
}
```

Правила:

- Геометрия и справочники в сохранение не дублируются — только стабильные `id`.
- `seed` и `rngState` обеспечивают продолжение детерминированной последовательности.
- `time` — игровое время в месяцах от января 2026; `monthAccumulator` — дробная часть до следующего начисления.
- `status`: `playing`, `won` или `lost`.
- `territories` хранит владельца, сооружения и текущую стройку каждой страны; `armies` — состав дивизий по шаблонам и армии в пути.
- Загружается только сохранение с текущей `version`; чужая версия игнорируется.
- При загрузке время ставится на паузу.
- Автосохранение — после приказов, смены скорости и периодически во время игры.
- При завершении кампании сохранение удаляется.

## 9. Соглашения

- Кодировка всех JSON и JS — UTF-8.
- Деньги — целые числа в условных единицах, никаких float в казне.
- Вероятности и броски — только через seeded RNG (`src/core/rng.js`).
- Интерфейс на русском; английские названия сохраняются для отладки и будущей локализации.
- Сгенерированные `data/world/countries.json`, `countries.geojson`, `cities.json` коммитятся; `provinces.*` и сырые `data/geo/*` — нет.
