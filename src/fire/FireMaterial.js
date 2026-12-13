import { obstacleGLSL } from '../fluid/shaders.js';
import * as THREE from 'three';

const fireVertexShader = /* glsl */ `
  varying vec2 vUv;
  varying float vViewZ;

  void main() {
    vUv = uv;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewZ = -mvPos.z;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const fireFragmentShader = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  varying float vViewZ;

  ${obstacleGLSL}
  uniform float uBrightness, uSmoke, uBarrel;
  uniform vec3 uTint;
  uniform sampler2D uFluidTex;
  uniform highp sampler3D uNoise;
  uniform float uTime;
  uniform sampler2D uDepthTex;
  uniform vec2 uEmitterPos;
  uniform vec2 uResolution;
  uniform float uCameraNear;
  uniform float uCameraFar;
  uniform float uSoftness;
  uniform float uUseSoftParticles;
  uniform float uDebug;

  float linearizeDepth(float depth) {
    float z = depth * 2.0 - 1.0;
    return (2.0 * uCameraNear * uCameraFar) / (uCameraFar + uCameraNear - z * (uCameraFar - uCameraNear));
  }

  // Inferno / Magma false-color palette matching the reference debug view (00:12-00:18)
  vec3 infernoRamp(float t) {
    t = clamp(t, 0.0, 1.0);
    vec3 c0 = vec3(0.00, 0.00, 0.00);
    vec3 c1 = vec3(0.065, 0.004, 0.17); // deep violet
    vec3 c2 = vec3(0.22, 0.012, 0.26); // purple
    vec3 c3 = vec3(0.74, 0.06, 0.12); // vivid magenta-pink
    vec3 c4 = vec3(1.62, 0.32, 0.03); // bright orange
    vec3 c5 = vec3(1.00, 0.86, 0.26); // yellow
    vec3 c6 = vec3(3.00, 2.80, 0.66); // white-yellow

    if (t < 0.18) return mix(c0, c1, t / 0.18);
    if (t < 0.36) return mix(c1, c2, (t - 0.18) / 0.18);
    if (t < 0.56) return mix(c2, c3, (t - 0.36) / 0.20);
    if (t < 0.74) return mix(c3, c4, (t - 0.56) / 0.18);
    if (t < 0.89) return mix(c4, c5, (t - 0.74) / 0.15);
    return mix(c5, c6, (t - 0.89) / 0.11);
  }

  // Vibrant blackbody fire ramp: rich red-orange tongues + luminous golden-yellow mid + HDR white-yellow core
  vec3 fireColorRamp(float heat) {
    vec3 cDeepRed = vec3(0.36, 0.025, 0.005);
    vec3 cRedOrg  = vec3(1.12, 0.18, 0.009);
    vec3 cOrange  = vec3(1.94, 0.65, 0.016);
    vec3 cYellow  = vec3(2.93, 1.71, 0.23);
    vec3 cCore    = vec3(6.4, 5.9, 4.4);

    vec3 col = mix(vec3(0.0), cDeepRed, smoothstep(0.035, 0.15, heat));
    col = mix(col, cRedOrg, smoothstep(0.13, 0.32, heat));
    col = mix(col, cOrange, smoothstep(0.30, 0.54, heat));
    col = mix(col, cYellow, smoothstep(0.48, 0.72, heat));
    col = mix(col, cCore, smoothstep(0.77, 1.18, heat));
    return col;
  }

  void main() {
    vec4 dens = texture2D(uFluidTex, vUv);
    float heat = max(0.0, dens.x);
    float smoke = max(0.0, dens.y);

    // Smooth edge vignette so the square plane border is invisible in final mode
    float edgeX = smoothstep(0.0, 0.08, vUv.x) * smoothstep(0.0, 0.08, 1.0 - vUv.x);
    float edgeY = smoothstep(0.0, 0.05, vUv.y) * smoothstep(0.0, 0.12, 1.0 - vUv.y);
    float edgeMask = edgeX * edgeY;

    if (uDebug > 0.5) {
      if (uBarrel > 0.5 && vUv.y < uEmitterPos.y - 0.015) discard;
      // Debug view: opaque black plane with inferno false-color fluid visualization
      float field = max(heat * 0.82, smoke * 0.43);
      float mapped = smoothstep(0.03, 0.98, field);
      mapped = pow(mapped, 0.82);
      vec3 col = infernoRamp(mapped);

      if (uRing.y > 0.) {
        float distance = abs(ringDistance(vUv));
        col = mix(col, vec3(3.), 1. - smoothstep(0.003, 0.009, distance));
      }
      gl_FragColor = vec4(col, 1.0);
      return;
    }

    // Fine ripples at the mixing front travel upwards with the plume.
    // Keep the underlying heat field unchanged for the shadows and debug view.
    float fringe = smoothstep(0.01, 0.16, heat) * (1.0 - smoothstep(0.72, 1.35, heat));
    float detail = 0.0;
    if (fringe > 0.0) {
      vec3 q = vec3(vUv.x * 68.0, vUv.y * 42.0 - uTime * 21.0, uTime * 4.0);
      q.z += dens.z * 2.0;
      vec2 ripple = vec2(textureLod(uNoise, q / 48., 0.).r,
                         textureLod(uNoise, (q.yzx + 15.) / 48., 0.).r) - 0.5;
      detail = textureLod(uNoise, (q * 2.31 + 3.0 * ripple.x) / 48., 0.).r - 0.5;
      vec2 offset = (ripple + detail * 0.36) * vec2(0.013, 0.008);
      heat = mix(heat, textureLod(uFluidTex, vUv + offset, 0.).x, fringe);
    }

    // Soft Particle depth fade: eliminates hard intersection seams with 3D torch bowl
    float softFactor = 1.0;
    if (uUseSoftParticles > 0.5) {
      vec2 screenUv = gl_FragCoord.xy / uResolution;
      float sceneDepthRaw = texture2D(uDepthTex, screenUv).r;
      if (sceneDepthRaw < 0.9999) {
        float sceneViewZ = linearizeDepth(sceneDepthRaw);
        float diff = sceneViewZ - vViewZ;
        softFactor = smoothstep(-0.05, uSoftness, diff);
      }
    }

    // Fire emission: lush, saturated orange-gold tongues with blazing white-yellow core
    float fireMask = smoothstep(0.04, 0.24, heat);
    // Advected variation breaks up the gold-to-white transition along the folds.
    float root = 1.0 - smoothstep(0.02, 0.34, vUv.y - uEmitterPos.y);
    // Hot, thin folds transmit more light than soot-rich pockets.
    float hotFold = 0.94 + 0.19 * root + 0.55 * dens.z + 0.29 * fringe * detail;
    float temperature = heat * hotFold * exp(-0.10 * dens.w);
    float transmission = exp(-0.55 * dens.w * (1.0 - root));
    // Fade in the planar plume above the three-dimensional coal bed.
    float plume = smoothstep(0.023, 0.123, vUv.y - uEmitterPos.y);
    vec3 fireGlow = fireColorRamp(temperature) * transmission * fireMask * edgeMask * softFactor * plume;

    // Scattered light falls off away from both the wick and nearby flame.
    // Broaden the density filter as the plume mixes with the surrounding air.
    float distanceToWick = length(vUv - uEmitterPos);
    float haze = smoothstep(0.29, 0.74, distanceToWick);
    float radius = mix(0.006, 0.016, haze);
    vec2 dx = vec2(radius, 0.);
    vec2 dy = vec2(0., radius);
    vec4 average = 0.25 * (
      texture2D(uFluidTex, vUv - dx) + texture2D(uFluidTex, vUv + dx)
      + texture2D(uFluidTex, vUv + dy) + texture2D(uFluidTex, vUv - dy));
    // Only dense pockets scatter strongly. Avoid tracing the contour of
    // every vortex, especially after the smoke has left the bright core.
    float soot = mix(dens.w, average.w, 0.12 + 0.59 * haze);
    float density = 0.72 * smoothstep(0.022, 0.34, soot)
                  + 0.14 * smoothstep(0.08, 0.46, smoke);
    float illumination = 1.0 / (1.0 + 9.0 * distanceToWick * distanceToWick);
    float nearby = texture2D(uFluidTex, vUv - vec2(0., 0.035)).x;
    float local = smoothstep(0.005, 0.27, average.x + heat + 0.25 * nearby);
    // Dense soot absorbs the light scattered by the layers behind it.
    // Keep the warm fringe near a hot fold while the upper plume darkens.
    float depth = density * uSmoke;
    float lit = illumination * (1.0 - 0.94 * haze);
    vec3 scatter = vec3(.0015, .0014, .0016)
                 + (vec3(.21, .115, .064) * lit * lit
                 + vec3(.38, .11, .023) * local * (1.0 - .68 * haze))
                 * exp(-1.65 * depth) * uTint * uBrightness;
    float smokeAlpha = (1.0 - exp(-.85 * depth)) * edgeMask * softFactor
                     * (1.0 - smoothstep(0.2, 0.7, heat));
    // Soot absorbs background light and partially obscures cooler flames.
    vec3 outColor = scatter * smokeAlpha + fireGlow * uTint * uBrightness * (1.0 - smokeAlpha);
    gl_FragColor = vec4(outColor, smokeAlpha);
  }
`;

export function createFireMaterial(fluidTexture, depthTexture, emitterPos) {
  return new THREE.ShaderMaterial({
    vertexShader: fireVertexShader,
    fragmentShader: fireFragmentShader,
    uniforms: {
      uBarrel: { value: 0 },
      uBrightness: { value: 1 },
      uSmoke: { value: 1 },
      uTint: { value: new THREE.Color(0xffffff) },
      uFluidTex: { value: fluidTexture },
      uDepthTex: { value: depthTexture },
      uEmitterPos: { value: emitterPos },
      uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
      uCameraNear: { value: 0.1 },
      uCameraFar: { value: 60.0 },
      uSoftness: { value: 0.12 },
      uUseSoftParticles: { value: 1.0 },
      uDebug: { value: 0.0 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
}
