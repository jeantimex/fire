// Transform the fluid slice into object space. The same distance
// field drives flow, density exclusion and the debug cross-section.
export const obstacleGLSL = /* glsl */ `
  uniform mat4 uGridToObject;
  uniform vec2 uRing;
  uniform vec2 uWallVelocity;
  float ringDistance(vec2 uv) {
    vec3 p = (uGridToObject * vec4(uv, 0., 1.)).xyz;
    if (uRing.x < 0.) {
      float width = uRing.y * mix(0.04, 1., smoothstep(0., 0.24, p.y));
      vec3 d = abs(p - vec3(0., 0.655, 0.)) - vec3(width, 0.655, 0.12);
      return length(max(d, 0.)) + min(max(d.x, max(d.y, d.z)), 0.);
    }
    return length(vec2(length(p.xy) - uRing.x, p.z)) - uRing.y;
  }
  vec2 deflect(vec2 uv, vec2 velocity, vec2 cell) {
    if (uRing.y <= 0.) return velocity;
    float d = ringDistance(uv);
    if (d > 0.085) return velocity;
    vec2 dx = vec2(cell.x, 0.);
    vec2 dy = vec2(0., cell.y);
    vec2 grad = vec2(ringDistance(uv + dx) - ringDistance(uv - dx),
                     ringDistance(uv + dy) - ringDistance(uv - dy));
    vec2 n = grad / max(length(grad), 0.00001);
    vec2 relative = velocity - uWallVelocity;
    float incoming = min(0., dot(relative, n));
    float barrier = 1. - smoothstep(0.004, 0.085, d);
    relative -= n * incoming * barrier;
    // Redirect head-on flow toward the two sides of the tube.
    relative += vec2(-n.y, n.x) * n.x * (-incoming) * barrier;
    return uWallVelocity + relative * smoothstep(-0.012, 0.012, d);
  }
`;

