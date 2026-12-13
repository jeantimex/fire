import * as THREE from 'three';

function createDustyGroundTextures() {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Neutral dusty taupe-brown soil so warm golden firelight produces the exact ochre pool
  cCtx.fillStyle = '#735f4a';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Tileable soft cloudy dust patches (draw across wrap-around offsets for seamless tiling)
  const drawWrapped = (ctx, x, y, r, color0) => {
    for (let ox = -size; ox <= size; ox += size) {
      for (let oy = -size; oy <= size; oy += size) {
        const cx = x + ox;
        const cy = y + oy;
        if (cx + r < 0 || cx - r > size || cy + r < 0 || cy - r > size) continue;
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        grad.addColorStop(0, color0);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  for (let i = 0; i < 960; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 9 + rand() * 43;
    const bright = rand() > 0.48;
    const alpha = 0.021 + rand() * 0.042;

    drawWrapped(
      cCtx,
      x,
      y,
      r,
      bright ? `rgba(170, 145, 114, ${alpha})` : `rgba(42, 30, 20, ${alpha})`
    );
    const bVal = bright ? 175 : 85;
    drawWrapped(bCtx, x, y, r, `rgba(${bVal},${bVal},${bVal},${alpha * 1.4})`);
  }

  // Fine sandy grain speckles
  for (let i = 0; i < 1800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const s = 1 + rand() * 2;
    const v = 70 + Math.floor(rand() * 65);
    cCtx.fillStyle = `rgba(${v + 20}, ${v + 8}, ${Math.floor(v * 0.8)}, 0.08)`;
    cCtx.fillRect(x, y, s, s);
  }

  // Periodic, irregular fissures for the dry ground in the barrel scene.
  const cracks = bCtx.getImageData(0, 0, size, size);
  const cells = 15;
  const seeds = Array.from({ length: cells * cells }, () => [rand(), rand()]);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 2 * Math.sin(y * Math.PI / 16) + rand()) * cells / size;
      const v = (y + 2 * Math.cos(x * Math.PI / 32) + rand()) * cells / size;
      let first = Infinity, second = Infinity;
      for (let j = Math.floor(v) - 1; j <= Math.floor(v) + 1; j++) {
        for (let i = Math.floor(u) - 1; i <= Math.floor(u) + 1; i++) {
          const point = seeds[((j + cells) % cells) * cells + (i + cells) % cells];
          const d = (i + point[0] - u) ** 2 + (j + point[1] - v) ** 2;
          if (d < first) { second = first; first = d; }
          else if (d < second) second = d;
        }
      }
      const k = 4 * (y * size + x);
      const value = 162 - 142 * Math.exp(-28 * (second - first)) + 21 * rand();
      cracks.data[k] = cracks.data[k + 1] = cracks.data[k + 2] = value;
    }
  }
  bCtx.putImageData(cracks, 0, 0);
  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(30, 30);
  map.colorSpace = THREE.SRGBColorSpace;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(30, 30);

  return { map, bumpMap };
}

