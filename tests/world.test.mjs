import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (name) =>
  JSON.parse(fs.readFileSync(new URL(`../data/world/${name}`, import.meta.url), 'utf8'));

const countries = read('countries.json');
const provinces = read('provinces.json');
const geo = read('provinces.geojson');
const cities = read('cities.json');

const countryById = new Map(countries.map((country) => [country.id, country]));
const provinceById = new Map(provinces.map((province) => [province.id, province]));
const geometryById = new Map(
  geo.features.map((feature) => [feature.properties.id, feature.geometry])
);

test('набор мира: 241 страна и не менее 400 провинций', () => {
  assert.equal(countries.length, 241);
  assert.ok(provinces.length >= 400, `провинций: ${provinces.length}`);
  assert.equal(countryById.size, countries.length);
  assert.equal(provinceById.size, provinces.length);
});

test('у каждой провинции есть валидная страна и геометрия', () => {
  for (const province of provinces) {
    assert.ok(countryById.has(province.countryId), `${province.id}: неизвестная страна`);
    assert.ok(geometryById.has(province.id), `${province.id}: нет геометрии`);
    assert.equal(typeof province.name, 'string');
    assert.ok(province.name.length > 0);
    assert.ok(province.regiments >= 2, `${province.id}: гарнизон меньше 2`);
    assert.ok(province.income > 0, `${province.id}: доход <= 0`);
  }
});

test('граф соседства симметричен и не содержит висячих ссылок', () => {
  for (const province of provinces) {
    for (const neighborId of province.neighbors) {
      const neighbor = provinceById.get(neighborId);
      assert.ok(neighbor, `${province.id}: нет соседа ${neighborId}`);
      assert.ok(neighbor.neighbors.includes(province.id), `${province.id} ↔ ${neighborId} несимметричны`);
    }
    for (const neighborId of province.seaNeighbors) {
      const neighbor = provinceById.get(neighborId);
      assert.ok(neighbor, `${province.id}: нет морского соседа ${neighborId}`);
      assert.ok(neighbor.seaNeighbors.includes(province.id), `${province.id} ↔ ${neighborId}: море несимметрично`);
      assert.ok(!province.neighbors.includes(neighborId), `${province.id}: сухопутная и морская связь дублируются`);
    }
  }
});

test('столицы принадлежат своим странам и помечены в провинциях', () => {
  for (const country of countries) {
    assert.ok(country.capitalProvinceId, `${country.id}: нет столицы`);
    const capital = provinceById.get(country.capitalProvinceId);
    assert.ok(capital, `${country.id}: столичная провинция не найдена`);
    assert.equal(capital.countryId, country.id, `${country.id}: столица в чужой провинции`);
    assert.equal(capital.isCapital, true);
  }
});

test('центры провинций лежат в [lon, lat] и попадают в bbox геометрии', () => {
  for (const province of provinces) {
    const [lon, lat] = province.center;
    assert.ok(Number.isFinite(lon) && lon >= -180 && lon <= 180, `${province.id}: lon ${lon}`);
    assert.ok(Number.isFinite(lat) && lat >= -90 && lat <= 90, `${province.id}: lat ${lat}`);

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const geometry = geometryById.get(province.id);
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    for (const rings of polygons) {
      for (const [x, y] of rings[0]) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    const margin = 0.2;
    assert.ok(
      lon >= minX - margin && lon <= maxX + margin && lat >= minY - margin && lat <= maxY + margin,
      `${province.id}: центр [${lon}, ${lat}] вне bbox [${minX}, ${minY}, ${maxX}, ${maxY}]`
    );
  }
});

test('играбельность: не менее 180 стран имеют внешнюю границу', () => {
  const playable = countries.filter((country) => country.playable);
  assert.ok(playable.length >= 180, `играбельных стран: ${playable.length}`);
  for (const country of countries) {
    assert.equal(typeof country.playable, 'boolean');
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

test('местность входит в известный набор', () => {
  const allowed = new Set(['plains', 'forest', 'hills', 'mountains', 'desert', 'marsh', 'urban']);
  for (const province of provinces) {
    assert.ok(allowed.has(province.terrain), `${province.id}: ${province.terrain}`);
  }
});
