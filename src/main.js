import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FluidSimulation } from './fluid/FluidSimulation.js';
import { createWickVolume, attachWickLighting } from './fire/WickVolume.js';
import { createFireMaterial } from './fire/FireMaterial.js';
import { createTorch } from './scene/Torch.js';
import { createGround } from './scene/Ground.js';
import { EmberParticles } from './scene/Embers.js';
import { createControls } from './Controls.js';
import { createBarrel } from './scene/Barrel.js';
import { createRingReflections } from './scene/RingReflections.js';
import { FireRing } from './scene/FireRing.js';
import { Forge } from './scene/Forge.js';
import './style.css';

// --- Renderer & Scene ---
const container = document.getElementById('app');
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
// Reuse shadow maps across the depth and color passes.
renderer.shadowMap.autoUpdate = false;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2b2429);
scene.fog = new THREE.FogExp2(0x2b2429, 0.10);

const camera = new THREE.PerspectiveCamera(
  42,
  window.innerWidth / window.innerHeight,
  0.1,
  60
);
// Slightly elevated 3/4 view matching the reference video (00:00-00:04)
const defaultCamPos = new THREE.Vector3(0, 1.90, 4.13);
const defaultCamTarget = new THREE.Vector3(0, 0.125, 0);
camera.position.copy(defaultCamPos);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.target.copy(defaultCamTarget);
controls.minDistance = 1.8;
controls.maxDistance = 12;
controls.maxPolarAngle = Math.PI * 0.56;

// --- Depth Pre-Pass Render Target (for Soft Particles) ---
function createDepthRenderTarget() {
  const size = new THREE.Vector2();
  renderer.getDrawingBufferSize(size);
  const rt = new THREE.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
  rt.depthTexture = new THREE.DepthTexture(Math.max(1, size.x), Math.max(1, size.y));
  rt.depthTexture.type = THREE.UnsignedIntType;
  return rt;
}
let depthTarget = createDepthRenderTarget();

// --- Post-Processing (HDR Bloom) ---
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));

// Distort the background through the rising plume, before bloom.
const shimmer = new ShaderPass({
  uniforms: {
    tDiffuse: { value: null }, inverseProjection: { value: camera.projectionMatrixInverse },
    toPlane: { value: new THREE.Matrix4() }, clock: { value: 0 },
    depth: { value: null }, strength: { value: 0 },
  },
  vertexShader: `
    varying vec2 coord;
    void main() {
      coord = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    }`,
  fragmentShader: `
    uniform sampler2D tDiffuse, depth;
    uniform mat4 inverseProjection, toPlane;
    uniform float clock, strength;
    varying vec2 coord;
    void main() {
      vec4 view = inverseProjection * vec4(coord*2.-1., texture2D(depth,coord).r*2.-1., 1.);
      vec3 endPoint = (toPlane * vec4(view.xyz/view.w,1.)).xyz;
      vec3 eye = toPlane[3].xyz;
      vec3 p = mix(eye,endPoint,clamp(eye.z/max(eye.z-endPoint.z,0.001),0.,1.));
      float mask = exp(-6.*p.x*p.x-2.8*pow(abs(p.y-1.05),2.))
        * smoothstep(0.03,0.36,-endPoint.z) * smoothstep(0.2,0.75,p.y);
      float y = p.y*22.-clock*9.;
      vec2 flow = vec2(sin(y+sin(p.x*16.+clock)),cos(y*1.6+p.x*13.));
      vec3 color = texture2D(tDiffuse,coord+flow*mask*strength).rgb;
      gl_FragColor = vec4(color,1.);
    }`,
});
composer.addPass(shimmer);

const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.43, // tight, crisp bloom around hot core only
  0.4, // radius
  0.92  // high threshold so orange tongues & wispy smoke stay sharp
);
// Larger blur kernels carry warm scattered light beyond the white core.
bloomPass.bloomTintColors.forEach((tint, i) => tint.set(1, 0.72 - i * 0.11, 0.27 - i * 0.055));
composer.addPass(bloomPass);
composer.addPass(new OutputPass());
const fxaa = new ShaderPass(FXAAShader);
composer.addPass(fxaa);

// --- Ground & Lighting ---


const ambientLight = new THREE.AmbientLight(0x2a1810, 0.42);
scene.add(ambientLight);

