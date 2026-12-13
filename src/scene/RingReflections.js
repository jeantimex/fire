import * as THREE from 'three';

// The probe captures the surroundings. The billboard can intersect the
// probe itself, so trace its reflection from each surface point instead.
export function createRingReflections(ring, plane, size) {
  const target = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType });
  const probe = new THREE.CubeCamera(0.025, 22, target);
  probe.layers.enableAll(); // Include walls hidden from the orbit camera.
  const material = ring.mesh.material;
  material.envMap = target.texture;
  const toSlice = { value: new THREE.Matrix4() };
  const strength = { value: 1 };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(18, 24, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: `
      varying vec3 dir;
      void main() {
        dir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      varying vec3 dir;
      void main() {
        vec3 d = normalize(dir);
        float high = smoothstep(-0.15, 0.95, d.y);
        float strip = exp(-pow(abs(d.y - 0.42) * 9., 2.)) * smoothstep(-0.8, 0.6, -d.x);
        float rim = pow(max(0., dot(d, normalize(vec3(1., 0.35, -0.6)))), 32.);
        gl_FragColor = vec4(vec3(0.014,0.016,0.022) + vec3(0.052,0.067,0.084) * high
          + vec3(0.33,0.39,0.47) * strip + vec3(0.45,0.36,0.29) * rim, 1.);
      }
    `,
  }));
  sky.renderOrder = -10;
  material.onBeforeCompile = shader => {
    const fire = plane.material.uniforms;
    Object.assign(shader.uniforms, {
      uToSlice: toSlice, uReflectFire: strength, uSliceSize: { value: size },
      uHeat: fire.uFluidTex, uSourceUV: fire.uEmitterPos, uFlameTint: fire.uTint,
    });
    shader.fragmentShader = `
      uniform mat4 uToSlice;
      uniform sampler2D uHeat;
      uniform vec2 uSourceUV;
      uniform vec3 uFlameTint;
      uniform float uReflectFire, uSliceSize;
    ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 origin = (uToSlice * vec4(-vViewPosition, 1.)).xyz;
      vec3 ray = (uToSlice * vec4(reflect(-normalize(vViewPosition), normal), 0.)).xyz;
      // Direct lights are proxies for the extended flame. Use only the
      // captured environment and the resolved plume for specular light.
      outgoingLight = totalDiffuse + reflectedLight.indirectSpecular + totalEmissiveRadiance;
      float peak = 0.;
      float flameIntegral = 0.;
      float last = 0.;
      const int samples = 42;
      for (int k = 0; k < samples; ++k) {
        float t = (float(k) + 1.) / float(samples);
        float travel = 0.60 * t + 1.52 * t * t;
        vec3 q = origin + ray * travel;
        float stepSize = travel - last;
        last = travel;
        if (q.y < -0.08 || q.y > 1.81 || abs(q.z) > 0.46) continue;
        vec2 uv = uSourceUV + q.xy / uSliceSize;
        float spread = roughnessFactor * (0.014 + travel * 0.14);
        vec2 dx = vec2(spread, 0.);
        vec2 dy = dx.yx;
        float heat = textureLod(uHeat, uv, 0.).r * 0.52
          + 0.12 * (textureLod(uHeat, uv + dx, 0.).r + textureLod(uHeat, uv - dx, 0.).r
                  + textureLod(uHeat, uv + dy, 0.).r + textureLod(uHeat, uv - dy, 0.).r);
        float depth = mix(0.14, 0.25, smoothstep(0.02, 1., heat));
        float flame = heat * exp(-q.z * q.z / (depth * depth));
        // Include the luminous coals beneath the hottest tongues.
        float bed = exp(-dot(q.xz, q.xz) * 30. - q.y * q.y * 230.);
        flame = max(flame, 0.56 * bed);
        peak = max(peak, flame * smoothstep(0., 0.09, travel));
        flameIntegral += stepSize * flame;
      }
      // Preserve a sharp image of the moving folds within the softer glow.
      float distanceToSlice = abs(ray.z) > 0.001 ? -origin.z / ray.z : -1.;
      vec2 hit = uSourceUV + (origin.xy + ray.xy * distanceToSlice) / uSliceSize;
      float filterWidth = clamp(length(fwidth(hit)) * 0.4, 0.003, 0.035) + 0.035 * roughnessFactor;
      vec2 offset = vec2(filterWidth, 0.);
      float reflectedHeat = (0.4 * textureLod(uHeat, hit, 0.).r
                          + 0.15 * (textureLod(uHeat, hit + offset, 0.).r
                                  + textureLod(uHeat, hit - offset, 0.).r
                                  + textureLod(uHeat, hit + offset.yx, 0.).r
                                  + textureLod(uHeat, hit - offset.yx, 0.).r))
                          * smoothstep(0.02, 0.11, distanceToSlice)
                          * smoothstep(0.025, 0.20, abs(ray.z))
                          * (1. - smoothstep(0.12, 0.58, roughnessFactor));
      float energy = 0.21 * peak + 0.51 * (1. - exp(-9. * flameIntegral)) + 0.35 * reflectedHeat;
      vec3 glow = mix(vec3(1.8,0.18,0.008), vec3(4.1,1.65,0.13), smoothstep(0.18,0.82,energy));
      glow = mix(glow, vec3(5.8,4.65,1.7), smoothstep(0.82,1.15,energy));
      outgoingLight += glow * uFlameTint * energy * uReflectFire * (1. - 0.88 * roughnessFactor);
      #include <opaque_fragment>
    `);
  };

  let nextCapture = 0;
  return (renderer, scene, camera, time, debug) => {
    if (!ring.mesh.visible) return;
    toSlice.value.copy(plane.matrixWorld).invert().multiply(camera.matrixWorld);
    strength.value = debug ? 0 : plane.material.uniforms.uBrightness.value
      * ring.settings.fireReflection * (0.04 + 0.96 * material.metalness);
    if (time < nextCapture) return;
    nextCapture = time + 1 / 12;
    probe.position.copy(ring.mesh.position);
    sky.position.copy(probe.position);
    scene.add(sky);
    ring.mesh.visible = false;
    // Called before the depth pass while the flame and sparks are hidden.
    try {
      probe.update(renderer, scene);
    } finally {
      ring.mesh.visible = true;
      scene.remove(sky);
    }
  };
}

