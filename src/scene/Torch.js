import * as THREE from 'three';

/**
 * Procedural 3D Torch matching the reference video:
 * - Slender dark metallic handle with evenly spaced horizontal grip rings
 * - Rounded bowl/cup wrapped with glowing golden-orange spiral bands
 * - Glowing ember bed inside the bowl
 */
export function createTorch() {
  const group = new THREE.Group();

  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x241917,
    roughness: 0.58,
    metalness: 0.65,
  });

  const ringMetalMat = new THREE.MeshStandardMaterial({
    color: 0x563526,
    roughness: 0.45,
    metalness: 0.72,
  });

  const glowBandMat = new THREE.MeshStandardMaterial({
    color: 0x4a260a,
    emissive: new THREE.Color(0xff981e),
    emissiveIntensity: 2.2,
    roughness: 0.35,
    metalness: 0.5,
  });

  // Char flecks interrupt the emissive winding.
  const texels = new Uint8Array(192 * 12 * 4);
  for (let i = 0; i < texels.length; i += 4) {
    const grit = Math.sin(i * 78.233) * 43758.5453;
    const v = Math.floor(255 * (1 - 0.9 * Math.pow(grit - Math.floor(grit), 5)));
    texels.set([v, v, v, 255], i);
  }
  glowBandMat.emissiveMap = new THREE.DataTexture(texels, 192, 12);
  glowBandMat.emissiveMap.magFilter = THREE.LinearFilter;
  glowBandMat.emissiveMap.needsUpdate = true;

  // 1. Slender tapered handle (extends downward from y = -0.18 to y = -1.65)
  const handleGeo = new THREE.CylinderGeometry(0.078, 0.055, 1.58, 24);
  const handle = new THREE.Mesh(handleGeo, darkMetalMat);
  handle.position.y = -0.97;
  group.add(handle);

  // Bottom pommel cap
  const pommel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.056, 0.05, 0.028, 24),
    darkMetalMat
  );
  pommel.position.y = -1.76;
  group.add(pommel);

  // Horizontal grip rings around lower half of handle (matching reference)
  const ringCount = 7;
  for (let i = 0; i < ringCount; i++) {
    const t = i / (ringCount - 1);
    const y = -1.42 + t * 0.46;
    const radius = THREE.MathUtils.lerp(0.061, 0.069, t);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius, 0.0085, 10, 24),
      ringMetalMat
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y;
    group.add(ring);
  }

  // Collar where handle meets bowl
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.115, 0.085, 0.10, 24),
    ringMetalMat
  );
  collar.position.y = -0.19;
  group.add(collar);

  // 2. Rounded bowl/cup (LatheGeometry from y = -0.16 to y = +0.11)
  const bowlPoints = [
    new THREE.Vector2(0.001, -0.16),
    new THREE.Vector2(0.105, -0.15),
    new THREE.Vector2(0.175, -0.09),
    new THREE.Vector2(0.215, -0.01),
    new THREE.Vector2(0.212, 0.065),
    new THREE.Vector2(0.195, 0.11),
    new THREE.Vector2(0.172, 0.11),
    new THREE.Vector2(0.165, 0.04),
    new THREE.Vector2(0.11, -0.06),
    new THREE.Vector2(0.001, -0.08),
  ];
  const bowlGeo = new THREE.LatheGeometry(bowlPoints, 32);
  const bowl = new THREE.Mesh(bowlGeo, darkMetalMat);
  group.add(bowl);

  // Two brass ferrules catch light below the charred head.
  const brass = new THREE.MeshStandardMaterial({
    color: 0xba6729, metalness: 0.62, roughness: 0.37, emissive: 0x864013,
  });
  for (const y of [-0.235, -0.355]) {
    const trim = new THREE.Mesh(new THREE.TorusGeometry(0.091, 0.007, 8, 48), brass);
    trim.rotation.x = Math.PI / 2;
    trim.position.y = y;
    group.add(trim);
  }

  // A broad, slightly irregular strip follows the lathed surface.
  const positions = [];
  const uv = [];
  const indices = [];
  for (let i = 0; i <= 192; i++) {
    const t = i / 192;
    const angle = -t * Math.PI * 4.7 + 1.3;
    for (const edge of [-1, 1]) {
      const y = -0.112 + 0.194 * t + edge * 0.024 + 0.003 * Math.sin(5 * angle);
      const j = bowlPoints.findIndex(point => point.y >= y);
      const a = bowlPoints[j - 1];
      const b = bowlPoints[j];
      const r = THREE.MathUtils.lerp(a.x, b.x, (y - a.y) / (b.y - a.y))
        + 0.004 + 0.002 * Math.sin(17 * angle);
      uv.push(t, (edge + 1) / 2);
      positions.push(Math.cos(angle) * r, y, Math.sin(angle) * r);
    }
    const k = i * 2;
    if (i) indices.push(k - 2, k, k - 1, k - 1, k, k + 1);
  }
  const wrap = new THREE.BufferGeometry();
  wrap.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  wrap.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  wrap.setIndex(indices);
  wrap.computeVertexNormals();
  group.add(new THREE.Mesh(wrap, glowBandMat));

  // Cracks between the charred coals stay incandescent when flames separate.
  const emberBedMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.65, 0.39, 0.026) });
  const bed = new THREE.Mesh(new THREE.CircleGeometry(0.171, 40), emberBedMat);
  bed.rotation.x = -Math.PI / 2;
  bed.position.y = 0.101;
  group.add(bed);
  const coalGeo = new THREE.DodecahedronGeometry(1);
  const coalMat = new THREE.MeshStandardMaterial({
    color: 0x362013, roughness: 0.95, emissive: 0x450c01,
  });
  const coals = new THREE.InstancedMesh(coalGeo, coalMat, 39);
  const coal = new THREE.Object3D();
  for (let i = 0; i < coals.count; i++) {
    const a = i * 2.39996;
    const r = 0.148 * Math.sqrt(i / coals.count);
    coal.position.set(r * Math.cos(a), 0.106 + 0.007 * Math.sin(i * 5), r * Math.sin(a));
    coal.rotation.set(0.21 * Math.cos(i), a, 0.15 * Math.sin(i));
    coal.scale.set(0.036, 0.016, 0.026);
    coal.updateMatrix();
    coals.setMatrixAt(i, coal.matrix);
    const heat = 0.08 + 0.86 * Math.pow(Math.sin(i * 7.8), 4);
    coals.setColorAt(i, new THREE.Color(heat, heat * heat * 0.21, heat * 0.009));
  }
  group.add(coals);

  // Invisible hit mesh covering handle + bowl for easy dragging
  const hitMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.18, 1.95, 12),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitMesh.position.y = -0.75;
  group.add(hitMesh);

  return {
    group,
    hitMesh,
    glowBandMat,
    emberBedMat,
    /** World-local offset where the fire emitter sits */
    emitterLocalPos: new THREE.Vector3(0, 0.10, 0),
  };
}