// Main flickering fire point light (warm golden-amber so ground glows dusty ochre-brown)
const fireLight = new THREE.PointLight(0xffbf86, 5.5, 0, 1.15);
fireLight.position.set(0, 0.35, 0);
// Limit point shadows to the torch head and grip. The floor shader
// models the broader penumbra of the moving flame separately.
fireLight.castShadow = true;
fireLight.shadow.mapSize.set(256, 256);
fireLight.shadow.camera.near = 0.05;
fireLight.shadow.camera.far = 1.55;
fireLight.shadow.bias = -0.001;
fireLight.shadow.normalBias = 0.003;
fireLight.shadow.intensity = 0.76;
scene.add(fireLight);

// The flame sits almost directly above the grip. A soft side light
// projects the torch silhouette across the floor, away from the viewer.
const sideLight = new THREE.SpotLight(0xffba80, 147, 12, 0.52, 0.88, 2);
sideLight.position.set(-1.85, 4.45, 2.28);
sideLight.target.position.set(0.85, -1.78, -1.36);
sideLight.castShadow = true;
sideLight.shadow.mapSize.set(1024, 1024);
sideLight.shadow.camera.near = 0.5;
sideLight.shadow.camera.far = 10;
sideLight.shadow.bias = -0.00015;
sideLight.shadow.normalBias = 0.003;
sideLight.shadow.radius = 2.0;
scene.add(sideLight, sideLight.target);
const emitterWorldPos = new THREE.Vector3();
const ground = createGround(sideLight, emitterWorldPos);
scene.add(ground);

// Subtle warm fill near bowl so handle rings catch warm rim light
const bowlRimLight = new THREE.PointLight(0xffb45c, 0.8, 4.5, 1.6);
bowlRimLight.position.set(0, 0.2, 0.25);
scene.add(bowlRimLight);

// --- 3D Torch ---
const torch = createTorch();
torch.group.traverse(mesh => {
  if (!mesh.isMesh || mesh === torch.hitMesh) return;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
});
const torchPivot = new THREE.Group();
torchPivot.add(torch.group);
scene.add(torchPivot);
const barrel = createBarrel();
const ring = new FireRing();
scene.add(barrel, ring.mesh);

// A small halo stays with the 3D coals during the edge-on reveal.
const haloCanvas = document.createElement('canvas');
haloCanvas.width = haloCanvas.height = 128;
const haloContext = haloCanvas.getContext('2d');
const haloGradient = haloContext.createRadialGradient(64, 64, 0, 64, 64, 64);
haloGradient.addColorStop(0, '#ffffffff');
haloGradient.addColorStop(0.16, '#ffffff36');
haloGradient.addColorStop(0.5, '#ffffff08');
haloGradient.addColorStop(1, '#ffffff00');
haloContext.fillStyle = haloGradient;
haloContext.fillRect(0, 0, 128, 128);
const halo = new THREE.Sprite(new THREE.SpriteMaterial({
  map: new THREE.CanvasTexture(haloCanvas),
  color: new THREE.Color(1.2, 0.51, 0.15),
  blending: THREE.AdditiveBlending,
  depthWrite: false,
}));
halo.position.y = 0.22;
halo.scale.setScalar(1.75);
halo.renderOrder = 1;
torchPivot.add(halo);

// --- 3D Rising Embers ---
const embers = new EmberParticles(165);
scene.add(embers.points);
embers.points.onBeforeRender = () => {
  embers.points.material.uniforms.uPointScale.value = renderer.domElement.height * 0.25;
};

// --- 2D Fluid Simulation (384x384 for sharp smoke curls) ---
const fluid = new FluidSimulation(renderer, {
  resolution: 384,
  pressureIterations: 28,
});

// --- Fire Billboard Plane ---
const quadSize = 2.24;
const fireGeo = new THREE.PlaneGeometry(quadSize, quadSize);
// Shift plane so local (0,0,0) coincides with the fluid's uEmitterPos
fireGeo.translate(0, (0.5 - fluid.params.emitterPos.y) * quadSize, 0);

const fireMat = createFireMaterial(
  fluid.texture,
  depthTarget.depthTexture,
  fluid.params.emitterPos
);
const drawSize = new THREE.Vector2();
renderer.getDrawingBufferSize(drawSize);
fireMat.uniforms.uResolution.value.copy(drawSize);
fxaa.uniforms.resolution.value.set(1 / drawSize.x, 1 / drawSize.y);
fireMat.uniforms.uCameraNear.value = camera.near;
fireMat.uniforms.uCameraFar.value = camera.far;