// A small curved vessel sees the fire over a narrow angle. Project the
// reflected ray onto a vertical slice facing the vessel, in world space.
export function glazeBottle(material, flame, environment) {
  const mat = material.clone();
  mat.envMap = environment;
  mat.envMapIntensity = 1.24;
  mat.color.multiplyScalar(.74);
  mat.roughness = mat.name === 'Slipware' ? .22 : .14;
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      plume: flame.uFluidTex, source: flame.uEmitterPos,
      tint: flame.uTint, emission: flame.uBrightness, debugGrid: flame.uDebug,
    });
    shader.fragmentShader = `
      uniform sampler2D plume;
      uniform vec2 source;
      uniform vec3 tint;
      uniform float emission, debugGrid;
    ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 eye = normalize(vViewPosition);
      vec3 dir = inverseTransformDirection(reflect(-eye, normal), viewMatrix);
      vec3 p = cameraPosition - inverseTransformDirection(eye, viewMatrix) * length(vViewPosition);
      vec2 toward = normalize(-p.xz);
      float alignment = dot(dir.xz, toward);
      float travel = length(p.xz) / max(.08, alignment);
      vec3 hit = p + dir * travel;
      float across = dot(hit.xz, vec2(-toward.y, toward.x));
      vec2 uv = source + vec2(across*.68, hit.y-.10) / 2.24;
      float footprint = clamp(.28*length(fwidth(uv)), .002, .042);
      vec2 dx = vec2(footprint + .065*roughnessFactor, 0.);
      float heat = .40*textureLod(plume,uv,0.).r + .15*(
        textureLod(plume,uv+dx,0.).r + textureLod(plume,uv-dx,0.).r +
        textureLod(plume,uv+dx.yx,0.).r + textureLod(plume,uv-dx.yx,0.).r);
      heat *= smoothstep(.08,.28,alignment)*smoothstep(.03,.16,hit.y)
            * (1.-smoothstep(1.46,1.96,hit.y));
      // A softer lobe surrounds the image on imperfect glaze.
      float halo = exp(-9.*across*across-3.6*(hit.y-.48)*(hit.y-.48));
      heat += .21*halo*smoothstep(.1,.4,alignment);
      float fresnel = .29 + .54*pow(1.-clamp(dot(normal,eye),0.,1.),5.);
      vec3 ember = mix(vec3(2.7,.26,.018),vec3(5.,2.1,.35),smoothstep(.12,.84,heat));
      // The point lights provide diffuse illumination only.
      outgoingLight = totalDiffuse + reflectedLight.indirectSpecular
        + tint*ember*min(heat,1.35)*emission*fresnel*(1.-debugGrid);
      #include <opaque_fragment>
    `);
  };
  return mat;
}
