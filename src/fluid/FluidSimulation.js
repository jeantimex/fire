import * as THREE from 'three';
import {
  baseVertexShader,
  splatVelocityShader,
  splatDensityShader,
  curlShader,
  vorticityShader,
  divergenceShader,
  pressureShader,
  gradientSubtractShader,
  advectShader,
  macCormackDensityShader,
} from './shaders.js';

function createFBO(width, height) {
  return new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    depthBuffer: false,
    stencilBuffer: false,
  });
}

function createDoubleFBO(width, height) {
  let read = createFBO(width, height);
  let write = createFBO(width, height);
  return {
    get read() {
      return read;
    },
    get write() {
      return write;
    },
    swap() {
      const tmp = read;
      read = write;
      write = tmp;
    },
    dispose() {
      read.dispose();
      write.dispose();
    },
  };
}

export class FluidSimulation {
  constructor(renderer, options = {}) {
    this.renderer = renderer;
    this.resolution = options.resolution ?? 256;
    this.pressureIterations = options.pressureIterations ?? 26;

    this.params = {
      emitterPos: new THREE.Vector2(0.5, 0.215),
      emitterRadius: 0.064,
      buoyancy: 510.0,
      smokeWeight: 112.0,
      upwardSpeed: 204.0,
      turbulence: 362.0,
      curlStrength: 9.5,
      velocityViscosity: 0.14,
      velocityDecay: 0.52,
      heatDecay: 1.03,
      smokeDecay: 1.01,
      coolingRate: 0.36,
    };

    const res = this.resolution;
    const texelSize = new THREE.Vector2(1 / res, 1 / res);

    this.velocity = createDoubleFBO(res, res);
    this.density = createDoubleFBO(res, res);
    this.pressure = createDoubleFBO(res, res);
    this.curl = createFBO(res, res);
    this.divergence = createFBO(res, res);
    // Scratch FBOs for MacCormack advection of density
    this.phiHat = createFBO(res, res);
    this.phiBack = createFBO(res, res);

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null);
    this.scene.add(this.quad);

    this.materials = {
      splatVelocity: new THREE.ShaderMaterial({
        vertexShader: baseVertexShader,
        fragmentShader: splatVelocityShader,
        uniforms: {
          uVelocity: { value: null },
          uDensity: { value: null },
          uEmitterPos: { value: this.params.emitterPos },
          uEmitterRadius: { value: this.params.emitterRadius },
          uTime: { value: 0 },
          uDt: { value: 0.016 },
          uBuoyancy: { value: this.params.buoyancy },
          uSmokeWeight: { value: this.params.smokeWeight },
          uUpwardSpeed: { value: this.params.upwardSpeed },
          uTurbulence: { value: this.params.turbulence },
          uMotionVel: { value: new THREE.Vector2() },
        },
      }),
      splatDensity: new THREE.ShaderMaterial({
        vertexShader: baseVertexShader,
        fragmentShader: splatDensityShader,
        uniforms: {
          uDensity: { value: null },
          uEmitterPos: { value: this.params.emitterPos },
          uEmitterRadius: { value: this.params.emitterRadius },
          uTime: { value: 0 },
          uDt: { value: 0.016 },
        },
      }),
      curl: new THREE.ShaderMaterial({
        vertexShader: baseVertexShader,
        fragmentShader: curlShader,
        uniforms: {
          uVelocity: { value: null },
          uTexelSize: { value: texelSize },
        },
      }),
      vorticity: new THREE.ShaderMaterial({
        vertexShader: baseVertexShader,
        fragmentShader: vorticityShader,
        uniforms: {
          uVelocity: { value: null },
          uCurl: { value: null },
          uDensity: { value: null },
          uTexelSize: { value: texelSize },
          uCurlStrength: { value: this.params.curlStrength },
          uDt: { value: 0.016 },
        },
      }),
      divergence: new THREE.ShaderMaterial({
        vertexShader: baseVertexShader,
        fragmentShader: divergenceShader,
        uniforms: {
          uVelocity: { value: null },
          uTexelSize: { value: texelSize },
        },
      }),
      pressure: new THREE.ShaderMaterial({
        vertexShader: baseVertexShader,
        fragmentShader: pressureShader,
        uniforms: {
          uPressure: { value: null },
          uDivergence: { value: null },
          uTexelSize: { value: texelSize },
        },
      }),
      gradientSubtract: new THREE.ShaderMaterial({
        vertexShader: baseVertexShader,
        fragmentShader: gradientSubtractShader,
        uniforms: {
          uPressure: { value: null },
          uVelocity: { value: null },
          uTexelSize: { value: texelSize },
        },
      }),
      advect: new THREE.ShaderMaterial({
        vertexShader: baseVertexShader,
        fragmentShader: advectShader,
        uniforms: {
          uVelocity: { value: null },
          uSource: { value: null },
          uTexelSize: { value: texelSize },
          uDt: { value: 0.016 },
          uDissipation: { value: 1.0 },
          uViscosity: { value: 0.0 },
          uShift: { value: new THREE.Vector2() },
        },
      }),
      macCormackDensity: new THREE.ShaderMaterial({
        vertexShader: baseVertexShader,
        fragmentShader: macCormackDensityShader,
        uniforms: {
          uVelocity: { value: null },
          uSource: { value: null },
          uPhiHat: { value: null },
          uPhiBack: { value: null },
          uTexelSize: { value: texelSize },
          uDt: { value: 0.016 },
          uShift: { value: new THREE.Vector2() },
          uEmitterPos: { value: this.params.emitterPos },
          uHeatDissipation: { value: this.params.heatDecay },
          uSmokeDissipation: { value: this.params.smokeDecay },
          uCoolingRate: { value: this.params.coolingRate },
        },
      }),
    };