Object.assign(fireMat.uniforms, fluid.obstacle);
const fireBillboard = new THREE.Mesh(fireGeo, fireMat);
fireBillboard.renderOrder = 2;
scene.add(fireBillboard);
const updateReflections = createRingReflections(ring, fireBillboard, quadSize);
const forge = new Forge(fireMat.uniforms);
scene.add(forge.group);
const reflectBlade = createRingReflections(forge, fireBillboard, quadSize);
forge.attachHeat();
const wick = createWickVolume(fireMat, quadSize);
// Both layers use the same noise texture and simulation clock.
fireMat.uniforms.uNoise = wick.material.uniforms.uNoise;
fireMat.uniforms.uTime = wick.material.uniforms.uTime;
torchPivot.add(wick);
const updateWickLighting = attachWickLighting(torch, wick);
const inverseTorch = new THREE.Quaternion();

// --- Debug / Billboard State & HUD ---
let debugMode = false;
let lockBillboard = false;

const defaults = {
  scene: 'Forge', paused: false, width: 1, brightness: 1, tint: '#ffffff', smoke: 1, sparks: 110,
  bloom: 0.375, light: 1, debug: false, locked: false,
  rise: fluid.params.upwardSpeed, turbulence: fluid.params.turbulence,
  curl: fluid.params.curlStrength, cooling: fluid.params.coolingRate,
};
const state = { ...defaults };
const forgeDefaults = { ...forge.settings };
const ringDefaults = { ...ring.settings };

// While paused, redraw only when the camera or display settings change.
let needsFrame = true;
let initializeScene = true;
function requestFrame() { needsFrame = true; }
controls.addEventListener('change', requestFrame);
window.addEventListener('resize', requestFrame);

function syncView() {
  requestFrame();
  state.debug = debugMode;
  state.locked = lockBillboard;
  fireMat.uniforms.uDebug.value = debugMode ? 1.0 : 0.0;
  fireMat.uniforms.uUseSoftParticles.value = debugMode ? 0.0 : 1.0;
  fireMat.depthWrite = debugMode;
  // Crisp flat plane in debug view, tight HDR core glow in final mode
  bloomPass.strength = debugMode ? 0.16 : state.bloom;
}

function setDebugMode(enabled, autoLock = true) {
  debugMode = enabled;
  if (autoLock) lockBillboard = enabled;
  syncView();
}

function toggleDebug() {
  setDebugMode(!debugMode, true);
}

function toggleLock() {
  lockBillboard = !lockBillboard;
  syncView();
}

// Interrupt the reference sequence before OrbitControls handles the gesture.
let replayTime = null;
function stopReplay() {
  if (replayTime === null) return;
  replayTime = null;
  dragTarget.set(0, 0, 0);
  setDebugMode(false);
}

function resetCamera() {
  controls.enableDamping = false;
  controls.reset();
  controls.enableDamping = !state.paused;
  camera.position.copy(defaultCamPos);
  controls.target.copy(defaultCamTarget);
  controls.update();
}

function setScene(name) {
  initializeScene = true;
  stopReplay();
  const isBarrel = name !== 'Torch';
  const forging = name === 'Forge';
  gui.showScene(name);
  forge.group.visible = forging;
  ground.visible = !forging;
  fireLight.distance = forging ? 2.95 : 0;
  forge.clock = 0;
  forge.heat.fill(0);
  forge.steam.reset();
  scene.background.setHex(forging ? 0x101423 : 0x2b2429);
  scene.fog = forging ? null : new THREE.FogExp2(0x2b2429,0.10);
  forge.quench.reset();
  forge.waves.reset();
  state.scene = name;
  torch.group.visible = !isBarrel;
  barrel.visible = name === 'Barrel';
  ring.settings.visible = barrel.visible;
  ring.settings.sweep = false;
  ring.active = false;
  ground.receiveShadow = !isBarrel;
  ground.material.bumpScale = isBarrel ? 0.012 : 0.001;
  fireMat.uniforms.uBarrel.value = isBarrel ? 1 : 0;
  ground.position.y = isBarrel ? -0.855 : -1.78;
  defaultCamPos.set(0, isBarrel ? 1.05 : 1.90, isBarrel ? 4.45 : 4.13);
  defaultCamTarget.set(0, isBarrel ? 0.36 : 0.125, 0);
  if (forging) {
    defaultCamPos.set(1.04, 1.52, Math.max(4.95, 4.1 / camera.aspect));
    defaultCamTarget.set(0.59, 0.79, 0);
  }
  torchPivot.position.set(0, 0, 0);
  torchVelocity.set(0, 0, 0);
  dragTarget.set(0, 0, 0);
  tiltX = tiltZ = 0;
  hasPrevPos = false;
  wick.scale.setScalar(isBarrel ? 1.48 : 1);
  wick.position.y = 0.105 + 0.205 * wick.scale.y;
  setDebugMode(false);
  resetCamera();
}

