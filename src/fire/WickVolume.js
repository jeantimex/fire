import * as THREE from 'three';

// Only the few centimetres around the coals need a 3D density field.
// Trilinear sampling supplies continuous turbulence in torch-local space.
function makeNoise() {
  const n = 48;
  const data = new Uint8Array(n ** 3);
  let seed = 413;
  for (let i = 0; i < data.length; ++i) {
    seed = (seed * 16807) % 2147483647;
    data[i] = seed & 255;
  }
  const map = new THREE.Data3DTexture(data, n, n, n);
  map.format = THREE.RedFormat;
  map.wrapS = map.wrapT = map.wrapR = THREE.RepeatWrapping;
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Shared by the volume and the torch surface, in volume-local coordinates.
const wickField = /* glsl */ `
  float field(vec3 p) {
    return textureLod(uNoise, p / 48., 0.).r;
  }
  float wickDensity(vec3 p) {
    float h = p.y + uHalf.y - 0.045;
    float join = smoothstep(0.04, 0.29, h);
    vec2 xz = p.xz + uDrift.xz * max(0., h) * 0.38;
    float r = length(xz);
    if (r > 0.31 || h > 0.38) return 0.;

    // Hot patches on the annulus travel upward and bend into the plume.
    vec3 q = vec3(xz.x, h - 0.82 * uTime, xz.y);
    float curl = field(q * vec3(9., 4., 9.)) - 0.5;
    float twist = h * (2.4 * sin(uTime * 2.7 - h * 5.) + 3. * curl);
    mat2 spin = mat2(cos(twist), sin(twist), -sin(twist), cos(twist));
    vec2 foot = spin * xz + min(0.12, max(0., h)) * vec2(curl, field(q * 8.) - 0.5);
    float n = field(vec3(foot * 12., uTime * 3.6 - h * 5.));
    n += 0.35 * (field(q * vec3(27., 12., 27.)) - 0.5);
    float radius = 0.157 - 0.09 * join + 0.055 * curl;
    float shell = abs(length(foot) - radius);
    float fuel = n - shell * 5.3 - 0.46 * join;
    float tongue = smoothstep(0.16, 0.70, fuel);

    vec2 uv = uEmitterPos + (uToPlane * vec4(p, 1.)).xy / uSize;
    float heat = textureLod(uFluidTex, uv, 0.).x;
    float core = smoothstep(0.25, 1.2, heat) * (1. - smoothstep(0.11, 0.23, r));
    float intensity = tongue + core * (0.15 + join * 0.45);
    intensity *= 1. - smoothstep(0.29, 0.355, max(abs(p.x), abs(p.z)));
    intensity *= smoothstep(-0.043, 0.012, h) * (1. - smoothstep(0.125, 0.38, h));
    return intensity;
  }
`;

export function createWickVolume(fire, size) {
  const half = new THREE.Vector3(0.36, 0.25, 0.36);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...fire.uniforms,
      uNoise: { value: makeNoise() },
      uTime: { value: 0 },
      uHalf: { value: half },
      uSize: { value: size },
      uToPlane: { value: new THREE.Matrix4() },
      uDrift: { value: new THREE.Vector3() },
    },
    transparent: true,
    side: THREE.BackSide,
    depthTest: false, // The ray stops at the opaque depth, before the box exit.
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec3 vExit;
      varying vec3 vEye;
      varying float vDepth;
      void main() {
        vec4 eye = inverse(modelViewMatrix)[3];
        vEye = eye.xyz;
        vExit = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.);
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp sampler3D;
      uniform sampler3D uNoise;
      uniform sampler2D uFluidTex, uDepthTex;
      uniform vec2 uResolution, uEmitterPos;
      uniform float uBrightness;
      uniform vec3 uTint;
      uniform vec3 uHalf, uDrift;
      uniform float uTime, uSize, uCameraNear, uCameraFar;
      uniform mat4 uToPlane;
      varying vec3 vExit, vEye;
      varying float vDepth;

      ${wickField}
      void main() {
        vec3 ray = vExit - vEye;
        float distanceToExit = length(ray);
        vec3 dir = ray / distanceToExit;
        vec3 entry = (-sign(dir) * uHalf - vEye) / (dir + vec3(1e-7));
        float start = max(0., max(entry.x, max(entry.y, entry.z)));
        float depth = texture2D(uDepthTex, gl_FragCoord.xy / uResolution).r;
        float opaque = uCameraNear * uCameraFar / (uCameraFar - depth * (uCameraFar - uCameraNear));
        float end = distanceToExit * min(1., opaque / vDepth);
        if (end <= start) discard;

        const int steps = 32;
        float jitter = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584))));
        float ds = (end - start) / float(steps);
        vec3 light = vec3(0.);
        float transmission = 1.;
        for (int i = 0; i < steps; ++i) {
          vec3 p = vEye + dir * (start + (float(i) + jitter) * ds);
          float intensity = wickDensity(p);
          if (intensity <= 0.) continue;
          vec3 color = mix(vec3(0.8, 0.12, 0.012), vec3(3.1, 1.55, 0.14), smoothstep(0., 0.60, intensity));
          color = mix(color, vec3(6.4, 5.5, 3.6), smoothstep(0.67, 1.05, intensity));
          light += transmission * color * intensity * ds * 6.0;
          transmission *= exp(-intensity * ds * 3.);
        }
        gl_FragColor = vec4(light * uBrightness * uTint, 1.);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2 * half.x, 2 * half.y, 2 * half.z), material);
  mesh.position.y = 0.105 + half.y - 0.045;
  mesh.renderOrder = 3;
  return mesh;
}

