#version 300 es
precision highp float;
precision highp int;

in vec2 vTexCoord;
in vec3 vPosition;

uniform int sceneKind;
uniform sampler2D sceneTexture;

out vec4 fragmentColor;

void main()
{
  if (sceneKind == 0) {
    vec3 skyTop = vec3(0.018, 0.035, 0.065);
    vec3 skyHorizon = vec3(0.10, 0.18, 0.23);
    float horizon = smoothstep(0.0, 0.95, vTexCoord.y);
    vec3 sky = mix(skyHorizon, skyTop, horizon);
    float glow = exp(-dot((vTexCoord - vec2(0.52, 0.34)) * vec2(1.0, 1.8),
                          (vTexCoord - vec2(0.52, 0.34)) * vec2(1.0, 1.8)) * 18.0);
    fragmentColor = vec4(sky + vec3(0.10, 0.12, 0.13) * glow, 1.0);
    return;
  }

  if (sceneKind == 1) {
    fragmentColor = texture(sceneTexture, vTexCoord);
    return;
  }

  if (sceneKind == 2) {
    float edgeLight = 0.72 + 0.18 * smoothstep(-0.2, 0.95, vPosition.y)
      + 0.12 * smoothstep(-0.2, 0.1, vPosition.z);
    vec3 frame = mix(vec3(0.018, 0.042, 0.058), vec3(0.08, 0.18, 0.20),
                     smoothstep(0.88, 1.0, abs(vPosition.x)));
    fragmentColor = vec4(frame * edgeLight, 1.0);
    return;
  }

  float floorDistance = clamp((vPosition.z + 1.8) / 2.5, 0.0, 1.0);
  vec3 floorNear = vec3(0.025, 0.055, 0.064);
  vec3 floorFar = vec3(0.035, 0.09, 0.105);
  float grain = 0.5 + 0.5 * sin(vPosition.x * 18.0) * sin(vPosition.z * 13.0);
  vec3 floorColor = mix(floorNear, floorFar, floorDistance) * (0.96 + grain * 0.04);
  fragmentColor = vec4(floorColor, 1.0);
}