function replay() {
  if (activePointer !== null) return;
  state.paused = false;
  setScene('Torch');
  replayTime = 0;
}

function interruptPlayingReplay() {
  if (!state.paused) stopReplay();
}
renderer.domElement.addEventListener('pointerdown', interruptPlayingReplay, true);
renderer.domElement.addEventListener('wheel', interruptPlayingReplay, { passive: true });
window.addEventListener('keydown', e => {
  if (e.code === 'Space' && !e.target.isContentEditable &&
      !e.target.matches('input:not([type=checkbox]),textarea')) {
    e.preventDefault();
    if (!e.repeat) state.paused = !state.paused;
    return;
  }
  if (e.repeat) return;
  if (e.key.toLowerCase() === 'h') {
    document.activeElement.blur();
    gui.show(gui._hidden);
    return;
  }
  if (e.target.matches('input:not([type=checkbox]),textarea,select')) return;
  if (['d', 'l'].includes(e.key.toLowerCase())) stopReplay();
  if (e.key.toLowerCase() === 'd') toggleDebug();
  if (e.key.toLowerCase() === 'l') toggleLock();
}, true);

// --- Interactive Drag Physics for the Torch ---
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const dragPlane = new THREE.Plane();
const dragTarget = new THREE.Vector3(0, 0, 0);
const torchVelocity = new THREE.Vector3();

const prevEmitterWorldPos = new THREE.Vector3();
let hasPrevPos = false;
let isDragging = false;
let tiltX = 0;
let tiltZ = 0;

function updatePointer(e) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
}

let draggingBlade = false;
let draggingRing = false;
let activePointer = null;
const grabOffset = new THREE.Vector3();
const hitPoint = new THREE.Vector3();
function pick(e) {
  updatePointer(e);
  raycaster.setFromCamera(pointer, camera);
  if (forge.group.visible && raycaster.intersectObject(forge.mesh, true).length) return forge.mesh;
  if (ring.mesh.visible && raycaster.intersectObject(ring.mesh, false).length) return ring.mesh;
  if (torch.group.visible && raycaster.intersectObject(torch.hitMesh, false).length) return torchPivot;
  return null;
}
renderer.domElement.addEventListener('pointerdown', e => {
  if (state.paused || activePointer !== null || e.button !== 0) return;
  const target = pick(e);
  if (!target) return;
  e.stopImmediatePropagation();
  activePointer = e.pointerId;
  renderer.domElement.setPointerCapture(e.pointerId);
  draggingBlade = target === forge.mesh;
  if (draggingBlade) forge.settings.cycle = false;
  draggingRing = target === ring.mesh;
  if (draggingRing) ring.settings.sweep = false;
  isDragging = !draggingRing && !draggingBlade;
  controls.enabled = false;
  renderer.domElement.style.cursor = 'grabbing';
  const normal = camera.getWorldDirection(new THREE.Vector3());
  if (draggingBlade && Math.abs(normal.z) > 0.35) normal.set(0, 0, 1);
  dragPlane.setFromNormalAndCoplanarPoint(normal, target.position);
  raycaster.ray.intersectPlane(dragPlane, hitPoint);
  grabOffset.copy(target.position).sub(hitPoint);
}, true);