export const baseVertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const splatVelocityShader = /* glsl */ `
  precision highp float;
  ${obstacleGLSL}
  varying vec2 vUv;

  uniform sampler2D uVelocity;
  uniform sampler2D uDensity;
  uniform vec2 uEmitterPos;
  uniform float uEmitterRadius;
  uniform float uTime;
  uniform float uDt;
  uniform vec2 uTexelSize;
  uniform float uBuoyancy;
  uniform float uSmokeWeight;
  uniform float uUpwardSpeed;
  uniform float uTurbulence;
  uniform vec2 uMotionVel;

  // Lightweight 2D value noise for organic flame flicker
  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    vec2 vel = texture2D(uVelocity, vUv).xy;
    vec2 dens = texture2D(uDensity, vUv).xy; // x = heat, y = smoke
    float heat = dens.x;
    float smoke = dens.y;

    // 1. Thermal buoyancy (hot gas rises, cool smoke rises gently)
    vel.y += uDt * (uBuoyancy * heat + uSmokeWeight * smoke);

    // A gust travels with the plume. Adjacent layers shear and roll up
    // without tearing the thin ribbon connecting them to the wick.
    float h = vUv.y - uEmitterPos.y;
    float phase = uTime - h * 1.58;
    float gust = sin(phase * 6.7 + 1.8 * sin(2.1 * phase))
               + 0.56 * sin(phase * 10.4 + 0.9);
    vec2 q = vec2(vUv.x * 6.0, h * 5.0 - uTime * 2.6);
    float eddy = noise(q) - 0.5;
    float activeMask = smoothstep(0.0, 0.36, heat + smoke);
    // Let hot gas stretch vertically through the slower rolling smoke.
    float plume = smoothstep(0.035, 0.28, h);
    float lift = smoothstep(0.08, 0.85, heat);
    vel.y += uDt * uBuoyancy * plume * lift * 1.28;
    float wind = gust * 0.72 + eddy * 2.5 - 1.7 * (vUv.x - 0.5);
    wind *= 1.0 - 0.28 * plume * lift;
    vel += uDt * uTurbulence * activeMask * vec2(wind, eddy * 0.46);

    // Curl of a translating stream function adds small eddies at the
    // mixing layer. Vary the phase across height to avoid a regular comb.
    vec2 micro = vec2(37. * vUv.x + 1.7 * eddy, 29. * h - 15.5 * uTime);
    vec2 span = vec2(0.23, 0.);
    vec2 spin = vec2(noise(micro + span.yx) - noise(micro - span.yx),
                     noise(micro - span) - noise(micro + span));
    float shear = smoothstep(0.015, 0.30, heat + 0.4 * smoke)
                * (1.0 - smoothstep(0.53, 1.13, heat));
    vel += uDt * 930. * shear * spin * vec2(0.78, 1.0);

    // Alternating entrainment on the two sides of the wick rolls the
    // outer flame back toward the core before the hot gas escapes.
    for (int i = 0; i < 2; ++i) {
      float side = i == 0 ? -1.0 : 1.0;
      float cycle = uTime * 2.4 + float(i) * 0.5
                  + 0.21 * sin(uTime * 3.7 + side) + 0.13 * sin(uTime * 5.3);
      float age = fract(cycle);
      vec2 center = vec2(0.11 * side + 0.045 * sin(4.3 * cycle), 0.052 + 0.215 * age);
      vec2 offset = (vUv - uEmitterPos - center) / 0.066;
      float strength = 480.0 * side * sin(3.14159 * age) * exp(-dot(offset, offset));
      vel += uDt * strength * vec2(offset.y, -offset.x);
    }

    // 3. Inertial reaction from dragging the torch/emitter in 3D
    vel -= uMotionVel * (0.25 + 0.75 * activeMask) * uDt * 1.5;

    // 4. Emitter velocity jet at the bowl (lush, rounded torch flame base)
    vec2 d = (vUv - uEmitterPos) * vec2(0.84, 1.10);
    float jetWobble = (noise(vec2(uTime * 3.8, 1.3)) - 0.5) * 0.025;
    d.x += jetWobble;
    float distSq = dot(d, d);
    float rSq = uEmitterRadius * uEmitterRadius;
    float splat = exp(-distSq / (rSq * 0.88));

    float pulse = 0.75 + 0.57 * noise(vec2(uTime * 5.5, 4.7));
    float lateral = (noise(vec2(uTime * 4.2, 11.4)) - 0.5) * 206.0 + 41.0 * gust;
    vec2 jetVel = vec2(lateral, uUpwardSpeed * pulse) - uMotionVel * 0.16;
    vel = mix(vel, jetVel, clamp(splat * uDt * 16.0, 0.0, 0.68));

    // Gentle damping near outer edges to avoid boundary artifacts
    float edgeDist = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
    vel *= smoothstep(0.0, 0.03, edgeDist);

    vel = deflect(vUv, vel, uTexelSize);
    gl_FragColor = vec4(vel, 0.0, 1.0);
  }
`;

export const splatDensityShader = /* glsl */ `
  precision highp float;
  varying vec2 vUv;

  uniform sampler2D uDensity;
  uniform vec2 uEmitterPos;
  uniform float uEmitterRadius;
  uniform float uTime;
  uniform float uDt;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  void main() {
    // B carries a passive emission variation with the flow, independent of buoyancy.
    vec4 dens = texture2D(uDensity, vUv);
    vec2 d = (vUv - uEmitterPos) / uEmitterRadius;
    if (abs(d.x) < 2.0 && abs(d.y) < 1.4) {
      float split = smoothstep(0.28, 0.74, noise(vec2(3.7 * uTime, 12.6)));
      float source = 0.0;
      for (int i = 0; i < 3; ++i) {
        float side = float(i) - 1.0;
        float seed = 6.5 + side * 3.8;
        float pulse = noise(vec2(uTime * 6.4, seed));
        float center = side * (0.62 + 0.17 * split)
                     + 0.48 * (noise(vec2(seed, uTime * 4.8)) - 0.5);
        float width = mix(0.67 - 0.36 * split, 0.32 + 0.20 * pulse, abs(side));
        float strength = mix(1.0 - 0.94 * split, 0.12 + 0.79 * pulse + 0.46 * split, abs(side));
        vec2 q = vec2((d.x - center) / width, (d.y - 0.21 * pulse) * 2.55);
        source = max(source, strength * exp(-pow(dot(q, q), 1.28)));
      }
      float fresh = source * smoothstep(-0.30, 0.02, d.y);
      float flicker = 0.88 + 0.26 * noise(vec2(uTime * 10.5, 2.1));
      // Replace residual heat at the wick so inactive gaps can go dark.
      float wick = (1.0 - smoothstep(0.08, 0.45, abs(d.y)))
                 * (1.0 - smoothstep(1.1, 1.6, abs(d.x)));
      dens.x *= exp(-uDt * 95.0 * wick);
      float fuel = 1.62 * fresh * flicker;
      if (fuel > dens.x) {
        dens.x = fuel;
        // A separate soot tracer lets intermittent pockets travel with
        // the gas without changing the buoyancy of the underlying plume.
        float rich = noise(vec2(d.x * 1.75 + 4.0, uTime * 5.3));
        float grain = noise(vec2(d.x * 6.4, uTime * 14.0));
        dens.w = fresh * smoothstep(0.22, 0.68, 0.69 * rich + 0.31 * grain);
        dens.z = noise(vec2(d.x * 4.1, uTime * 9.0)) - 0.5;
      }
      dens.y = max(dens.y, 0.35 * fresh);
    }
    gl_FragColor = dens;
  }
`;

