#version 300 es
precision highp float;
precision highp sampler3D;

uniform sampler3D stateTexture;
uniform ivec3 gridSize;
uniform int layer;

layout(location = 0) out vec4 divergenceField;

ivec3 boundedCell(ivec3 cell)
{
  return clamp(cell, ivec3(0), gridSize - 1);
}

vec3 velocityAt(ivec3 cell)
{
  return texelFetch(stateTexture, boundedCell(cell), 0).xyz;
}

void main()
{
  ivec2 xy = ivec2(gl_FragCoord.xy);
  if (xy.x >= gridSize.x || xy.y >= gridSize.y || layer >= gridSize.z) {
    divergenceField = vec4(0.0);
    return;
  }

  ivec3 cell = ivec3(xy, layer);
  vec3 spacing = 1.0 / vec3(gridSize);
  float divergence =
    (velocityAt(cell + ivec3(1, 0, 0)).x - velocityAt(cell - ivec3(1, 0, 0)).x) / (2.0 * spacing.x)
    + (velocityAt(cell + ivec3(0, 1, 0)).y - velocityAt(cell - ivec3(0, 1, 0)).y) / (2.0 * spacing.y)
    + (velocityAt(cell + ivec3(0, 0, 1)).z - velocityAt(cell - ivec3(0, 0, 1)).z) / (2.0 * spacing.z);
  divergenceField = vec4(divergence, 0.0, 0.0, 1.0);
}