// Sample the same moving flame as the volume. The metal receives light
// from nearby tongues, while cooler soot filters light from higher up.
export function attachWickLighting(torch, wick) {
  const u = wick.material.uniforms;
  const viewToWick = new THREE.Matrix4();
  const enabled = { value: 1 };
  const materials = new Set();
  torch.group.traverse(mesh => {
    if (mesh.isMesh && mesh.material.isMeshStandardMaterial) materials.add(mesh.material);
  });
  for (const material of materials) {
    material.onBeforeCompile = shader => {
      for (const key of ['uFluidTex', 'uNoise', 'uHalf', 'uDrift', 'uSize', 'uTime', 'uToPlane', 'uEmitterPos']) {
        shader.uniforms[key] = u[key];
      }
      shader.uniforms.uViewToWick = { value: viewToWick };
      shader.uniforms.uWickVisible = enabled;
      shader.fragmentShader = /* glsl */ `
        uniform highp sampler3D uNoise;
        uniform sampler2D uFluidTex;
        uniform vec2 uEmitterPos;
        uniform vec3 uHalf, uDrift;
        uniform float uTime, uSize, uWickVisible;
        uniform mat4 uToPlane, uViewToWick;
        ${wickField}
      ` + shader.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
        vec3 p = (uViewToWick * vec4(-vViewPosition, 1.)).xyz;
        float below = -p.y - uHalf.y + 0.045;
        if (below < 0.95 && uWickVisible > 0.5) {
          vec2 radial = p.xz / max(0.025, length(p.xz));
          float reach = 1. - smoothstep(0.15, 0.95, below);
          // The cone of incident light widens below the lip.
          float spread = smoothstep(0., 0.48, below);
          vec2 tangent = vec2(-radial.y, radial.x);
          float illumination = 0.;
          float soot = 0.;
          for (int i = 0; i < 4; ++i) {
            float h = 0.022 + float(i) * 0.043;
            vec2 foot = radial * (0.178 - 0.31 * h - 0.055 * below);
            foot += tangent * ((float(i) - 1.5) * (0.006 + 0.036 * spread)
                              + 0.028 * spread * radial.x);
            vec3 samplePos = vec3(foot.x, h - uHalf.y + 0.045, foot.y);
            illumination += 0.25 * wickDensity(samplePos);
            vec2 uv = uEmitterPos + (uToPlane * vec4(samplePos, 1.)).xy / uSize;
            soot += 0.25 * textureLod(uFluidTex, uv, 0.).w;
          }
          float visibility = exp(-1.45 * soot);
          float lit = smoothstep(0.07, 0.78, illumination) * visibility;
          lit = mix(lit, 0.38, 0.62 * spread);
          // Retain a dim ember glow in the gaps between hot regions.
          outgoingLight -= totalEmissiveRadiance * reach * (0.46 - 0.67 * lit);
          outgoingLight *= mix(1., visibility, 0.6 * reach);
          float bounce = exp(-max(0., below) * 5.5) * lit;
          outgoingLight += vec3(0.23, 0.075, 0.012) * bounce;
        }
        #include <opaque_fragment>
      `);
    };
  }
  return (camera, debug) => {
    enabled.value = debug ? 0 : 1;
    viewToWick.copy(wick.matrixWorld).invert().multiply(camera.matrixWorld);
  };
}