export const curlShader = /* glsl */ `
  precision highp float;
  varying vec2 vUv;

  uniform sampler2D uVelocity;
  uniform vec2 uTexelSize;

  void main() {
    // Slightly smoothed curl sampling (2-texel stencil) to prevent grid-scale sawtooth ripples
    vec2 step2 = uTexelSize * 2.0;
    float L = texture2D(uVelocity, vUv - vec2(step2.x, 0.0)).y;
    float R = texture2D(uVelocity, vUv + vec2(step2.x, 0.0)).y;
    float T = texture2D(uVelocity, vUv + vec2(0.0, step2.y)).x;
    float B = texture2D(uVelocity, vUv - vec2(0.0, step2.y)).x;
    float vorticity = 0.25 * ((R - L) - (T - B));
    // A wider stencil isolates the shear along whole tongues.
    vec2 dx = vec2(uTexelSize.x * 9.0, 0.0);
    vec2 dy = vec2(0.0, uTexelSize.y * 9.0);
    float large = (texture2D(uVelocity, vUv + dx).y - texture2D(uVelocity, vUv - dx).y
                 - texture2D(uVelocity, vUv + dy).x + texture2D(uVelocity, vUv - dy).x) / 18.0;
    gl_FragColor = vec4(vorticity, large, 0.0, 1.0);
  }
`;

export const vorticityShader = /* glsl */ `
  precision highp float;
  varying vec2 vUv;

  uniform sampler2D uVelocity;
  uniform sampler2D uCurl;
  uniform sampler2D uDensity;
  uniform vec2 uTexelSize;
  uniform float uCurlStrength;
  uniform float uDt;

  void main() {
    float L = abs(texture2D(uCurl, vUv - vec2(uTexelSize.x, 0.0)).x);
    float R = abs(texture2D(uCurl, vUv + vec2(uTexelSize.x, 0.0)).x);
    float T = abs(texture2D(uCurl, vUv + vec2(0.0, uTexelSize.y)).x);
    float B = abs(texture2D(uCurl, vUv - vec2(0.0, uTexelSize.y)).x);
    float C = texture2D(uCurl, vUv).x;

    vec2 force = 0.5 * vec2(T - B, L - R);
    float len = length(force) + 1e-5;
    force = (force / len) * uCurlStrength * C;

    vec2 vel = texture2D(uVelocity, vUv).xy;
    vec2 dx = vec2(6.0 * uTexelSize.x, 0.0);
    vec2 dy = vec2(0.0, 6.0 * uTexelSize.y);
    float broadCurl = texture2D(uCurl, vUv).y;
    vec2 normal = vec2(abs(texture2D(uCurl, vUv + dy).y) - abs(texture2D(uCurl, vUv - dy).y),
                       abs(texture2D(uCurl, vUv - dx).y) - abs(texture2D(uCurl, vUv + dx).y));
    // Retain rolling flame edges but let detached smoke dissipate.
    float hot = smoothstep(0.0, 0.20, texture2D(uDensity, vUv).x);
    float confinement = mix(11.0, 21.0, hot);
    force += confinement * broadCurl * normal / (length(normal) + 0.55);
    vel += force * uDt;

    gl_FragColor = vec4(vel, 0.0, 1.0);
  }
`;

