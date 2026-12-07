#version 300 es
precision highp float;
precision highp sampler3D;

uniform sampler3D stateTexture;
uniform sampler3D weatherTexture;
uniform ivec3 gridSize;
uniform int layer;
uniform float deltaTime;
uniform float simulationTime;
uniform float surfaceHeating;
uniform float moistureSupply;
uniform float horizontalWind;

layout(location = 0) out vec4 nextState;
layout(location = 1) out vec4 nextWeather;

float terrainHeight(vec2 xz)
{
  float broad = sin(xz.x * 6.28318 * 1.4) * cos(xz.y * 6.28318 * 1.1);
  float ridge = sin((xz.x + xz.y * 0.4) * 6.28318 * 3.2);
  return 0.09 + 0.035 * broad + 0.015 * ridge;
}

vec3 terrainNormal(vec2 xz)
{
  vec2 spacing = 1.0 / vec2(gridSize.x, gridSize.z);
  float slopeX = (terrainHeight(xz + vec2(spacing.x, 0.0)) - terrainHeight(xz - vec2(spacing.x, 0.0)))
    / (2.0 * spacing.x);
  float slopeZ = (terrainHeight(xz + vec2(0.0, spacing.y)) - terrainHeight(xz - vec2(0.0, spacing.y)))
    / (2.0 * spacing.y);
  return normalize(vec3(-slopeX, 1.0, -slopeZ));
}

void main()
{
  ivec2 xy = ivec2(gl_FragCoord.xy);
  ivec3 cell = ivec3(xy, layer);
  vec3 uvw = (vec3(cell) + 0.5) / vec3(gridSize);
  if (xy.x >= gridSize.x || xy.y >= gridSize.y || layer >= gridSize.z) {
    nextState = vec4(0.0);
    nextWeather = vec4(0.0);
    return;
  }

  if (uvw.y <= terrainHeight(uvw.xz)) {
    nextState = vec4(0.0);
    nextWeather = vec4(0.0);
    return;
  }

  vec4 oldState = texture(stateTexture, uvw);
  vec3 back = clamp(uvw - oldState.xyz * deltaTime, vec3(0.002), vec3(0.998));
  back.y = max(back.y, terrainHeight(back.xz) + 0.5 / float(gridSize.y));
  vec4 state = texture(stateTexture, back);
  vec4 weather = texture(weatherTexture, back);

  float height = back.y;
  float dx = back.x - 0.5;
  float dz = back.z - 0.5;
  float plume = exp(-(dx * dx * 24.0 + dz * dz * 24.0)) * exp(-height * 8.0);
  float gust = sin(back.x * 31.0 + back.z * 19.0 + simulationTime * 0.7)
    * cos(back.y * 27.0 - simulationTime * 0.5);

  float ambientTemperature = 0.12 - 0.22 * height;
  float temperature = state.w;
  temperature += (surfaceHeating * plume * 0.7 - (temperature - ambientTemperature) * 0.08) * deltaTime;

  vec3 velocity = state.xyz;
  velocity.x += (horizontalWind - velocity.x) * 0.12 * deltaTime + gust * 0.006 * deltaTime;
  velocity.y += (temperature - ambientTemperature) * 0.7 * deltaTime;
  velocity.z += sin(back.x * 11.0 + simulationTime * 0.23) * 0.004 * deltaTime;
  velocity *= exp(-0.10 * deltaTime);
  float clearance = uvw.y - terrainHeight(uvw.xz);
  if (clearance < 1.5 / float(gridSize.y)) {
    vec3 normal = terrainNormal(uvw.xz);
    float normalVelocity = dot(velocity, normal);
    if (normalVelocity < 0.0)
      velocity -= normalVelocity * normal;
  }
  velocity = clamp(velocity, vec3(-0.5), vec3(0.5));

  float vapor = max(weather.b, 0.0) + moistureSupply * plume * 0.12 * deltaTime;
  float saturation = clamp(0.38 + temperature * 0.35 - height * 0.08, 0.16, 0.82);
  float condensation = max(vapor - saturation, 0.0) * min(1.0, deltaTime * 1.8);
  vapor -= condensation;
  temperature += condensation * 0.35;
  float cloud = max(weather.r * exp(-0.045 * deltaTime) + condensation * 0.9, 0.0);
  float terminalSpeed = 0.10 + 0.18 * clamp(weather.g, 0.0, 1.0);
  vec3 rainBack = clamp(uvw - (oldState.xyz - vec3(0.0, terminalSpeed, 0.0)) * deltaTime,
    vec3(0.002), vec3(0.998));
  float advectedRain = texture(weatherTexture, rainBack).g;
  float rain = max(advectedRain * exp(-0.08 * deltaTime)
    + max(cloud - 0.36, 0.0) * 0.035 * deltaTime, 0.0);
  float rainEvaporation = min(rain, max(saturation - vapor, 0.0) * 0.08 * deltaTime);
  rain -= rainEvaporation;
  vapor += rainEvaporation;
  temperature -= rainEvaporation * 0.35;
  velocity.y -= rain * 0.16 * deltaTime;
  rain *= smoothstep(0.0, 2.0 / float(gridSize.y), clearance);
  cloud = max(cloud - rain * 0.18 * deltaTime, 0.0);

  nextState = vec4(velocity, temperature);
  nextWeather = vec4(clamp(cloud, 0.0, 1.0), clamp(rain, 0.0, 1.0), clamp(vapor, 0.0, 1.0), 0.0);
}