    this.obstacle = {
      uGridToObject: { value: new THREE.Matrix4() },
      uRing: { value: new THREE.Vector2() },
      uWallVelocity: { value: new THREE.Vector2() },
    };
    for (const pass of ['splatVelocity', 'gradientSubtract', 'macCormackDensity']) {
      Object.assign(this.materials[pass].uniforms, this.obstacle);
    }
    this.materials.splatVelocity.uniforms.uTexelSize = { value: texelSize };
    this.time = 0;
  }

  get texture() {
    return this.density.read.texture;
  }

  renderPass(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
  }

  step(dt, motionShift2D = null, motionVel2D = null) {
    const clampedDt = Math.min(Math.max(dt, 0.001), 1 / 30);
    this.time += clampedDt;

    const prevTarget = this.renderer.getRenderTarget();
    const prevAutoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;

    const shiftX = motionShift2D ? motionShift2D.x : 0;
    const shiftY = motionShift2D ? motionShift2D.y : 0;
    const velX = motionVel2D ? motionVel2D.x : 0;
    const velY = motionVel2D ? motionVel2D.y : 0;

    // 1. Inject emitter heat/smoke
    const sd = this.materials.splatDensity;
    sd.uniforms.uDensity.value = this.density.read.texture;
    sd.uniforms.uTime.value = this.time;
    sd.uniforms.uDt.value = clampedDt;
    this.renderPass(sd, this.density.write);
    this.density.swap();

    // 2a. Advect velocity (semi-Lagrangian + light viscosity for silky curls + world-motion UV shift)
    const advMat = this.materials.advect;
    advMat.uniforms.uVelocity.value = this.velocity.read.texture;
    advMat.uniforms.uSource.value = this.velocity.read.texture;
    advMat.uniforms.uDt.value = clampedDt;
    advMat.uniforms.uDissipation.value = Math.exp(-this.params.velocityDecay * clampedDt);
    advMat.uniforms.uViscosity.value = this.params.velocityViscosity;
    advMat.uniforms.uShift.value.set(shiftX, shiftY);
    this.renderPass(advMat, this.velocity.write);
    this.velocity.swap();

    // 2b. Apply buoyancy, turbulence, inertial wind, and emitter jet to velocity
    const sv = this.materials.splatVelocity;
    sv.uniforms.uVelocity.value = this.velocity.read.texture;
    sv.uniforms.uDensity.value = this.density.read.texture;
    sv.uniforms.uTime.value = this.time;
    sv.uniforms.uDt.value = clampedDt;
    sv.uniforms.uMotionVel.value.set(velX, velY);
    this.renderPass(sv, this.velocity.write);
    this.velocity.swap();

    // 3. Compute curl (vorticity)
    const curlMat = this.materials.curl;
    curlMat.uniforms.uVelocity.value = this.velocity.read.texture;
    this.renderPass(curlMat, this.curl);

    // 4. Vorticity confinement
    const vortMat = this.materials.vorticity;
    vortMat.uniforms.uVelocity.value = this.velocity.read.texture;
    vortMat.uniforms.uDensity.value = this.density.read.texture;
    vortMat.uniforms.uCurl.value = this.curl.texture;
    vortMat.uniforms.uDt.value = clampedDt;
    this.renderPass(vortMat, this.velocity.write);
    this.velocity.swap();

    // 5. Divergence
    const divMat = this.materials.divergence;
    divMat.uniforms.uVelocity.value = this.velocity.read.texture;
    this.renderPass(divMat, this.divergence);

    // 6. Pressure Jacobi solver (warm-started from previous frame)
    const pressMat = this.materials.pressure;
    pressMat.uniforms.uDivergence.value = this.divergence.texture;
    for (let i = 0; i < this.pressureIterations; i++) {
      pressMat.uniforms.uPressure.value = this.pressure.read.texture;
      this.renderPass(pressMat, this.pressure.write);
      this.pressure.swap();
    }

    // 7. Subtract pressure gradient
    const gradMat = this.materials.gradientSubtract;
    gradMat.uniforms.uPressure.value = this.pressure.read.texture;
    gradMat.uniforms.uVelocity.value = this.velocity.read.texture;
    this.renderPass(gradMat, this.velocity.write);
    this.velocity.swap();

    // 8. Advect heat, smoke, emission variation and soot with clamped MacCormack (zero viscosity for crisp ribbons)
    advMat.uniforms.uViscosity.value = 0.0;
    // 8a. Forward step -> phiHat
    advMat.uniforms.uVelocity.value = this.velocity.read.texture;
    advMat.uniforms.uSource.value = this.density.read.texture;
    advMat.uniforms.uDt.value = clampedDt;
    advMat.uniforms.uDissipation.value = 1.0;
    advMat.uniforms.uShift.value.set(shiftX, shiftY);
    this.renderPass(advMat, this.phiHat);

    // 8b. Backward step -> phiBack
    advMat.uniforms.uSource.value = this.phiHat.texture;
    advMat.uniforms.uDt.value = -clampedDt;
    advMat.uniforms.uShift.value.set(-shiftX, -shiftY);
    this.renderPass(advMat, this.phiBack);

    // 8c. MacCormack correction + clamping + cooling
    const mcMat = this.materials.macCormackDensity;
    mcMat.uniforms.uVelocity.value = this.velocity.read.texture;
    mcMat.uniforms.uSource.value = this.density.read.texture;
    mcMat.uniforms.uPhiHat.value = this.phiHat.texture;
    mcMat.uniforms.uPhiBack.value = this.phiBack.texture;
    mcMat.uniforms.uDt.value = clampedDt;
    mcMat.uniforms.uShift.value.set(shiftX, shiftY);
    this.renderPass(mcMat, this.density.write);
    this.density.swap();

    this.renderer.autoClear = prevAutoClear;
    this.renderer.setRenderTarget(prevTarget);
  }

  dispose() {
    this.velocity.dispose();
    this.density.dispose();
    this.pressure.dispose();
    this.curl.dispose();
    this.divergence.dispose();
    this.phiHat.dispose();
    this.phiBack.dispose();
    this.quad.geometry.dispose();
    Object.values(this.materials).forEach((m) => m.dispose());
  }
}
