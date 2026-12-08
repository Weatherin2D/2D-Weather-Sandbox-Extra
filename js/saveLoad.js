/**
 * Save/load helpers wrapping safe JSON parse and downloads.
 */
(function (global) {
  'use strict';

  function parseSaveJson(text) {
    var parse = global.safeJsonParse || JSON.parse;
    return parse(text);
  }

  function downloadBlob(filename, blob) {
    if (typeof global.download === 'function') {
      global.download(filename, blob);
      return;
    }
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () {
      try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ }
    }, 1000);
  }

  function resampleGrid(data, sourceWidth, sourceHeight, targetWidth, targetHeight, channels, method) {
    if (!ArrayBuffer.isView(data) || data instanceof DataView)
      throw new TypeError('Grid data must be a typed array');
    [sourceWidth, sourceHeight, targetWidth, targetHeight, channels].forEach(function (value) {
      if (!Number.isInteger(value) || value <= 0)
        throw new RangeError('Grid dimensions and channel count must be positive integers');
    });
    if (data.length !== sourceWidth * sourceHeight * channels)
      throw new RangeError('Grid data length does not match its dimensions');
    if (sourceWidth === targetWidth && sourceHeight === targetHeight)
      return data;

    var output = new data.constructor(targetWidth * targetHeight * channels);
    var nearest = method === 'nearest';
    for (var y = 0; y < targetHeight; y++) {
      var sourceY = (y + 0.5) * sourceHeight / targetHeight - 0.5;
      var y0 = Math.max(0, Math.floor(sourceY));
      var y1 = Math.min(sourceHeight - 1, y0 + 1);
      var ty = Math.max(0, Math.min(1, sourceY - y0));
      if (nearest) {
        y0 = Math.max(0, Math.min(sourceHeight - 1, Math.round(sourceY)));
        y1 = y0;
        ty = 0;
      }

      for (var x = 0; x < targetWidth; x++) {
        var sourceX = (x + 0.5) * sourceWidth / targetWidth - 0.5;
        var x0 = Math.max(0, Math.floor(sourceX));
        var x1 = Math.min(sourceWidth - 1, x0 + 1);
        var tx = Math.max(0, Math.min(1, sourceX - x0));
        if (nearest) {
          x0 = Math.max(0, Math.min(sourceWidth - 1, Math.round(sourceX)));
          x1 = x0;
          tx = 0;
        }

        var outOffset = (y * targetWidth + x) * channels;
        var topLeft = (y0 * sourceWidth + x0) * channels;
        var topRight = (y0 * sourceWidth + x1) * channels;
        var bottomLeft = (y1 * sourceWidth + x0) * channels;
        var bottomRight = (y1 * sourceWidth + x1) * channels;
        for (var channel = 0; channel < channels; channel++) {
          var top = data[topLeft + channel] * (1 - tx) + data[topRight + channel] * tx;
          var bottom = data[bottomLeft + channel] * (1 - tx) + data[bottomRight + channel] * tx;
          output[outOffset + channel] = top * (1 - ty) + bottom * ty;
        }
      }
    }
    return output;
  }

  function resampleTerrainHeight(data, sourceWidth, targetWidth, sourceResolutionY,
      targetResolutionY, sourceSimulationHeight, targetSimulationHeight) {
    if (!Number.isFinite(sourceSimulationHeight) || sourceSimulationHeight <= 0
        || !Number.isFinite(targetSimulationHeight) || targetSimulationHeight <= 0)
      throw new RangeError('Simulation heights must be positive finite values');
    var heights = resampleGrid(data, sourceWidth, 1, targetWidth, 1, 1);
    var sourceCellHeight = sourceSimulationHeight / sourceResolutionY;
    var targetCellHeight = targetSimulationHeight / targetResolutionY;
    var verticalScale = sourceCellHeight / targetCellHeight;
    for (var i = 0; i < heights.length; i++)
      heights[i] *= verticalScale;
    return heights;
  }

  function resampleTerrainWalls(data, sourceWidth, sourceResolutionY, targetWidth,
      targetResolutionY, sourceSimulationHeight, targetSimulationHeight) {
    if (!ArrayBuffer.isView(data) || data instanceof DataView)
      throw new TypeError('Terrain wall data must be a typed array');
    [sourceWidth, sourceResolutionY, targetWidth, targetResolutionY].forEach(function (value) {
      if (!Number.isInteger(value) || value <= 0)
        throw new RangeError('Grid dimensions must be positive integers');
    });
    if (!Number.isFinite(sourceSimulationHeight) || sourceSimulationHeight <= 0
        || !Number.isFinite(targetSimulationHeight) || targetSimulationHeight <= 0)
      throw new RangeError('Simulation heights must be positive finite values');
    if (data.length !== sourceWidth * sourceResolutionY * 4)
      throw new RangeError('Terrain wall data length does not match its dimensions');

    var output = new data.constructor(targetWidth * targetResolutionY * 4);
    var sourceCellHeight = sourceSimulationHeight / sourceResolutionY;
    var targetCellHeight = targetSimulationHeight / targetResolutionY;
    var verticalScale = sourceCellHeight / targetCellHeight;
    var emptyAir = [0, 255, 100, 0];

    for (var y = 0; y < targetResolutionY; y++) {
      var altitude = (y + 0.5) * targetCellHeight;
      var sourceY = Math.round(altitude / sourceCellHeight - 0.5);
      for (var x = 0; x < targetWidth; x++) {
        var outOffset = (y * targetWidth + x) * 4;
        if (altitude >= sourceSimulationHeight) {
          for (var airChannel = 0; airChannel < 4; airChannel++)
            output[outOffset + airChannel] = emptyAir[airChannel];
          continue;
        }

        var sourceX = Math.max(0, Math.min(sourceWidth - 1,
          Math.round((x + 0.5) * sourceWidth / targetWidth - 0.5)));
        sourceY = Math.max(0, Math.min(sourceResolutionY - 1, sourceY));
        var sourceOffset = (sourceY * sourceWidth + sourceX) * 4;
        output[outOffset] = data[sourceOffset];
        output[outOffset + 1] = data[sourceOffset + 1];
        var verticalDistance = data[sourceOffset + 2];
        output[outOffset + 2] = verticalDistance === 100 || verticalDistance === -100
          ? verticalDistance
          : Math.max(-127, Math.min(127, Math.round(verticalDistance * verticalScale)));
        output[outOffset + 3] = data[sourceOffset + 3];
      }
    }
    return output;
  }

  var NS = global.WeatherSandbox || (global.WeatherSandbox = {});
  NS.saveLoad = {
    parseSaveJson: parseSaveJson,
    downloadBlob: downloadBlob,
    resampleGrid: resampleGrid,
    resampleTerrainHeight: resampleTerrainHeight,
    resampleTerrainWalls: resampleTerrainWalls,
  };
})(typeof window !== 'undefined' ? window : globalThis);