export const divergenceShader = /* glsl */ `
  precision highp float;
  varying vec2 vUv;

  uniform sampler2D uVelocity;
  uniform vec2 uTexelSize;

  void main() {
    float L = texture2D(uVelocity, vUv - vec2(uTexelSize.x, 0.0)).x;
    float R = texture2D(uVelocity, vUv + vec2(uTexelSize.x, 0.0)).x;
    float T = texture2D(uVelocity, vUv + vec2(0.0, uTexelSize.y)).y;
    float B = texture2D(uVelocity, vUv - vec2(0.0, uTexelSize.y)).y;

    float div = 0.5 * (R - L + T - B);
    gl_FragColor = vec4(div, 0.0, 0.0, 1.0);
  }
`;

export const pressureShader = /* glsl */ `
  precision highp float;
  varying vec2 vUv;

  uniform sampler2D uPressure;
  uniform sampler2D uDivergence;
  uniform vec2 uTexelSize;

  void main() {
    // Open boundary (pressure = 0 at edges so flame/smoke flows freely out the top)
    if (
      vUv.x < uTexelSize.x || vUv.x > 1.0 - uTexelSize.x ||
      vUv.y < uTexelSize.y || vUv.y > 1.0 - uTexelSize.y
    ) {
      gl_FragColor = vec4(0.0);
      return;
    }

    float L = texture2D(uPressure, vUv - vec2(uTexelSize.x, 0.0)).x;
    float R = texture2D(uPressure, vUv + vec2(uTexelSize.x, 0.0)).x;
    float T = texture2D(uPressure, vUv + vec2(0.0, uTexelSize.y)).x;
    float B = texture2D(uPressure, vUv - vec2(0.0, uTexelSize.y)).x;
    float div = texture2D(uDivergence, vUv).x;

    float pressure = (L + R + B + T - div) * 0.25;
    gl_FragColor = vec4(pressure, 0.0, 0.0, 1.0);
  }
`;

export const gradientSubtractShader = /* glsl */ `
  precision highp float;
  ${obstacleGLSL}
  varying vec2 vUv;

  uniform sampler2D uPressure;
  uniform sampler2D uVelocity;
  uniform vec2 uTexelSize;

  void main() {
    float L = texture2D(uPressure, vUv - vec2(uTexelSize.x, 0.0)).x;
    float R = texture2D(uPressure, vUv + vec2(uTexelSize.x, 0.0)).x;
    float T = texture2D(uPressure, vUv + vec2(0.0, uTexelSize.y)).x;
    float B = texture2D(uPressure, vUv - vec2(0.0, uTexelSize.y)).x;

    vec2 vel = texture2D(uVelocity, vUv).xy;
    vel -= 0.5 * vec2(R - L, T - B);
    vel = deflect(vUv, vel, uTexelSize);
    gl_FragColor = vec4(vel, 0.0, 1.0);
  }
`;

// Semi-Lagrangian advection with optional tiny velocity viscosity for silky-smooth ribbons
export const advectShader = /* glsl */ `
  precision highp float;
  varying vec2 vUv;

  uniform sampler2D uVelocity;
  uniform sampler2D uSource;
  uniform vec2 uTexelSize;
  uniform float uDt;
  uniform float uDissipation;
  uniform float uViscosity;
  uniform vec2 uShift;

  void main() {
    vec2 vel = texture2D(uVelocity, vUv).xy;
    vec2 mid = vUv - 0.5 * (uDt * vel * uTexelSize + uShift);
    vec2 coord = vUv - uDt * texture2D(uVelocity, mid).xy * uTexelSize - uShift;
    if (coord.x < 0.0 || coord.x > 1.0 || coord.y < 0.0 || coord.y > 1.0) {
      gl_FragColor = vec4(0.0);
      return;
    }
    vec4 center = texture2D(uSource, coord);
    if (uViscosity > 0.0) {
      vec4 avg = 0.25 * (
        texture2D(uSource, coord + vec2(uTexelSize.x, 0.0)) +
        texture2D(uSource, coord - vec2(uTexelSize.x, 0.0)) +
        texture2D(uSource, coord + vec2(0.0, uTexelSize.y)) +
        texture2D(uSource, coord - vec2(0.0, uTexelSize.y))
      );
      center = mix(center, avg, uViscosity);
    }
    gl_FragColor = center * uDissipation;
  }
`;

