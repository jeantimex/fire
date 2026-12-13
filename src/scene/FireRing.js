import * as THREE from 'three';

export class FireRing {
  constructor() {
    this.settings = {
      visible: true, collision: true, sweep: false, speed: 1,
      x: 0.36, height: 0.37, z: -0.11, tilt: 10, roll: 13,
      radius: 0.30, tube: 0.078, color: '#e4e6ec', roughness: 0.12,
      metalness: 1, reflection: 0.86, fireReflection: 1.6,
    };
    this.mesh = new THREE.Mesh(undefined, new THREE.MeshStandardMaterial({
      metalness: 1,
    }));
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.grid = new THREE.Matrix4();
    this.previous = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.time = 0;
    this.active = false;
    this.resize();
  }

  resize() {
    const { radius, tube } = this.settings;
    this.mesh.geometry.dispose();
    this.mesh.geometry = new THREE.TorusGeometry(radius, tube, 32, 112);
  }

  update(dt, emitter, plane, size, fluid) {
    const s = this.settings;
    const mesh = this.mesh;
    mesh.visible = s.visible;
    mesh.material.color.set(s.color);
    mesh.material.roughness = s.roughness;
    mesh.material.metalness = s.metalness;
    mesh.material.envMapIntensity = s.reflection;
    if (s.sweep) {
      this.time += dt * s.speed;
      const t = this.time;
      s.x = 0.32 * Math.sin(t * 1.83 + 0.5);
      s.height = 0.42 + 0.105 * Math.sin(2.5 * t);
      s.tilt = 19 + 20 * Math.sin(1.3 * t);
      s.roll = 25 * Math.sin(1.65 * t + 0.7);
    }
    mesh.position.copy(emitter);
    mesh.position.x += s.x;
    mesh.position.y += s.height;
    mesh.position.z += s.z;
    mesh.rotation.set(THREE.MathUtils.degToRad(s.tilt - 90), 0, THREE.MathUtils.degToRad(s.roll), 'ZXY');
    mesh.updateMatrixWorld();
    const { uGridToObject, uRing, uWallVelocity } = fluid.obstacle;
    const active = s.visible && s.collision;
    uRing.value.set(s.radius, active ? s.tube : 0);
    if (active) {
      const source = fluid.params.emitterPos;
      this.grid.makeScale(size, size, 1).setPosition(-source.x * size, -source.y * size, 0);
      uGridToObject.value.copy(mesh.matrixWorld).invert().multiply(plane.matrixWorld).multiply(this.grid);
      plane.worldToLocal(this.velocity.copy(mesh.position));
      if (this.active && dt > 0) {
        uWallVelocity.value.set(this.velocity.x - this.previous.x, this.velocity.y - this.previous.y)
          .multiplyScalar(fluid.resolution / (size * dt)).clampLength(0, 250);
      } else uWallVelocity.value.set(0, 0);
      this.previous.copy(this.velocity);
    }
    this.active = active;
  }
}