renderer.domElement.addEventListener('pointermove', e => {
  if (state.paused) {
    renderer.domElement.style.cursor = 'default';
    return;
  }
  if (activePointer === null) {
    renderer.domElement.style.cursor = pick(e) ? 'grab' : 'default';
    return;
  }
  if (activePointer !== e.pointerId) return;
  updatePointer(e);
  raycaster.setFromCamera(pointer, camera);
  if (!raycaster.ray.intersectPlane(dragPlane, hitPoint)) return;
  hitPoint.add(grabOffset);
  const clamp = THREE.MathUtils.clamp;
  if (draggingBlade) {
    forge.settings.x = clamp(hitPoint.x, -0.8, 1.8);
    forge.settings.tip = clamp(hitPoint.y, -0.75, 0.85);
  } else if (draggingRing) {
    hitPoint.sub(emitterWorldPos);
    ring.settings.x = clamp(hitPoint.x, -1, 1);
    ring.settings.height = clamp(hitPoint.y, 0.08, 1.55);
    ring.settings.z = clamp(hitPoint.z, -0.8, 0.8);
  } else {
    dragTarget.set(clamp(hitPoint.x, -1.8, 1.8), clamp(hitPoint.y, 0, 0.9), clamp(hitPoint.z, -1.8, 1.8));
  }
});
function releasePointer(e) {
  if (e.pointerId !== activePointer) return;
  activePointer = null;
  isDragging = draggingRing = draggingBlade = false;
  controls.enabled = true;
  renderer.domElement.style.cursor = 'default';
  dragTarget.set(0, 0, 0);
}
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  renderer.domElement.addEventListener(event, releasePointer);
}

const gui = createControls(state, ring, forge, {
  setScene, replay,
  debug(value) { stopReplay(); setDebugMode(value); },
  lock(value) { stopReplay(); lockBillboard = value; syncView(); },
  camera() { stopReplay(); resetCamera(); },
  reset() {
    Object.assign(forge.settings, forgeDefaults);
    Object.assign(state, defaults);
    Object.assign(ring.settings, ringDefaults);
    ring.time = 0;
    ring.resize();
    setScene(state.scene);
    gui.controllersRecursive().forEach(c => c.updateDisplay());
  },
});
gui.onChange(requestFrame);
setScene(state.scene);

function applySettings() {
  const passes = fluid.materials;
  const radius = (state.scene !== 'Torch' ? 0.081 : fluid.params.emitterRadius) * state.width;
  passes.splatDensity.uniforms.uEmitterRadius.value = radius;
  passes.splatVelocity.uniforms.uEmitterRadius.value = radius;
  passes.splatVelocity.uniforms.uUpwardSpeed.value = state.rise;
  passes.splatVelocity.uniforms.uTurbulence.value = state.turbulence;
  passes.vorticity.uniforms.uCurlStrength.value = state.curl;
  passes.macCormackDensity.uniforms.uCoolingRate.value = state.cooling;
  fireMat.uniforms.uBrightness.value = state.brightness;
  fireMat.uniforms.uSmoke.value = state.smoke;
  fireMat.uniforms.uTint.value.set(state.tint);
  bloomPass.strength = debugMode ? 0.16 : state.bloom;
  embers.points.geometry.setDrawRange(0, state.sparks);
}

// --- Pitch-Clamped Billboard Orientation ---
const toCam = new THREE.Vector3();
const eulerTmp = new THREE.Euler(0, 0, 0, 'YXZ');
const maxPitch = THREE.MathUtils.degToRad(32);

function orientBillboardToCamera() {
  toCam.copy(camera.position).sub(fireBillboard.position);
  const horizDist = Math.hypot(toCam.x, toCam.z);
  const yaw = Math.atan2(toCam.x, toCam.z);
  const rawPitch = -Math.atan2(toCam.y, Math.max(0.001, horizDist));
  const clampedPitch = THREE.MathUtils.clamp(rawPitch * 0.68, -maxPitch, maxPitch);
  eulerTmp.set(clampedPitch, yaw, 0, 'YXZ');
  fireBillboard.quaternion.setFromEuler(eulerTmp);
}

// --- Resize Handling ---
window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);

  depthTarget.dispose();
  depthTarget = createDepthRenderTarget();
  fireMat.uniforms.uDepthTex.value = depthTarget.depthTexture;
  renderer.getDrawingBufferSize(drawSize);
  fireMat.uniforms.uResolution.value.copy(drawSize);
  fxaa.uniforms.resolution.value.set(1 / drawSize.x, 1 / drawSize.y);
});

