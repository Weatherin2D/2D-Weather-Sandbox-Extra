#version 300 es
precision highp float;
precision highp sampler2D;
precision highp isampler2D;

in vec2 texCoord;
in vec2 fragCoord;
in vec2 texCoordX0Yp;

uniform sampler2D baseTex;
uniform sampler2D waterTex;
uniform isampler2D wallTex;
uniform sampler2D previousSizePhaseTex;
uniform bool phaseHistoryValid;

uniform vec2 resolution;
uniform vec2 texelSize;
uniform float simulationHeight;
uniform float dryLapse;
uniform float spawnChanceMult;
uniform float aboveZeroThreshold;
uniform float subZeroThreshold;
uniform float snowDensity;
uniform float fallSpeed;
uniform float stepScale;
uniform float growthRate0C;
uniform float growthRate_30C;
uniform float freezingRate;
uniform float meltingRate;
uniform float evapRate;
uniform float evapHeat;
uniform float meltingHeat;

layout(location = 0) out vec4 feedbackOut;
layout(location = 1) out vec2 depositionOut;
layout(location = 2) out vec4 intensityOut;

#include "common.glsl"

const float precipitationPhaseTransitionHalfWidthC = 3.0;

void main()
{
  feedbackOut = vec4(0.0);
  depositionOut = vec2(0.0);
  intensityOut = vec4(0.0);

  ivec4 wall = texture(wallTex, texCoord);
  if (wall[DISTANCE] == 0) {
    ivec4 wallAbove = texture(wallTex, texCoordX0Yp);
    if (wall[VERT_DISTANCE] == 0 && wallAbove[DISTANCE] != 0) {
      vec4 baseAbove = texture(baseTex, texCoordX0Yp);
      vec4 waterAbove = texture(waterTex, texCoordX0Yp);
      float tempC = KtoC(potentialToRealT(baseAbove[TEMPERATURE], texCoordX0Yp.y));
      float snowFraction = 1.0 - smoothstep(-precipitationPhaseTransitionHalfWidthC,
        precipitationPhaseTransitionHalfWidthC, tempC);
      float cellHeightComp = 300.0 / max(resolution.y, 1.0);
      float liquidFraction = 1.0 - snowFraction;
      float precipAbove = max(waterAbove[PRECIPITATION], 0.0);
      float particleDiameterMm = precipAbove > 0.001
        ? precipitationParticleDiameterMm(precipAbove, liquidFraction)
        : 0.0;
      float fallVelocityScale = precipitationTerminalVelocityScale(
        particleDiameterMm, snowFraction, snowDensity, 0.0, 0.0);
      float fallOffset = max(fallSpeed, 0.0) * 150.0 * cellHeightComp
        * fallVelocityScale;
      float surfaceFluxRate = clamp(fallOffset * 12.2 * stepScale, 0.01, 1.0);
      float surfaceFlux = precipAbove * surfaceFluxRate;

      depositionOut[RAIN_DEPOSITION] = surfaceFlux * (1.0 - snowFraction) * 0.5;
      depositionOut[SNOW_DEPOSITION] = surfaceFlux * snowFraction;
    }
    return;
  }

  vec4 base = texture(baseTex, texCoord);
  vec4 water = texture(waterTex, texCoord);
  float realTemp = potentialToRealT(base[TEMPERATURE], texCoord.y);
  float tempC = KtoC(realTemp);
  float snowFraction = 1.0 - smoothstep(-precipitationPhaseTransitionHalfWidthC,
    precipitationPhaseTransitionHalfWidthC, tempC);
  float cellHeightComp = 300.0 / max(resolution.y, 1.0);
  float precip = max(water[PRECIPITATION], 0.0);
  float cloud = max(water[CLOUD], 0.0);
  float liquidFraction = 1.0 - snowFraction;
  float previousSnowFraction = phaseHistoryValid
    ? clamp(texture(previousSizePhaseTex, texCoord).b, 0.0, 1.0)
    : 0.0;
  float surfaceArea = pow(max(precip, 0.0), 1.0 / 3.0);

  float threshold = mix(subZeroThreshold, aboveZeroThreshold, 1.0 - snowFraction);
  float onsetWidth = max(threshold * 0.5, 0.05);
  float cloudSampleStep = 1200.0 / max(simulationHeight, 1.0) / 8.0;
  float cloudAbove = texture(waterTex, texCoord + vec2(0.0, cloudSampleStep))[CLOUD];
  float cloudBelow = texture(waterTex, texCoord - vec2(0.0, cloudSampleStep))[CLOUD];
  float cloudAbove2 = texture(waterTex, texCoord + vec2(0.0, 2.0 * cloudSampleStep))[CLOUD];
  float cloudBelow2 = texture(waterTex, texCoord - vec2(0.0, 2.0 * cloudSampleStep))[CLOUD];
  float cloudAbove3 = texture(waterTex, texCoord + vec2(0.0, 3.0 * cloudSampleStep))[CLOUD];
  float cloudBelow3 = texture(waterTex, texCoord - vec2(0.0, 3.0 * cloudSampleStep))[CLOUD];
  float cloudAbove4 = texture(waterTex, texCoord + vec2(0.0, 4.0 * cloudSampleStep))[CLOUD];
  float cloudBelow4 = texture(waterTex, texCoord - vec2(0.0, 4.0 * cloudSampleStep))[CLOUD];
  float cloudDepthSupport = min(cloud, min(min(cloudAbove, cloudBelow),
    min(min(cloudAbove2, cloudBelow2), min(min(cloudAbove3, cloudBelow3), min(cloudAbove4, cloudBelow4)))));
  float cloudLayerInBounds = step(cloudSampleStep * 4.0, min(texCoord.y, 1.0 - texCoord.y));
  float cloudDepthGate = smoothstep(threshold, threshold + onsetWidth, cloudDepthSupport) * cloudLayerInBounds;
  float cloudExcess = max(cloud - threshold, 0.0);
  float warmRainMaturity = clamp(cloudExcess / max(threshold, 0.1), 0.0, 1.0);
  float precipitableCloud = cloudExcess * mix(1.0, warmRainMaturity, liquidFraction) * cloudDepthGate;

  float particleDiameterMm = precip > 0.001
    ? precipitationParticleDiameterMm(precip, liquidFraction)
    : 0.0;

  float coldMixedPhase = smoothstep(8.0, 14.0, -tempC)
    * (1.0 - smoothstep(20.0, 28.0, -tempC));
  float hailUpdraft = smoothstep(0.005, 0.025, max(base[VY], 0.0));
  float hailCloud = smoothstep(threshold + onsetWidth, threshold + onsetWidth * 3.0, cloudDepthSupport);
  float hailPrecip = smoothstep(0.15, 0.8, precip);
  float hailFraction = coldMixedPhase * hailUpdraft * hailCloud * hailPrecip;
  float hailNumberDensity = mix(250.0, 30.0, hailFraction);
  float hailMass = precip * snowFraction * hailFraction;
  float hailDiameterMm = hailMass > 0.001
    ? clamp(16.0 * pow(hailMass / hailNumberDensity, 1.0 / 3.0) * 1.12, 0.0, 100.0)
    : 0.0;

  float spawn = precipitableCloud * max(spawnChanceMult, 0.0) * 15.0 * cellHeightComp * stepScale;
  float growthRate = max(map_range(realTemp, CtoK(0.0), CtoK(-30.0), growthRate0C, growthRate_30C), growthRate0C);
  float growth = precipitableCloud * growthRate * surfaceArea * cellHeightComp * stepScale;
  float precipitationGain = min(precipitableCloud, max(spawn + growth, 0.0));

  float targetPhaseChange = snowFraction - previousSnowFraction;
  float freezingFraction = tempC < 0.0
    ? min(-tempC * max(freezingRate, 0.0) * surfaceArea * cellHeightComp * stepScale, 1.0)
    : 0.0;
  float meltingFraction = tempC > 0.0
    ? min(tempC * max(meltingRate, 0.0) * surfaceArea * cellHeightComp * stepScale, 1.0)
    : 0.0;
  float phaseChange = targetPhaseChange > 0.0
    ? min(targetPhaseChange, freezingFraction)
    : -min(-targetPhaseChange, meltingFraction);
  float freezing = precip * max(phaseChange, 0.0);
  float melting = precip * max(-phaseChange, 0.0);

  float waterVapor = max(water[TOTAL] - cloud, 0.0);
  float saturationCapacity = max(maxWater(realTemp) - waterVapor, 0.0);
  float evaporation = min(precip,
    saturationCapacity * surfaceArea * max(evapRate, 0.0) * cellHeightComp * stepScale);

  float surfaceRemoval = 0.0;
  if (wall[VERT_DISTANCE] == 1) {
    float fallVelocityScale = precipitationTerminalVelocityScale(
      particleDiameterMm, snowFraction, snowDensity, hailDiameterMm, hailFraction);
    float fallOffset = max(fallSpeed, 0.0) * 150.0 * cellHeightComp
      * fallVelocityScale;
    surfaceRemoval = precip * clamp(fallOffset * 12.2 * stepScale, 0.01, 1.0);
  }

  float precipitationAfterGain = precip + precipitationGain;
  float iceAfterGain = precip * clamp(previousSnowFraction + phaseChange, 0.0, 1.0)
    + precipitationGain * snowFraction;
  float nextSnowFraction = precipitationAfterGain > 0.0
    ? clamp(iceAfterGain / precipitationAfterGain, 0.0, 1.0)
    : 0.0;
  intensityOut = vec4(hailDiameterMm, particleDiameterMm, nextSnowFraction, hailFraction);

  feedbackOut[MASS] = precip;
  feedbackOut[HEAT] = (precipitationGain * snowFraction * meltingHeat)
    + (freezing - melting) * meltingHeat
    - evaporation * (evapHeat + snowFraction * meltingHeat);
  feedbackOut[VAPOR] = evaporation - precipitationGain;
  depositionOut[PRECIPITATION_GAIN] = precipitationGain;
  depositionOut[PRECIPITATION_EVAPORATION] = evaporation;
  feedbackOut.a = precipitationGain - evaporation - surfaceRemoval; // boundary integrates this scalar-mass delta
}
