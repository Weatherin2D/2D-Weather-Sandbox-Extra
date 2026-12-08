'use strict';

const assert = require('node:assert/strict');
require('../js/saveLoad.js');

const saveLoad = global.WeatherSandbox.saveLoad;

const floats = new Float32Array([0, 10, 20, 30]);
const downscaled = saveLoad.resampleGrid(floats, 2, 2, 1, 1, 1);
assert.equal(downscaled[0], 15);

const walls = new Int8Array([0, 1, 2, 3]);
const nearest = saveLoad.resampleGrid(walls, 2, 2, 1, 1, 1, 'nearest');
assert.equal(nearest[0], 3);

const terrain = saveLoad.resampleTerrainHeight(
  new Float32Array([4, 8]), 2, 3, 300, 600, 12000, 16000);
assert.deepEqual(Array.from(terrain), [6, 9, 12]);

const terrainWalls = saveLoad.resampleTerrainWalls(
  new Int8Array([1, 0, -2, 4, 0, -1, 100, 0]), 1, 2, 1, 4, 100, 100);
assert.deepEqual(Array.from(terrainWalls), [
  1, 0, -4, 4,
  1, 0, -4, 4,
  0, -1, 100, 0,
  0, -1, 100, 0,
]);

const tallerTerrainDomain = saveLoad.resampleTerrainWalls(
  new Int8Array([1, 0, -2, 4, 0, -1, 100, 0]), 1, 2, 1, 4, 100, 200);
assert.deepEqual(Array.from(tallerTerrainDomain), [
  1, 0, -2, 4,
  0, -1, 100, 0,
  0, -1, 100, 0,
  0, -1, 100, 0,
]);

assert.throws(
  () => saveLoad.resampleGrid(new Float32Array(3), 2, 2, 1, 1, 1),
  /length does not match/
);