// MacCormack correction pass with local min/max clamping for crisp, sharp wisps
export const macCormackDensityShader = /* glsl */ `
  precision highp float;
  ${obstacleGLSL}
  varying vec2 vUv;

  uniform sampler2D uVelocity;
  uniform sampler2D uSource;   // phi^n
  uniform sampler2D uPhiHat;   // forward advected
  uniform sampler2D uPhiBack;  // backward advected from phiHat
  uniform vec2 uTexelSize;
  uniform float uDt;
  uniform vec2 uShift;
  uniform vec2 uEmitterPos;
  uniform float uHeatDissipation;
  uniform float uSmokeDissipation;
  uniform float uCoolingRate;

  void main() {
    vec2 vel = texture2D(uVelocity, vUv).xy;
    vec2 mid = vUv - 0.5 * (uDt * vel * uTexelSize + uShift);
    vec2 coord = vUv - uDt * texture2D(uVelocity, mid).xy * uTexelSize - uShift;
    if (coord.x < 0.0 || coord.x > 1.0 || coord.y < 0.0 || coord.y > 1.0) {
      gl_FragColor = vec4(0.0);
      return;
    }

    vec4 phiN = texture2D(uSource, vUv);
    vec4 phiHat = texture2D(uPhiHat, vUv);
    vec4 phiBack = texture2D(uPhiBack, vUv);

    // Second-order MacCormack correction
    vec4 corrected = phiHat + 0.5 * (phiN - phiBack);

    // Clamp against the 4 texels surrounding the backtraced sample to prevent overshoot
    vec2 st = coord / uTexelSize - 0.5;
    vec2 base = (floor(st) + 0.5) * uTexelSize;
    vec4 n00 = texture2D(uSource, base);
    vec4 n10 = texture2D(uSource, base + vec2(uTexelSize.x, 0.0));
    vec4 n01 = texture2D(uSource, base + vec2(0.0, uTexelSize.y));
    vec4 n11 = texture2D(uSource, base + uTexelSize);

    vec4 minVal = min(min(n00, n10), min(n01, n11));
    vec4 maxVal = max(max(n00, n10), max(n01, n11));
    vec4 dens = clamp(corrected, minVal, maxVal);

    // Frame-rate independent radiative & exponential cooling: heat decays faster than smoke
    float prevHeat = dens.x;
    // Rising gas mixes with ambient air. Cool the dilute margins first
    // so the hottest strands can still travel through the smoke.
    float rise = smoothstep(0.04, 0.33, vUv.y - uEmitterPos.y);
    float dilution = 1.0 - smoothstep(0.18, 0.85, prevHeat);
    float heatFactor = exp(-(uHeatDissipation + rise * (0.04 + 0.81 * dilution)) * uDt);
    // The pressure projection leaves some expansion near fast turns.
    // Dilute stretched packets instead of replicating their full heat.
    vec2 dx = vec2(3.0 * uTexelSize.x, 0.0);
    vec2 dy = vec2(0.0, 3.0 * uTexelSize.y);
    float expansion = (texture2D(uVelocity, mid + dx).x - texture2D(uVelocity, mid - dx).x
                     + texture2D(uVelocity, mid + dy).y - texture2D(uVelocity, mid - dy).y) / 6.0;
    heatFactor *= exp(-uDt * rise * clamp(expansion, 0.0, 20.0) * 0.25);
    float smokeFactor = exp(-uSmokeDissipation * uDt);
    dens.x = max(0.0, dens.x * heatFactor - uCoolingRate * uDt);
    // Cooling flame leaves behind slender, sheer smoke ribbons
    float burned = max(0.0, prevHeat - dens.x);
    dens.y = max(0.0, dens.y * smokeFactor + burned * 0.21);

    // Allow optical soot to diffuse even where the sharper heat field
    // needs the full MacCormack correction. Straining air dilutes it.
    float mixing = clamp(abs(expansion) * 0.20, 0.0, 2.0);
    dens.w = mix(dens.w, phiHat.w, 0.54) * exp(-uDt * (1.03 + mixing));
    dens.w = min(dens.w, 3.0 * dens.y);

    // Soft fade near outer boundary
    float border = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
    dens *= smoothstep(0.0, 0.04, border);

    if (uRing.y > 0.) dens *= smoothstep(0., 0.009, ringDistance(vUv));
    gl_FragColor = dens;
  }
`;
