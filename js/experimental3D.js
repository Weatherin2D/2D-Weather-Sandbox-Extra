'use strict';

(async function startExperimental3D() {
  const canvas = document.getElementById('weather3DCanvas');
  const status = document.getElementById('status');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
  if (!gl) {
    status.textContent = 'This experimental solver requires WebGL2.';
    return;
  }

  const floatColorBuffer = gl.getExtension('EXT_color_buffer_float');
  if (!floatColorBuffer) {
    status.textContent = 'This GPU cannot render floating-point 3D simulation fields.';
    return;
  }

  const floatLinear = gl.getExtension('OES_texture_float_linear');
  const NX = 64;
  const NY = 40;
  const NZ = 48;
  const GRID = new Int32Array([ NX, NY, NZ ]);
  const VERTEX_PATH = 'shaders/vertex/weather3DSolver.vert';
  const STEP_PATH = 'shaders/fragment/weather3DStep.frag';
  const VOLUME_PATH = 'shaders/fragment/weather3DVolume.frag';
  let stateCurrent;
  let stateNext;
  let weatherCurrent;
  let weatherNext;
  let divergenceTexture;
  let pressureCurrent;
  let pressureNext;
  let framebuffer;
  let stepProgram;
  let divergenceProgram;
  let pressureProgram;
  let projectProgram;
  let volumeProgram;
  let stepUniforms;
  let divergenceUniforms;
  let pressureUniforms;
  let projectUniforms;
  let volumeUniforms;
  let paused = false;
  let simulationTime = 0;
  let lastFrameTime = 0;
  let elapsed = 0;

  function setStatus(message) {
    status.textContent = message;
  }

  async function loadSource(path) {
    const response = await fetch(path);
    if (!response.ok)
      throw new Error('Could not load ' + path + ' (' + response.status + ')');
    return await response.text();
  }

  function compileShader(type, source, name) {
    const shader = gl.createShader(type);
    if (!shader)
      throw new Error('Could not allocate ' + name);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const message = gl.getShaderInfoLog(shader) || 'Unknown shader compilation error';
      gl.deleteShader(shader);
      throw new Error(name + ': ' + message);
    }
    return shader;
  }

  function createProgram(vertexSource, fragmentSource, label) {
    const vertex = compileShader(gl.VERTEX_SHADER, vertexSource, label + ' vertex shader');
    const fragment = compileShader(gl.FRAGMENT_SHADER, fragmentSource, label + ' fragment shader');
    const program = gl.createProgram();
    if (!program)
      throw new Error('Could not allocate ' + label + ' program');
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const message = gl.getProgramInfoLog(program) || 'Unknown program link error';
      gl.deleteProgram(program);
      throw new Error(label + ': ' + message);
    }
    return program;
  }

  function makeUniforms(program, names) {
    const uniforms = {};
    for (const name of names)
      uniforms[name] = gl.getUniformLocation(program, name);
    return uniforms;
  }

  function makeVolumeTexture(data) {
    const texture = gl.createTexture();
    if (!texture)
      throw new Error('Could not allocate a 3D simulation texture');
    gl.bindTexture(gl.TEXTURE_3D, texture);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, floatLinear ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, floatLinear ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA32F, NX, NY, NZ, 0, gl.RGBA, gl.FLOAT, data);
    return texture;
  }

  function makeInitialFields() {
    const cells = NX * NY * NZ;
    const state = new Float32Array(cells * 4);
    const weather = new Float32Array(cells * 4);
    let offset = 0;
    for (let z = 0; z < NZ; z++) {
      const nz = (z + 0.5) / NZ;
      for (let y = 0; y < NY; y++) {
        const height = (y + 0.5) / NY;
        const temperature = 0.12 - 0.22 * height;
        const vaporProfile = 0.43 - 0.16 * height;
        for (let x = 0; x < NX; x++) {
          const nx = (x + 0.5) / NX;
          const dx = nx - 0.5;
          const dz = nz - 0.5;
          const seed = Math.exp(-(dx * dx + dz * dz) * 24.0) * Math.exp(-height * 3.2);
          state[offset] = 0;
          state[offset + 1] = 0;
          state[offset + 2] = 0;
          state[offset + 3] = temperature + seed * 0.015;
          weather[offset] = seed * 0.85;
          weather[offset + 1] = 0;
          weather[offset + 2] = Math.min(0.9, vaporProfile + seed * 0.035);
          weather[offset + 3] = 0;
          offset += 4;
        }
      }
    }
    return { state, weather };
  }

  function createLayerFramebuffer() {
    const framebuffer = gl.createFramebuffer();
    if (!framebuffer)
      throw new Error('Could not allocate a simulation framebuffer');
    return framebuffer;
  }

  function attachLayer(framebuffer, first, second, layer) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, first, 0, layer);
    if (second) {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, second, 0, layer);
      gl.drawBuffers([ gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1 ]);
    } else {
      gl.drawBuffers([ gl.COLOR_ATTACHMENT0 ]);
    }
  }

  function verifyFramebuffer() {
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
      throw new Error('3D simulation framebuffer is incomplete');
  }

  function drawLayers(outputFirst, outputSecond, uniforms) {
    for (let layer = 0; layer < NZ; layer++) {
      attachLayer(framebuffer, outputFirst, outputSecond, layer);
      gl.uniform1i(uniforms.layer, layer);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }

  function updateSimulation(deltaTime) {
    gl.viewport(0, 0, NX, NY);
    gl.useProgram(stepProgram);
    gl.uniform1i(stepUniforms.stateTexture, 0);
    gl.uniform1i(stepUniforms.weatherTexture, 1);
    gl.uniform3iv(stepUniforms.gridSize, GRID);
    gl.uniform1f(stepUniforms.deltaTime, deltaTime);
    gl.uniform1f(stepUniforms.simulationTime, simulationTime);
    gl.uniform1f(stepUniforms.surfaceHeating, Number(document.getElementById('heat').value));
    gl.uniform1f(stepUniforms.moistureSupply, Number(document.getElementById('moisture').value));
    gl.uniform1f(stepUniforms.horizontalWind, Number(document.getElementById('wind').value) * 0.06);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_3D, stateCurrent);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, weatherCurrent);
    drawLayers(stateNext, weatherNext, stepUniforms);

    gl.useProgram(divergenceProgram);
    gl.uniform1i(divergenceUniforms.stateTexture, 0);
    gl.uniform3iv(divergenceUniforms.gridSize, GRID);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_3D, stateNext);
    drawLayers(divergenceTexture, null, divergenceUniforms);

    gl.useProgram(pressureProgram);
    gl.uniform1i(pressureUniforms.pressureTexture, 0);
    gl.uniform1i(pressureUniforms.divergenceTexture, 1);
    gl.uniform3iv(pressureUniforms.gridSize, GRID);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, divergenceTexture);
    for (let iteration = 0; iteration < 12; iteration++) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_3D, pressureCurrent);
      drawLayers(pressureNext, null, pressureUniforms);
      [ pressureCurrent, pressureNext ] = [ pressureNext, pressureCurrent ];
    }

    gl.useProgram(projectProgram);
    gl.uniform1i(projectUniforms.stateTexture, 0);
    gl.uniform1i(projectUniforms.pressureTexture, 1);
    gl.uniform3iv(projectUniforms.gridSize, GRID);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_3D, stateNext);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, pressureCurrent);
    drawLayers(stateCurrent, null, projectUniforms);

    [ weatherCurrent, weatherNext ] = [ weatherNext, weatherCurrent ];
    simulationTime += deltaTime;
  }

  function resize() {
    const scale = Math.min(window.devicePixelRatio || 1, 1.25);
    const width = Math.max(1, Math.floor(window.innerWidth * scale));
    const height = Math.max(1, Math.floor(window.innerHeight * scale));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  function frame(now) {
    if (!lastFrameTime)
      lastFrameTime = now;
    const frameDelta = Math.min((now - lastFrameTime) * 0.001, 0.05);
    lastFrameTime = now;
    if (!paused) {
      elapsed += frameDelta;
      const fixedStep = 1 / 30;
      if (elapsed >= fixedStep) {
        updateSimulation(fixedStep);
        elapsed -= fixedStep;
      }
    }

    resize();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(volumeProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_3D, weatherCurrent);
    gl.uniform1i(volumeUniforms.weatherTexture, 0);
    gl.uniform2f(volumeUniforms.viewportSize, canvas.width, canvas.height);
    gl.uniform1f(volumeUniforms.simulationTime, simulationTime);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    requestAnimationFrame(frame);
  }

  try {
    setStatus('Compiling the volumetric solver…');
    const [ vertexSource, stepSource, divergenceSource, pressureSource, projectSource, volumeSource ] = await Promise.all([
      loadSource(VERTEX_PATH),
      loadSource(STEP_PATH),
      loadSource('shaders/fragment/weather3DDivergence.frag'),
      loadSource('shaders/fragment/weather3DPressure.frag'),
      loadSource('shaders/fragment/weather3DProject.frag'),
      loadSource(VOLUME_PATH),
    ]);
    stepProgram = createProgram(vertexSource, stepSource, '3D solver');
    divergenceProgram = createProgram(vertexSource, divergenceSource, '3D divergence solver');
    pressureProgram = createProgram(vertexSource, pressureSource, '3D pressure solver');
    projectProgram = createProgram(vertexSource, projectSource, '3D pressure projection');
    volumeProgram = createProgram(vertexSource, volumeSource, '3D volume renderer');
    stepUniforms = makeUniforms(stepProgram, [
      'stateTexture', 'weatherTexture', 'gridSize', 'layer', 'deltaTime',
      'simulationTime', 'surfaceHeating', 'moistureSupply', 'horizontalWind',
    ]);
    divergenceUniforms = makeUniforms(divergenceProgram, [ 'stateTexture', 'gridSize', 'layer' ]);
    pressureUniforms = makeUniforms(pressureProgram, [ 'pressureTexture', 'divergenceTexture', 'gridSize', 'layer' ]);
    projectUniforms = makeUniforms(projectProgram, [ 'stateTexture', 'pressureTexture', 'gridSize', 'layer' ]);
    volumeUniforms = makeUniforms(volumeProgram, [ 'weatherTexture', 'viewportSize', 'simulationTime' ]);
    const vao = gl.createVertexArray();
    if (!vao)
      throw new Error('Could not allocate the full-screen vertex array');
    gl.bindVertexArray(vao);
    const vertexBuffer = gl.createBuffer();
    if (!vertexBuffer)
      throw new Error('Could not allocate the full-screen vertex buffer');
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([ -1, -1, 3, -1, -1, 3 ]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const initial = makeInitialFields();
    const emptyField = new Float32Array(NX * NY * NZ * 4);
    stateCurrent = makeVolumeTexture(initial.state);
    stateNext = makeVolumeTexture(initial.state);
    weatherCurrent = makeVolumeTexture(initial.weather);
    weatherNext = makeVolumeTexture(initial.weather);
    divergenceTexture = makeVolumeTexture(emptyField);
    pressureCurrent = makeVolumeTexture(emptyField);
    pressureNext = makeVolumeTexture(emptyField);
    framebuffer = createLayerFramebuffer();
    attachLayer(framebuffer, stateNext, weatherNext, 0);
    verifyFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    for (let index = 0; index < 3; index++) {
      const input = document.getElementById([ 'heat', 'moisture', 'wind' ][index]);
      const output = document.getElementById([ 'heatValue', 'moistureValue', 'windValue' ][index]);
      input.addEventListener('input', () => { output.value = Number(input.value).toFixed(2); });
      output.value = Number(input.value).toFixed(2);
    }
    document.getElementById('pause').addEventListener('click', (event) => {
      paused = !paused;
      event.currentTarget.textContent = paused ? 'Resume' : 'Pause';
    });
    document.getElementById('reset').addEventListener('click', () => {
      const fields = makeInitialFields();
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_3D, stateCurrent);
      gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, NX, NY, NZ, gl.RGBA, gl.FLOAT, fields.state);
      gl.bindTexture(gl.TEXTURE_3D, stateNext);
      gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, NX, NY, NZ, gl.RGBA, gl.FLOAT, fields.state);
      gl.bindTexture(gl.TEXTURE_3D, weatherCurrent);
      gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, NX, NY, NZ, gl.RGBA, gl.FLOAT, fields.weather);
      gl.bindTexture(gl.TEXTURE_3D, weatherNext);
      gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, NX, NY, NZ, gl.RGBA, gl.FLOAT, fields.weather);
      gl.bindTexture(gl.TEXTURE_3D, divergenceTexture);
      gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, NX, NY, NZ, gl.RGBA, gl.FLOAT, emptyField);
      gl.bindTexture(gl.TEXTURE_3D, pressureCurrent);
      gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, NX, NY, NZ, gl.RGBA, gl.FLOAT, emptyField);
      gl.bindTexture(gl.TEXTURE_3D, pressureNext);
      gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, NX, NY, NZ, gl.RGBA, gl.FLOAT, emptyField);
      simulationTime = 0;
      elapsed = 0;
    });
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      paused = true;
      setStatus('The GPU context was lost. Reload this experimental 3D mode to continue.');
    });
    window.addEventListener('resize', resize);
    setStatus(floatLinear ? '3D solver running · pressure-projected 64 × 40 × 48 volume' : '3D solver running · nearest sampling');
    requestAnimationFrame(frame);
  } catch (error) {
    console.error('Experimental 3D solver failed to start', error);
    setStatus(error.message);
  }
})();