// --- Automation Hook for Visual Verification ---
window.__fireDemo = {
  setDebug: (v) => { stopReplay(); setDebugMode(Boolean(v), true); },
  setLock: (v) => {
    stopReplay();
    lockBillboard = Boolean(v);
    syncView();
  },
  setCamera: (px, py, pz, tx = 0, ty = 0.15, tz = 0) => {
    stopReplay();
    camera.position.set(px, py, pz);
    controls.target.set(tx, ty, tz);
    controls.update();
  },
  setDragTarget: (x, y, z) => {
    if (state.scene !== 'Torch') setScene('Torch');
    stopReplay();
    isDragging = true;
    dragTarget.set(x, y, z);
  },
  releaseDrag: () => {
    isDragging = false;
    dragTarget.set(0, 0, 0);
  },
  setHudVisible: (visible) => {
    gui.show(visible);
  },
};

// --- Animation Loop ---
const clock = new THREE.Clock();

// Start with a developed plume instead of an empty grid.
applySettings();
for (let i = 0; i < 110; i++) fluid.step(1 / 60);
const billboardRight = new THREE.Vector3();
const billboardUp = new THREE.Vector3();
const deltaPos = new THREE.Vector3();
const emitterVelWorld = new THREE.Vector3();
const motionShift2D = new THREE.Vector2();
const motionVel2D = new THREE.Vector2();
const pendingShift = new THREE.Vector2();
let simulationDebt = 0;
const stepDuration = 1 / 60;

// Bowl positions sampled every 0.2 seconds starting at 5.7s.
const swing = new THREE.CatmullRomCurve3([
  [0, 0], [0.07, 0.04], [0.53, 0.26], [0.61, 0.24],
  [-0.18, 0.28], [-0.55, 0.36], [-0.12, 0.28], [0.48, 0.59],
  [0.63, 0.88], [0.26, 0.53], [-0.09, 0.49], [0.10, 0.58],
  [0.49, 0.55], [0.23, 0.35], [-0.27, 0.22], [0.24, 0.11],
  [0.14, 0.02], [-0.11, 0], [0, 0], [0, 0],
].map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'catmullrom');

function updateReplay(dt) {
  if (replayTime === null) return;
  replayTime += dt;
  if (replayTime >= 20.5) return stopReplay();
  const t = THREE.MathUtils.clamp((replayTime - 5.7) / 3.8, 0, 1);
  swing.getPoint(t, dragTarget);
  const reveal = replayTime >= 11.5 && replayTime < 18.5;
  if (debugMode !== reveal) setDebugMode(reveal);
  if (reveal) {
    const turn = THREE.MathUtils.smoothstep(replayTime, 14, 15.25)
      - THREE.MathUtils.smoothstep(replayTime, 16.35, 17.15);
    fireBillboard.rotation.set(-0.28, -1.55 * turn, 0, 'YXZ');
  }
}

function advanceSimulation(dt) {
  let sweepSpeed = 0;
  if (forge.group.visible) {
    ring.mesh.visible = false;
    sweepSpeed = forge.update(dt, fireBillboard, quadSize, fluid, state);
  } else ring.update(dt, emitterWorldPos, fireBillboard, quadSize, fluid);

  // 3. Project 3D bowl displacement & velocity onto the 2D billboard plane
  deltaPos.copy(emitterWorldPos).sub(prevEmitterWorldPos);
  emitterVelWorld.copy(deltaPos).divideScalar(Math.max(dt, 0.001));
  prevEmitterWorldPos.copy(emitterWorldPos);

  billboardRight.set(1, 0, 0).applyQuaternion(fireBillboard.quaternion);
  billboardUp.set(0, 1, 0).applyQuaternion(fireBillboard.quaternion);

  const dxUV = deltaPos.dot(billboardRight) / quadSize;
  const dyUV = deltaPos.dot(billboardUp) / quadSize;
  const vxUV = emitterVelWorld.dot(billboardRight) / quadSize;
  const vyUV = emitterVelWorld.dot(billboardUp) / quadSize;

  motionShift2D.set(-dxUV * 0.50, -dyUV * 0.50);
  motionVel2D.set(vxUV * fluid.resolution * 0.38, vyUV * fluid.resolution * 0.38);

  // 4. Step 2D fluid simulation & 3D embers
  // Keep advection and the pressure solve consistent across refresh rates.
  // Accumulate displacement as well as time on frames shorter than one step.
  simulationDebt += dt;
  pendingShift.add(motionShift2D);
  const steps = Math.floor(simulationDebt / stepDuration);
  if (steps > 0) {
    motionShift2D.copy(pendingShift).divideScalar(steps);
    pendingShift.set(0, 0);
    for (let i = 0; i < steps; i++) {
      fluid.step(stepDuration, motionShift2D, motionVel2D);
    }
    simulationDebt -= steps * stepDuration;
  }
  fireMat.uniforms.uFluidTex.value = fluid.texture;
  if (sweepSpeed > 0.2) {
    embers.points.geometry.setDrawRange(0, Math.min(165, Math.round(state.sparks * (1 + sweepSpeed))));
    emitterVelWorld.y += Math.min(2, sweepSpeed);
  }
  embers.update(dt, emitterWorldPos, emitterVelWorld);
}

