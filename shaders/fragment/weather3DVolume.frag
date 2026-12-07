#version 300 es
precision highp float;
precision highp sampler3D;

uniform sampler3D weatherTexture;
uniform vec2 viewportSize;
uniform float simulationTime;

out vec4 fragmentColor;

float terrainHeight(vec2 xz)
{
  float broad = sin(xz.x * 6.28318 * 1.4) * cos(xz.y * 6.28318 * 1.1);
  float ridge = sin((xz.x + xz.y * 0.4) * 6.28318 * 3.2);
  return 0.09 + 0.035 * broad + 0.015 * ridge;
}

void main()
{
  vec2 uv = gl_FragCoord.xy / viewportSize;
  vec3 origin = vec3(uv, 0.001);
  vec3 ray = normalize(vec3((uv.x - 0.5) * 0.12, (uv.y - 0.5) * 0.10, 1.0));
  vec3 sky = mix(vec3(0.025, 0.055, 0.12), vec3(0.38, 0.57, 0.76), pow(uv.y, 0.65));
  vec3 color = vec3(0.0);
  float transmittance = 1.0;
  const int STEPS = 80;

  for (int i = 0; i < STEPS; i++) {
    float distanceAlongRay = float(i) / float(STEPS) * 1.04;
    vec3 position = origin + ray * distanceAlongRay;
    if (position.x < 0.0 || position.x > 1.0 || position.y < 0.0 || position.y > 1.0)
      continue;
    if (position.z < 0.0 || position.z > 1.0)
      break;

    float ground = terrainHeight(position.xz);
    if (position.y <= ground) {
      float variation = 0.5 + 0.5 * sin(position.x * 49.0) * sin(position.z * 37.0);
      vec3 soil = mix(vec3(0.075, 0.095, 0.065), vec3(0.25, 0.22, 0.13), variation);
      color = mix(color, soil, transmittance);
      transmittance = 0.0;
      break;
    }

    vec4 weather = texture(weatherTexture, position);
    float cloud = max(weather.r, 0.0);
    float rain = max(weather.g, 0.0);
    float density = cloud * 3.4 + rain * 1.6;
    if (density > 0.002) {
      vec3 normal = normalize(vec3(
        texture(weatherTexture, position + vec3(0.012, 0.0, 0.0)).r
          - texture(weatherTexture, position - vec3(0.012, 0.0, 0.0)).r,
        texture(weatherTexture, position + vec3(0.0, 0.012, 0.0)).r
          - texture(weatherTexture, position - vec3(0.0, 0.012, 0.0)).r,
        0.45
      ));
      float light = 0.48 + 0.52 * max(dot(normal, normalize(vec3(-0.4, 0.8, -0.5))), 0.0);
      vec3 cloudColor = mix(vec3(0.24, 0.30, 0.38), vec3(0.96, 0.98, 1.0), light);
      cloudColor = mix(cloudColor, vec3(0.46, 0.58, 0.68), clamp(rain * 1.8, 0.0, 0.65));
      float alpha = 1.0 - exp(-density * 0.055);
      color += cloudColor * transmittance * alpha;
      transmittance *= 1.0 - alpha;
      if (transmittance < 0.02)
        break;
    }
  }

  color += sky * transmittance;
  color += vec3(0.035, 0.055, 0.08) * exp(-uv.y * 5.0) * (0.5 + 0.5 * sin(simulationTime * 0.04));
  fragmentColor = vec4(pow(clamp(color, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}