// The flame is an extended emitter. Approximate its penumbra on the
// floor with a projected bowl and a tight contact shadow at the grip.
function addFloorShadow(mesh, sideLight, emitter) {
  const uniforms = {
    uSideLight: { value: sideLight.position },
    uWick: { value: emitter },
    uBowl: { value: new THREE.Vector3() },
    uGrip: { value: new THREE.Vector3() },
    uFlameLight: { value: new THREE.Vector3() },
    uPlume: { value: null },
    uSource: { value: new THREE.Vector2() },
    uFireVisible: { value: 1 },
    uWidth: { value: 1 },
    uBarrel: { value: 0 },
  };
  mesh.updateShadow = (pivot, light, texture, emitter, debug, width, barrel) => {
    uniforms.uBarrel.value = barrel ? 1 : 0;
    uniforms.uBowl.value.set(0, 0.03, 0).applyMatrix4(pivot.matrixWorld);
    uniforms.uGrip.value.set(0, -1.77, 0).applyMatrix4(pivot.matrixWorld);
    uniforms.uFlameLight.value.copy(light.position);
    uniforms.uPlume.value = texture;
    uniforms.uSource.value.copy(emitter);
    uniforms.uWidth.value = width;
    uniforms.uFireVisible.value = debug ? 0 : 1;
  };

  mesh.material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('void main() {', `
      uniform vec3 uFlameLight;
      uniform sampler2D uPlume;
      uniform vec2 uSource;
      uniform float uFireVisible;
      varying vec3 vFloor, vLight;
      void main() {
        vFloor = (modelMatrix * vec4(position, 1.)).xyz;
        // Estimate the luminous centroid once per floor vertex, on GPU.
        float energy = 0.0;
        float lateral = 0.0;
        for (int i = -5; i <= 5; ++i) {
          float x = float(i) * 0.038;
          float hot = texture2D(uPlume, uSource + vec2(x, 0.115)).x
                    + texture2D(uPlume, uSource + vec2(x, 0.175)).x;
          energy += hot;
          lateral += hot * x;
        }
        vLight = uFlameLight;
        vLight.x += uFireVisible * lateral / (energy + 1.0) * 1.14;
    `);
    // Attenuate just the side light. Where the bowl already blocks it,
    // the overlapping flame must not darken the other lights a second time.
    const lights = THREE.ShaderChunk.lights_fragment_begin.replace(
      'spotLightShadow = spotLightShadows[ i ];',
      'directLight.color *= exp(-flameShadow(vFloor)); spotLightShadow = spotLightShadows[ i ];'
    ).replace('getShadow( spotShadowMap', 'softFloorShadow( spotShadowMap')
      // The local cube map only covers the torch itself. The floor sees
      // a broad flame behind the bowl, with no hard shadow-map cutoff.
      .replace(/getPointShadow\([^)]*\)/g, 'bowlVisibility()');
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>', lights);
    shader.fragmentShader = shader.fragmentShader.replace('#include <packing>', `
      #include <packing>
      uniform vec3 uBowl, uGrip, uSideLight, uWick;
      uniform float uWidth, uBarrel;
      uniform sampler2D uPlume;
      uniform vec2 uSource;
      uniform float uFireVisible;
      varying vec3 vFloor, vLight;

      float bowlVisibility() {
        float t = clamp((vLight.y - uBowl.y) / max(0.01, vLight.y - vFloor.y), 0., 1.);
        float d = length(mix(vLight.xz, vFloor.xz, t) - uBowl.xz);
        float blur = max(.012, .23 * (1. - t));
        return mix(.37, 1., smoothstep(.195 - blur, .195 + blur, d));
      }

      // Approximate blocker height along the projected shaft. A lifted
      // handle has a wider penumbra even at the start of its shadow.
      vec2 projectToFloor(vec3 p) {
        float scale = (uSideLight.y - vFloor.y) / max(0.1, uSideLight.y - p.y);
        return uSideLight.xz + (p.xz - uSideLight.xz) * scale;
      }

      float softFloorShadow(sampler2D depths, vec2 size, float intensity,
                            float bias, float radius, vec4 coord) {
        if (uBarrel > 0.5) return 1.;
        vec2 start = projectToFloor(uGrip);
        vec2 shaft = projectToFloor(uBowl) - start;
        float t = clamp(dot(vFloor.xz - start, shaft) / max(0.001, dot(shaft, shaft)), 0., 1.);
        float height = max(0., mix(uGrip.y, uBowl.y, t) - vFloor.y);
        float width = radius * (0.62 + 6.15 * height);
        vec3 uv = coord.xyz / coord.w;
        if (any(lessThan(uv, vec3(0.))) || any(greaterThan(uv, vec3(1.)))) return 1.;
        if (length(vFloor.xz - start - t * shaft) > 1.2) return 1.;

        // A disk weighted toward its center avoids a hard second contour.
        float visibility = 0.;
        vec2 direction = vec2(1., 0.);
        const mat2 rotateTap = mat2(-0.73737, 0.67549, -0.67549, -0.73737);
        const int taps = 48;
        for (int k = 0; k < taps; ++k) {
          float f = (float(k) + 0.5) / float(taps);
          vec2 offset = direction * sqrt(f) * width / size;
          float depth = unpackRGBAToDepth(textureLod(depths, uv.xy + offset, 0.));
          visibility += (1. - f) * step(uv.z + bias, depth);
          direction = rotateTap * direction;
        }
        return mix(1., visibility * (2. / float(taps)), intensity * mix(.94,.79,t));
      }

      // Trace the side light back to a vertical slice through the wick.
      // Keep this basis independent of the camera so orbiting the torch
      // cannot swing the projected silhouette around the floor.
      float flameShadow(vec3 floorPoint) {
        vec3 ray = floorPoint - uSideLight;
        vec2 axis = uWick.xz - uSideLight.xz;
        float along = dot(ray.xz, axis);
        if (uBarrel > 0.5 || along <= dot(axis, axis) || uFireVisible < 0.5) return 0.;
        vec3 hit = uSideLight + ray * (dot(axis, axis) / along) - uWick;
        vec2 across = normalize(vec2(-axis.y, axis.x));
        vec2 st = vec2(dot(hit.xz, across), hit.y) / uWidth;
        if (abs(st.x) > 0.5 || st.y < -0.04 || st.y > 0.78) return 0.;

        vec2 uv = uSource + st;
        float radius = 0.024 + 0.050 * max(st.y, 0.);
        vec2 dx = vec2(radius, 0.);
        vec2 dy = vec2(0., radius);
        vec4 gas = 0.28 * textureLod(uPlume, uv, 0.);
        gas += 0.12 * (textureLod(uPlume, uv + dx, 0.) + textureLod(uPlume, uv - dx, 0.)
                     + textureLod(uPlume, uv + dy, 0.) + textureLod(uPlume, uv - dy, 0.));
        gas += 0.06 * (textureLod(uPlume, uv + dx + dy, 0.) + textureLod(uPlume, uv - dx - dy, 0.)
                     + textureLod(uPlume, uv + dx - dy, 0.) + textureLod(uPlume, uv - dx + dy, 0.));
        float base = (1. - smoothstep(0.04, 0.092, abs(st.x))) * (1. - smoothstep(0., 0.08, st.y));
        // Artistic extinction: solid metal stays darker than the flickering gas.
        float opticalDepth = max(base * .39, .46 * smoothstep(0.012, 0.48, gas.x) + .66 * gas.w);
        return opticalDepth * smoothstep(-0.028, 0.015, st.y) * (1. - smoothstep(0.48, 0.74, st.y));
      }
    `).replace('#include <opaque_fragment>', `
      float t = clamp((vLight.y - uBowl.y) / max(0.01, vLight.y - vFloor.y), 0.0, 1.0);
      float gap = max(0., uGrip.y - vFloor.y);
      float contact = length(vFloor.xz - uGrip.xz) / (0.09 + gap * 0.45);
      // Approximate soot extinction on rays from the flame to the floor.
      // Spread taps over the emitting area so the sheet casts no hard edge.
      vec2 offset = mix(vLight.xz, vFloor.xz, t * 0.55) - uBowl.xz;
      float x = offset.x / uWidth;
      vec2 uv = uSource + vec2(x, 0.065);
      float soot = texture2D(uPlume, uv).w * 0.5
                 + texture2D(uPlume, uv + vec2(0.035, 0.025)).w * 0.25
                 + texture2D(uPlume, uv - vec2(0.035, 0.025)).w * 0.25;
      outgoingLight *= exp(-0.30 * soot * uFireVisible * exp(-12.0 * offset.y * offset.y));
      if (uBarrel > 0.5) {
        float ring = distance(vFloor.xz, uBowl.xz);
        outgoingLight *= mix(0.065, 1., smoothstep(0.68, 1.22, ring));
      }
      if (uBarrel < .5) outgoingLight *= 1.0 - 0.88 * exp(-contact * contact - 6.0 * gap);
      else {
        float d = length(mix(vLight.xz, vFloor.xz, t) - uBowl.xz);
        float blur = .165 * (1. - t);
        outgoingLight *= mix(.76, 1., smoothstep(.20 - blur, .20 + blur, d));
      }
      #include <opaque_fragment>
    `);
  };
}

export function createGround(sideLight, emitter) {
  const { map, bumpMap } = createDustyGroundTextures();

  const geo = new THREE.CircleGeometry(48, 64);
  geo.rotateX(-Math.PI / 2);

  const mat = new THREE.MeshStandardMaterial({
    map,
    bumpMap,
    bumpScale: 0.001,
    roughness: 0.94,
    metalness: 0.02,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = -1.78;
  mesh.receiveShadow = true;
  addFloorShadow(mesh, sideLight, emitter);
  return mesh;
}
