import * as THREE from 'three';

export function createBarrel() {
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({
    color: 0x52617c, metalness: 0.48, roughness: 0.74, emissive: 0x0a101d,
  });
  const steel = new THREE.MeshStandardMaterial({
    color: 0x66584e, metalness: 0.67, roughness: 0.47, emissive: 0x110c09,
  });
  // Oxidized paint with small exposed patches along the drum.
  const pixels = new Uint8Array(512 * 256 * 4);
  let seed = 99;
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < pixels.length; i += 4) {
    const v = 148 + rand() * 94;
    pixels.set([v, v, v, 255], i);
  }
  for (let n = 0; n < 1800; n++) {
    const x = Math.floor(rand() * 510);
    const y = Math.floor(rand() ** 2 * 254);
    const length = Math.floor(rand() ** 4 * 5);
    for (let i = 0; i <= length; i++) pixels.set([238, 95, 46, 255], 4 * (512 * y + x + i));
  }
  paint.map = new THREE.DataTexture(pixels, 512, 256);
  paint.map.magFilter = THREE.LinearFilter;
  paint.map.needsUpdate = true;

  function add(geometry, material, y) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = y;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }
  add(new THREE.CylinderGeometry(0.319, 0.313, 0.96, 80, 1, true), paint, -0.37);
  for (const y of [-0.84, -0.535, -0.205, 0.105]) {
    const hoop = add(new THREE.TorusGeometry(0.316, 0.013, 10, 80), steel, y);
    hoop.rotation.x = Math.PI / 2;
  }
  // Narrow warm abrasion marks pick out the edges against the dark paint.
  for (const y of [-0.828, -0.522, -0.192, 0.095]) {
    const trim = add(new THREE.TorusGeometry(0.32, 0.003, 6, 80), steel, y);
    trim.rotation.x = Math.PI / 2;
  }
  const inside = steel.clone();
  inside.side = THREE.BackSide;
  inside.emissive.setHex(0x9c3205);
  add(new THREE.CylinderGeometry(0.308, 0.30, 0.13, 80, 1, true), inside, 0.04);
  const coal = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.33, 0.051, 0.006) });
  add(new THREE.CircleGeometry(0.306, 80), coal, 0.066).rotation.x = -Math.PI / 2;
  const chunks = new THREE.InstancedMesh(
    new THREE.DodecahedronGeometry(1), new THREE.MeshBasicMaterial(), 88
  );
  const chunk = new THREE.Object3D();
  for (let i = 0; i < chunks.count; i++) {
    const a = i * 2.39996;
    const r = 0.278 * Math.sqrt(i / chunks.count);
    chunk.position.set(r * Math.cos(a), 0.07 + 0.013 * rand(), r * Math.sin(a));
    chunk.rotation.set(0.3 * rand(), a, 0.25 * rand());
    chunk.scale.set(0.032 + rand() * 0.009, 0.018, 0.035);
    chunk.updateMatrix();
    chunks.setMatrixAt(i, chunk.matrix);
    const heat = (0.12 + rand() ** 2) * (1. - r * 2.7);
    chunks.setColorAt(i, new THREE.Color(heat, 0.14 * heat ** 2, 0.008 * heat));
  }
  group.add(chunks);
  return group;
}
