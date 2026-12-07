#version 300 es
precision highp float;
precision highp sampler3D;

uniform sampler3D stateTexture;
uniform sampler3D pressureTexture;
uniform ivec3 gridSize;
uniform int layer;

layout(location = 0) out vec4 projectedState;

ivec3 boundedCell(ivec3 cell)
{
  return clamp(cell, ivec3(0), gridSize - 1);
}

float pressureAt(ivec3 cell)
{
  return texelFetch(pressureTexture, boundedCell(cell), 0).r;
}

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
  if (xy.x >= gridSize.x || xy.y >= gridSize.y || layer >= gridSize.z) {
    projectedState = vec4(0.0);
    return;
  }

  ivec3 cell = ivec3(xy, layer);
  vec3 spacing = 1.0 / vec3(gridSize);
  vec3 velocity = texelFetch(stateTexture, cell, 0).xyz;
  velocity -= vec3(
    pressureAt(cell + ivec3(1, 0, 0)) - pressureAt(cell - ivec3(1, 0, 0)),
    pressureAt(cell + ivec3(0, 1, 0)) - pressureAt(cell - ivec3(0, 1, 0)),
    pressureAt(cell + ivec3(0, 0, 1)) - pressureAt(cell - ivec3(0, 0, 1))
  ) / (2.0 * spacing);

  vec3 position = (vec3(cell) + 0.5) / vec3(gridSize);
  float clearance = position.y - terrainHeight(position.xz);
  if (clearance <= 0.0) {
    projectedState = vec4(0.0);
    return;
  }
  if (clearance <= spacing.y) {
    vec3 normal = terrainNormal(position.xz);
    float normalVelocity = dot(velocity, normal);
    if (normalVelocity < 0.0)
      velocity -= normalVelocity * normal;
  }

  projectedState = vec4(clamp(velocity, vec3(-0.5), vec3(0.5)), texelFetch(stateTexture, cell, 0).w);
}