function animate() {
  requestAnimationFrame(animate);

  const frameTime = Math.min(clock.getDelta(), 1 / 30);
  // OrbitControls handles input directly. Only playing frames need inertia.
  controls.enableDamping = !state.paused;
  if (!state.paused) controls.update();
  if (state.paused && !needsFrame) return;
  needsFrame = false;
  const dt = state.paused ? 0 : frameTime;
  const elapsed = fluid.time;
  if (!state.paused) updateReplay(dt);
  applySettings();
  const isBarrel = state.scene !== 'Torch';

  // 1. Torch spring-damper motion & subtle drag tilt
  const stiffness = replayTime !== null ? 430 : isDragging ? 130 : 28;
  const damping = replayTime !== null ? 26 : isDragging ? 15 : 7;
  const force = dragTarget.clone().sub(torchPivot.position).multiplyScalar(stiffness);
  torchVelocity.addScaledVector(force, dt);
  torchVelocity.multiplyScalar(Math.exp(-damping * dt));
  torchPivot.position.addScaledVector(torchVelocity, dt);

  const targetTiltZ = THREE.MathUtils.clamp(replayTime !== null ? -torchPivot.position.x * 0.36 : -torchVelocity.x * 0.065, -0.32, 0.32);
  const targetTiltX = THREE.MathUtils.clamp(torchVelocity.z * 0.065, -0.32, 0.32);
  tiltZ = THREE.MathUtils.lerp(tiltZ, targetTiltZ, Math.min(1, dt * 10));
  tiltX = THREE.MathUtils.lerp(tiltX, targetTiltX, Math.min(1, dt * 10));
  torchPivot.rotation.set(tiltX, 0, tiltZ);
  torchPivot.updateMatrixWorld(true);

  // 2. Anchor fire billboard to the torch bowl's world position
  emitterWorldPos.copy(torch.emitterLocalPos).applyMatrix4(torchPivot.matrixWorld);
  if (!hasPrevPos) {
    prevEmitterWorldPos.copy(emitterWorldPos);
    hasPrevPos = true;
  }
  fireBillboard.position.copy(emitterWorldPos);

  if (!lockBillboard) {
    orientBillboardToCamera();
  }
  // In debug view, nudge the plane slightly forward along its normal so it cleanly covers
  // the bowl from the front (matching 00:12-00:13) while revealing the 3D bowl from the side (00:15)
  if (debugMode && !isBarrel) {
    const planeNormal = new THREE.Vector3(0, 0, 1).applyQuaternion(fireBillboard.quaternion);
    fireBillboard.position.addScaledVector(planeNormal, 0.238);
  } else {
    // Keep the plume centered in the volume as the camera orbits.
    if (!isBarrel) fireBillboard.translateZ(0.025);
  }

  fireBillboard.updateMatrixWorld();
  if (!state.paused || initializeScene) {
    initializeScene = false;
    advanceSimulation(dt);
  }
  wick.visible = false;
  if (!debugMode) {
    const u = wick.material.uniforms;
    u.uTime.value = fluid.time;
    u.uToPlane.value.copy(fireBillboard.matrixWorld).invert().multiply(wick.matrixWorld);
    inverseTorch.copy(torchPivot.quaternion).invert();
    u.uDrift.value.copy(emitterVelWorld).applyQuaternion(inverseTorch).clampLength(0, 1.6);
  }

  // 5. Dynamic flickering fire light & bowl glow
  const flicker =
    1.0 +
    0.20 * Math.sin(elapsed * 6.7 + 1.8 * Math.sin(2.1 * elapsed)) +
    0.07 * Math.sin(elapsed * 31.3 + 1.1) +
    0.05 * Math.cos(elapsed * 46.2);

  fireLight.intensity = (isBarrel ? 3.75 : debugMode ? 5.0 : 5.5) * flicker * state.light;
  const room = forge.group.visible ? forge.settings.roomLight : 1;
  sideLight.intensity = isBarrel ? 14 * room : 147;
  ambientLight.color.setHex(isBarrel ? 0x9aabda : 0x2a1810);
  ambientLight.intensity = isBarrel ? 0.28 * room : 0.42;
  bowlRimLight.intensity = state.light * (isBarrel ? 0.18 : 0.8);
  fireLight.position.set(
    emitterWorldPos.x + Math.sin(elapsed * 12.0) * 0.03,
    emitterWorldPos.y + (isBarrel ? 0.20 : 0.35) + Math.cos(elapsed * 16.0) * 0.03,
    emitterWorldPos.z + (isBarrel ? 0 : 0.15)
  );
  bowlRimLight.position.set(
    emitterWorldPos.x,
    emitterWorldPos.y + 0.12,
    emitterWorldPos.z + 0.25
  );
  halo.material.opacity = (isBarrel ? 0.17 : 0.28) * flicker * state.brightness;
  torch.emberBedMat.color.setRGB(1.65, 0.39, 0.026).multiplyScalar(flicker);
  torch.glowBandMat.emissiveIntensity = 0.85 + 0.32 * flicker;

  forge.fireBounce.intensity = 2.35 * flicker * state.light;
  if (forge.group.visible) forge.updateCutaway(camera);
  camera.updateMatrixWorld();
  updateWickLighting(camera, debugMode || isBarrel);
  ground.updateShadow(torchPivot, fireLight, fluid.texture, fluid.params.emitterPos, debugMode, quadSize, isBarrel);
  // The probe and depth texture both need the opaque scene.
  fireBillboard.visible = false;
  embers.points.visible = false;
  halo.visible = false;
  renderer.shadowMap.needsUpdate = true;
  (forge.group.visible ? reflectBlade : updateReflections)(renderer, scene, camera, fluid.time, debugMode);
  if (!debugMode) {
    forge.water.visible = false;
    forge.puddles.visible = false;
    renderer.setRenderTarget(depthTarget);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    forge.water.visible = true;
    forge.puddles.visible = true;
    forge.water.material.uniforms.under.value = depthTarget.texture;
    wick.visible = true;
  }
  fireBillboard.visible = true;
  embers.points.visible = true;
  halo.visible = true;

  if (forge.group.visible && !debugMode) {
    fireMat.uniforms.uUseSoftParticles.value = 0;
    forge.reflect(renderer,scene,camera);
    fireMat.uniforms.uUseSoftParticles.value = 1;
  }

  // 7. Final HDR + Bloom render
  shimmer.enabled = forge.group.visible && !debugMode;
  if (shimmer.enabled) {
    const u = shimmer.uniforms;
    u.inverseProjection.value.copy(camera.projectionMatrixInverse);
    u.toPlane.value.copy(fireBillboard.matrixWorld).invert().multiply(camera.matrixWorld);
    u.clock.value = elapsed;
    u.depth.value = depthTarget.depthTexture;
    u.strength.value = 0.0018 * state.brightness;
  }
  composer.render();
}

const loading = document.getElementById('loading');
const progress = loading.querySelector('progress');
const statusText = loading.querySelector('[role="status"]');
statusText.textContent = 'Loading forge?';
forge.load(({ loaded, total }) => {
  if (!total) return;
  progress.value = Math.floor(loaded * 100 / total);
  statusText.textContent = loaded >= total ? 'Preparing scene?' : `Loading forge ? ${progress.value}%`;
}).catch(error => {
  console.error('Unable to load the forge', error);
  setScene('Barrel');
}).then(() => {
  animate();
  requestAnimationFrame(() => {
    loading.classList.add('ready');
    setTimeout(() => loading.remove(), 400);
  });
});
