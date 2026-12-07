#version 300 es
precision highp float;
precision highp int;

in vec3 position;
in vec2 texCoord;

uniform int sceneKind;
uniform float aspectRatio;
uniform float yaw;
uniform float pitch;

out vec2 vTexCoord;
out vec3 vPosition;

void main()
{
  vTexCoord = texCoord;
  vPosition = position;

  if (sceneKind == 0) {
    gl_Position = vec4(position.xy, 0.0, 1.0);
    return;
  }

  vec3 p = position;
  if (sceneKind == 1 || sceneKind == 2) {
    float cy = cos(yaw);
    float sy = sin(yaw);
    p.xz = mat2(cy, -sy, sy, cy) * p.xz;

    float cp = cos(pitch);
    float sp = sin(pitch);
    p.yz = mat2(cp, -sp, sp, cp) * p.yz;
  }

  float cameraDepth = 4.2 - p.z;
  float focalLength = 3.1;
  gl_Position = vec4(
    p.x * focalLength / (cameraDepth * max(aspectRatio, 0.1)),
    p.y * focalLength / cameraDepth,
    0.0,
    1.0
  );
}
