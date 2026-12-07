#version 300 es
precision highp float;
precision highp sampler3D;

uniform sampler3D pressureTexture;
uniform sampler3D divergenceTexture;
uniform ivec3 gridSize;
uniform int layer;

layout(location = 0) out vec4 nextPressure;

float terrainHeight(vec2 xz)
{
  float broad = sin(xz.x * 6.28318 * 1.4) * cos(xz.y * 6.28318 * 1.1);
  float ridge = sin((xz.x + xz.y * 0.4) * 6.28318 * 3.2);
  return 0.09 + 0.035 * broad + 0.015 * ridge;
}

ivec3 boundedCell(ivec3 cell)
{
  return clamp(cell, ivec3(0), gridSize - 1);
}

bool isSolid(ivec3 cell)
{
  vec3 position = (vec3(cell) + 0.5) / vec3(gridSize);
  return position.y <= terrainHeight(position.xz);
}

float pressureAt(ivec3 cell, float centerPressure)
{
  ivec3 bounded = boundedCell(cell);
  return isSolid(bounded) ? centerPressure : texelFetch(pressureTexture, bounded, 0).r;
}

void main()
{
  ivec2 xy = ivec2(gl_FragCoord.xy);
  if (xy.x >= gridSize.x || xy.y >= gridSize.y || layer >= gridSize.z) {
    nextPressure = vec4(0.0);
    return;
  }

  ivec3 cell = ivec3(xy, layer);
  vec3 inverseSpacingSquared = vec3(gridSize) * vec3(gridSize);
  float xWeight = inverseSpacingSquared.x;
  float yWeight = inverseSpacingSquared.y;
  float zWeight = inverseSpacingSquared.z;
  float centerPressure = texelFetch(pressureTexture, cell, 0).r;
  float neighbors =
    (pressureAt(cell + ivec3(1, 0, 0), centerPressure) + pressureAt(cell - ivec3(1, 0, 0), centerPressure)) * xWeight
    + (pressureAt(cell + ivec3(0, 1, 0), centerPressure) + pressureAt(cell - ivec3(0, 1, 0), centerPressure)) * yWeight
    + (pressureAt(cell + ivec3(0, 0, 1), centerPressure) + pressureAt(cell - ivec3(0, 0, 1), centerPressure)) * zWeight;
  float divergence = texelFetch(divergenceTexture, cell, 0).r;
  float pressure = (neighbors - divergence) / (2.0 * (xWeight + yWeight + zWeight));
  nextPressure = vec4(pressure, 0.0, 0.0, 1.0);
}
