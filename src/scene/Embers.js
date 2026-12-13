import * as THREE from 'three';

const emberVertexShader = /* glsl */ `
  uniform float uPointScale;
  attribute float aSize;
  attribute float aAlpha;
  attribute float aTemp;

  varying float vAlpha;
  varying float vTemp;

  void main() {
    vAlpha = aAlpha;
    vTemp = aTemp;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = aSize * (uPointScale / max(0.5, -mvPosition.z));
  }
`;

const emberFragmentShader = /* glsl */ `
  precision highp float;
  varying float vAlpha;
  varying float vTemp;

  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float r = length(c) * 2.0;
    if (r > 1.0) discard;

    float core = exp(-r * r * 4.5);
    vec3 col = mix(vec3(1.4, 0.32, 0.04), vec3(2.8, 1.85, 0.65), vTemp);
    gl_FragColor = vec4(col, core * vAlpha);
  }
`;

/**
 * 3D rising embers/sparks floating freely around the torch bowl & flame.
 */
export class EmberParticles {
  constructor(count = 90) {
    this.count = count;

    this.positions = new Float32Array(count * 3);
    this.velocities = new Float32Array(count * 3);
    this.ages = new Float32Array(count);
    this.lifetimes = new Float32Array(count);
    this.sizes = new Float32Array(count);
    this.alphas = new Float32Array(count);
    this.temps = new Float32Array(count);
    this.phases = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      this.respawn(i, new THREE.Vector3(), new THREE.Vector3(), true);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    geometry.setAttribute('aTemp', new THREE.BufferAttribute(this.temps, 1));

    const material = new THREE.ShaderMaterial({
      uniforms: { uPointScale: { value: 220 } },
      vertexShader: emberVertexShader,
      fragmentShader: emberFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    this.time = 0;
  }

  respawn(i, origin, emitterVel, randomAge = false) {
    const angle = Math.random() * Math.PI * 2;
    const rad = Math.random() * 0.14;
    this.positions[i * 3 + 0] = origin.x + Math.cos(angle) * rad;
    this.positions[i * 3 + 1] = origin.y + Math.random() * 0.18;
    this.positions[i * 3 + 2] = origin.z + Math.sin(angle) * rad;

    this.velocities[i * 3 + 0] = (Math.random() - 0.5) * 0.77 + emitterVel.x * 0.35;
    this.velocities[i * 3 + 1] = 0.75 + Math.random() * 1.15 + Math.max(0, emitterVel.y * 0.2);
    this.velocities[i * 3 + 2] = (Math.random() - 0.5) * 0.77 + emitterVel.z * 0.35;

    this.lifetimes[i] = 0.8 + Math.random() * 1.5;
    this.ages[i] = randomAge ? Math.random() * this.lifetimes[i] : 0;
    // A few large cinders among much finer ash.
    this.sizes[i] = 0.036 + Math.pow(Math.random(), 1.7) * 0.073;
    this.phases[i] = Math.random() * Math.PI * 2;
  }

  update(dt, origin, emitterVel) {
    this.time += dt;
    for (let i = 0; i < this.count; i++) {
      this.ages[i] += dt;
      if (this.ages[i] >= this.lifetimes[i]) {
        this.respawn(i, origin, emitterVel, false);
      }

      const lifeT = this.ages[i] / this.lifetimes[i];
      const p = this.phases[i];

      // Swirling upward turbulence
      const swirlX = Math.sin(this.time * 4.2 + p + this.positions[i * 3 + 1] * 3.0) * 0.55;
      const swirlZ = Math.cos(this.time * 3.7 + p * 1.3 + this.positions[i * 3 + 1] * 2.8) * 0.55;

      this.velocities[i * 3 + 0] += swirlX * dt;
      this.velocities[i * 3 + 1] += 0.25 * dt;
      this.velocities[i * 3 + 2] += swirlZ * dt;

      // Gentle air drag
      const drag = Math.exp(-1.1 * dt);
      this.velocities[i * 3 + 0] *= drag;
      this.velocities[i * 3 + 2] *= drag;

      this.positions[i * 3 + 0] += this.velocities[i * 3 + 0] * dt;
      this.positions[i * 3 + 1] += this.velocities[i * 3 + 1] * dt;
      this.positions[i * 3 + 2] += this.velocities[i * 3 + 2] * dt;

      // Fade in quickly, fade out smoothly
      const fadeIn = Math.min(1.0, lifeT * 6.0);
      const fadeOut = Math.pow(Math.max(0.0, 1.0 - lifeT), 1.4);
      const twinkle = 0.75 + 0.25 * Math.sin(this.time * 18.0 + p * 5.0);
      this.alphas[i] = fadeIn * fadeOut * twinkle * 0.76;
      this.temps[i] = Math.max(0.0, 1.0 - lifeT * 1.15);
    }

    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.aAlpha.needsUpdate = true;
    this.points.geometry.attributes.aTemp.needsUpdate = true;
    this.points.geometry.attributes.aSize.needsUpdate = true;
  }

  dispose() {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
