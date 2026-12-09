import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (name) =>
  JSON.parse(fs.readFileSync(new URL(`../data/world/${name}`, import.meta.url), 'utf8'));

const countries = read('countries.json');
const geo = read('countries.geojson');
const cities = read('cities.json');

const countryById = new Map(countries.map((country) => [country.id, country]));
const geometryById = new Map(
  geo.features.map((feature) => [feature.properties.id, feature.geometry])
);

test('набор мира: 241 страна и геометрия для каждой', () => {
  assert.equal(countries.length, 241);
  assert.equal(geo.features.length, 241);
  assert.equal(countryById.size, countries.length);
  for (const country of countries) {
    assert.ok(geometryById.has(country.id), `${country.id}: нет геометрии`);
  }
});

test('у каждой страны есть доход, население и допустимая местность', () => {
  const allowed = new Set(['plains', 'forest', 'hills', 'mountains', 'desert', 'marsh', 'urban']);
  for (const country of countries) {
    assert.equal(typeof country.name, 'string');
    assert.ok(country.name.length > 0);
    assert.ok(Number.isFinite(country.income) && country.income > 0, `${country.id}: доход`);
    assert.ok(Number.isFinite(country.population) && country.population >= 0, `${country.id}: население`);
    assert.ok(allowed.has(country.terrain), `${country.id}: ${country.terrain}`);
    assert.equal(typeof country.playable, 'boolean');
  }
});

test('столицы и центры стран лежат в валидных координатах', () => {
  let withCapitalName = 0;
  for (const country of countries) {
    assert.ok(Array.isArray(country.capital) && country.capital.length === 2, `${country.id}: нет центра`);
    const [lon, lat] = country.capital;
    assert.ok(Number.isFinite(lon) && lon >= -180 && lon <= 180, `${country.id}: lon ${lon}`);
    assert.ok(Number.isFinite(lat) && lat >= -58 && lat <= 85, `${country.id}: lat ${lat}`);
    if (country.capitalName) {
      withCapitalName += 1;
      assert.equal(typeof country.capitalName, 'string');
    }
  }
  assert.ok(withCapitalName >= 190, `столиц с названием: ${withCapitalName}`);
});

test('граф стран симметричен, сухопутные и морские связи не дублируются', () => {
  for (const country of countries) {
    for (const neighborId of country.neighbors) {
      const neighbor = countryById.get(neighborId);
      assert.ok(neighbor, `${country.id}: нет соседа ${neighborId}`);
      assert.ok(neighbor.neighbors.includes(country.id), `${country.id} ↔ ${neighborId} несимметричны`);
      assert.ok(!country.seaNeighbors.includes(neighborId), `${country.id}: связь и суша, и море`);
    }
    for (const neighborId of country.seaNeighbors) {
      const neighbor = countryById.get(neighborId);
      assert.ok(neighbor, `${country.id}: нет морского соседа ${neighborId}`);
      assert.ok(neighbor.seaNeighbors.includes(country.id), `${country.id} ↔ ${neighborId}: море несимметрично`);
      assert.ok(!country.neighbors.includes(neighborId), `${country.id}: связь и море, и суша`);
    }
  }
});

test('играбельность: не менее 200 стран имеют внешнюю связь', () => {
  const playable = countries.filter((country) => country.playable);
  assert.ok(playable.length >= 200, `играбельных стран: ${playable.length}`);
  for (const country of countries) {
    const neighbors = country.neighbors.length + country.seaNeighbors.length;
    assert.equal(country.playable, neighbors > 0, `${country.id}: playable не совпадает со связями`);
  }
});

test('города: крупные точки мира с валидными координатами', () => {
  assert.ok(cities.length >= 450, `городов: ${cities.length}`);
  const ids = new Set();
  for (const city of cities) {
    assert.ok(city.id && !ids.has(city.id), `${city.id}: повтор или пустой id`);
    ids.add(city.id);
    assert.ok(typeof city.name === 'string' && city.name.length > 0, `${city.id}: нет названия`);
    assert.ok(Number.isFinite(city.lon) && city.lon >= -180 && city.lon <= 180, `${city.id}: lon`);
    assert.ok(Number.isFinite(city.lat) && city.lat >= -58 && city.lat <= 85, `${city.id}: lat`);
    assert.ok(Number.isFinite(city.population) && city.population >= 0, `${city.id}: население`);
    assert.ok(
      city.capital === true || city.population >= 1_000_000,
      `${city.id}: не столица и меньше миллиона`
    );
  }
  assert.ok(cities.filter((city) => city.capital).length >= 150, 'слишком мало столиц');
  assert.ok(cities.filter((city) => city.population >= 1_000_000).length >= 350, 'слишком мало миллионников');
});
