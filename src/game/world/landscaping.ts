import * as THREE from 'three';
import { type CityMaterials } from '../materials';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Curved multi-blade grass tuft geometry with smooth bottom-to-top AO vertex colors
 * so a single InstancedMesh draw call fills civic lawns with soft swaying-looking blades.
 */
export function createGrassTuftGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];

  const bladeCount = 5;
  const baseColor = new THREE.Color(0x4b6b31);
  const tipColor = new THREE.Color(0x9ec466);
  const tmpColor = new THREE.Color();

  for (let b = 0; b < bladeCount; b++) {
    const yaw = (b / bladeCount) * Math.PI * 2 + (b % 2) * 0.32;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const h = 0.16 + (b % 3) * 0.045;
    const lean = 0.08 + (b % 2) * 0.045;
    const baseW = 0.028;
    const ox = Math.cos(yaw + 1.2) * 0.04;
    const oz = Math.sin(yaw + 1.2) * 0.04;

    const vBase = pos.length / 3;
    const segs = 2;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const w = baseW * (1 - t * 0.85);
      const y = h * t;
      const out = lean * t * t;
      tmpColor.copy(baseColor).lerp(tipColor, Math.pow(t, 0.8));

      const px = ox + cosY * out;
      const pz = oz + sinY * out;
      // Right vector perpendicular to blade lean direction
      const rx = -sinY * w;
      const rz = cosY * w;

      if (s < segs) {
        pos.push(px - rx, y, pz - rz, px + rx, y, pz + rz);
        norm.push(cosY * 0.25, 0.96, sinY * 0.25, cosY * 0.25, 0.96, sinY * 0.25);
        col.push(
          tmpColor.r, tmpColor.g, tmpColor.b,
          tmpColor.r, tmpColor.g, tmpColor.b,
        );
      } else {
        // Tapered pointed grass tip
        pos.push(px, y, pz);
        norm.push(cosY * 0.3, 0.95, sinY * 0.3);
        col.push(tmpColor.r, tmpColor.g, tmpColor.b);
      }
    }
    // 2 quads -> 1 base quad + 1 tip triangle
    idx.push(vBase, vBase + 2, vBase + 1, vBase + 1, vBase + 2, vBase + 3);
    idx.push(vBase + 2, vBase + 4, vBase + 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  return geo;
}

/**
 * Gently arched double-crossed foliage spray card with bottom-to-top AO vertex colors,
 * designed specifically to pair with the real photographic oak_color.png alpha-cutout material.
 */
export function createShrubSprayGeometry(width = 0.9, height = 0.72): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];

  const innerAO = new THREE.Color(0x7c9860);
  const outerLit = new THREE.Color(0xf0f7df);
  const tmpCol = new THREE.Color();

  const cardAngles = [0, Math.PI * 0.33, Math.PI * 0.67];
  for (let c = 0; c < cardAngles.length; c++) {
    const yaw = cardAngles[c];
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const tiltOut = c === 0 ? 0.14 : c === 1 ? 0.2 : 0.17;
    const baseV = pos.length / 3;
    const arch = width * 0.14;

    // 3x2 grid for subtle organic dome arch
    for (let ry = 0; ry <= 2; ry++) {
      const ty = ry / 2;
      const py = ty * height;
      const spread = Math.sin(ty * Math.PI) * arch + ty * tiltOut;
      tmpCol.copy(innerAO).lerp(outerLit, Math.pow(ty, 0.62));

      for (let rx = 0; rx <= 1; rx++) {
        const tx = rx;
        const localX = (tx - 0.5) * width;
        const localZ = spread;
        const wx = localX * cosY + localZ * sinY;
        const wz = -localX * sinY + localZ * cosY;

        pos.push(wx, py, wz);
        // Strongly upward-biased normals prevent dark backface blotches on DoubleSide shrub cards
        const nLen = Math.hypot(wx * 0.35, 1.0, wz * 0.35) || 1;
        norm.push((wx * 0.35) / nLen, 1.0 / nLen, (wz * 0.35) / nLen);
        uv.push(tx, ty);
        col.push(tmpCol.r, tmpCol.g, tmpCol.b);
      }
    }
    // 2 quads per curved card
    idx.push(baseV, baseV + 1, baseV + 2, baseV + 1, baseV + 3, baseV + 2);
    idx.push(baseV + 2, baseV + 3, baseV + 4, baseV + 3, baseV + 5, baseV + 4);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  return geo;
}

/**
 * Compact 3D volumetric flower geometry (crossed cupped petal rosette for marigolds,
 * or upright tiered floret spike for lavender) so blooms read vividly from walking eye-level.
 */
export function createBlossomGeometry(
  style: 'rosette' | 'spike' = 'rosette',
  radius = 0.095,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const idx: number[] = [];

  if (style === 'spike') {
    // Upright multi-tier lavender panicle (~0.22m tall) visible from any side angle
    const tiers = 4;
    for (let t = 0; t < tiers; t++) {
      const f = t / (tiers - 1);
      const yBase = f * 0.17;
      const tierR = radius * (0.72 - f * 0.25);
      const florets = 5;
      for (let i = 0; i < florets; i++) {
        const ang = (i / florets) * Math.PI * 2 + t * 0.65;
        const cx = Math.cos(ang) * tierR * 0.42;
        const cz = Math.sin(ang) * tierR * 0.42;
        const baseV = pos.length / 3;
        const rx = Math.cos(ang) * tierR;
        const rz = Math.sin(ang) * tierR;
        const tx = -Math.sin(ang) * tierR * 0.65;
        const tz = Math.cos(ang) * tierR * 0.65;
        pos.push(
          cx - tx, yBase, cz - tz,
          cx + tx, yBase, cz + tz,
          cx + rx, yBase + 0.045, cz + rz,
          cx, yBase + 0.072, cz,
        );
        for (let k = 0; k < 4; k++) norm.push(Math.cos(ang) * 0.45, 0.85, Math.sin(ang) * 0.45);
        idx.push(baseV, baseV + 2, baseV + 1, baseV, baseV + 3, baseV + 2, baseV + 1, baseV + 2, baseV + 3);
      }
    }
  } else {
    // Layered 3D marigold rosette: lower wide petals + raised inner cup petals
    const layers: Array<{ petals: number; r: number; h: number; tilt: number; phase: number }> = [
      { petals: 6, r: radius, h: 0.025, tilt: 0.015, phase: 0 },
      { petals: 5, r: radius * 0.7, h: 0.068, tilt: 0.042, phase: 0.45 },
    ];
    for (const layer of layers) {
      const centerIdx = pos.length / 3;
      pos.push(0, layer.h * 0.4, 0);
      norm.push(0, 1, 0);
      for (let i = 0; i < layer.petals; i++) {
        const ang = (i / layer.petals) * Math.PI * 2 + layer.phase;
        const aL = ang - 0.42;
        const aR = ang + 0.42;
        const baseV = pos.length / 3;
        pos.push(
          Math.cos(aL) * layer.r * 0.65, layer.h + layer.tilt * 0.5, Math.sin(aL) * layer.r * 0.65,
          Math.cos(ang) * layer.r, layer.h + layer.tilt, Math.sin(ang) * layer.r,
          Math.cos(aR) * layer.r * 0.65, layer.h + layer.tilt * 0.5, Math.sin(aR) * layer.r * 0.65,
        );
        norm.push(
          Math.cos(aL) * 0.3, 0.95, Math.sin(aL) * 0.3,
          Math.cos(ang) * 0.35, 0.93, Math.sin(ang) * 0.35,
          Math.cos(aR) * 0.3, 0.95, Math.sin(aR) * 0.3,
        );
        idx.push(centerIdx, baseV + 1, baseV, centerIdx, baseV + 2, baseV + 1);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setIndex(idx);
  return geo;
}

/**
 * Upgraded sculpted architectural planter box with stepped granite base,
 * recessed shadow reveal, organic mulch soil, real photographic alpha-cutout
 * shrub foliage sprays, arching grass blades, and multi-petal blossom clusters.
 */
export function buildRealisticPlanter(
  mats: CityMaterials,
  shrubLeafMat: THREE.Material,
  opts?: { width?: number; depth?: number; flower?: 'gold' | 'lavender'; seed?: number },
): THREE.Group {
  const g = new THREE.Group();
  const w = opts?.width ?? 3.2;
  const d = opts?.depth ?? 1.3;
  const rng = mulberry32(opts?.seed ?? Math.round(w * 97 + d * 193));
  const isLavender = opts?.flower === 'lavender';

  // 1. Stepped architectural stone trough (plinth + reveal band + coping rim)
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(w - 0.14, 0.12, d - 0.14), mats.granite);
  plinth.position.y = 0.06;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  g.add(plinth);

  const reveal = new THREE.Mesh(new THREE.BoxGeometry(w - 0.04, 0.06, d - 0.04), mats.paintedSteelDark);
  reveal.position.y = 0.15;
  reveal.receiveShadow = true;
  g.add(reveal);

  const body = new THREE.Mesh(new THREE.BoxGeometry(w, 0.4, d), mats.concreteWarm);
  body.position.y = 0.38;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Subtle top granite coping overhang (4 perimeter stone rails forming recessed basin)
  const rimH = 0.09;
  const rimT = 0.18;
  const copingY = 0.625;
  for (const sz of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, rimH, rimT), mats.granite);
    rail.position.set(0, copingY, sz * (d * 0.5 - rimT * 0.5 + 0.07));
    rail.castShadow = true;
    rail.receiveShadow = true;
    g.add(rail);
  }
  for (const sx of [-1, 1]) {
    const rail = new THREE.Mesh(
      new THREE.BoxGeometry(rimT, rimH, d - rimT * 2 + 0.14),
      mats.granite,
    );
    rail.position.set(sx * (w * 0.5 - rimT * 0.5 + 0.07), copingY, 0);
    rail.castShadow = true;
    rail.receiveShadow = true;
    g.add(rail);
  }

  // Recessed organic mulch soil bed
  const soil = new THREE.Mesh(
    new THREE.BoxGeometry(w - rimT * 1.4, 0.08, d - rimT * 1.4),
    mats.dirtSoil,
  );
  soil.position.y = 0.58;
  soil.receiveShadow = true;
  g.add(soil);

  // 2. Real photographic alpha-cutout overflowing shrub clusters (ZERO solid green cube!)
  const sprayGeo = createShrubSprayGeometry(0.95, 0.72);
  sprayGeo.translate(0, 0, 0);
  const sprayCount = Math.max(8, Math.floor(w * 3.4));
  const sprayInst = new THREE.InstancedMesh(sprayGeo, shrubLeafMat, sprayCount);
  sprayInst.castShadow = true;
  sprayInst.receiveShadow = true;
  const dummy = new THREE.Object3D();

  for (let i = 0; i < sprayCount; i++) {
    const u = (i + 0.5) / sprayCount;
    const px = -w * 0.36 + u * w * 0.72 + (rng() - 0.5) * 0.24;
    const pz = (rng() - 0.5) * (d * 0.42);
    const sc = 0.72 + rng() * 0.44;
    dummy.position.set(px, 0.56, pz);
    dummy.rotation.set((rng() - 0.5) * 0.24, rng() * Math.PI * 2, (rng() - 0.5) * 0.24);
    dummy.scale.set(sc * (0.9 + rng() * 0.25), sc * (0.78 + rng() * 0.28), sc);
    dummy.updateMatrix();
    sprayInst.setMatrixAt(i, dummy.matrix);
  }
  sprayInst.instanceMatrix.needsUpdate = true;
  g.add(sprayInst);

  // 3. Arching ornamental grass blades framing edges
  const tuftGeo = createGrassTuftGeometry();
  const tuftCount = Math.max(10, Math.floor(w * 4.5));
  const tuftMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const tuftInst = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftCount);
  tuftInst.userData.localPlanterMat = true;
  tuftInst.receiveShadow = true;
  for (let i = 0; i < tuftCount; i++) {
    const edgeSide = i % 2 === 0 ? 1 : -1;
    const px = (rng() - 0.5) * (w - 0.52);
    const pz = edgeSide * (d * 0.2 + rng() * 0.14);
    const sc = 1.05 + rng() * 0.7;
    dummy.position.set(px, 0.59, pz);
    dummy.rotation.set(0, rng() * Math.PI * 2, 0);
    dummy.scale.set(sc * 1.15, sc * 1.45, sc * 1.15);
    dummy.updateMatrix();
    tuftInst.setMatrixAt(i, dummy.matrix);
  }
  tuftInst.instanceMatrix.needsUpdate = true;
  g.add(tuftInst);

  // 4. Natural volumetric flowers rising cleanly above foliage (marigold rosettes / lavender spikes)
  const blossomGeo = createBlossomGeometry(
    isLavender ? 'spike' : 'rosette',
    isLavender ? 0.082 : 0.115,
  );
  const flowerMat = isLavender
    ? mats.flowerLavender.clone()
    : mats.flowerGold.clone();
  flowerMat.color.setHex(0xffffff);
  flowerMat.roughness = 0.72;
  flowerMat.side = THREE.DoubleSide;
  const stemGeo = new THREE.CylinderGeometry(0.01, 0.013, 0.36, 4);
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x4b7030, roughness: 0.9 });

  const clusterCount = 4;
  const bloomsPerCluster = isLavender ? 7 : 6;
  const totalBlooms = clusterCount * bloomsPerCluster;
  const bloomInst = new THREE.InstancedMesh(blossomGeo, flowerMat, totalBlooms);
  bloomInst.userData.localPlanterMat = true;
  const stemInst = new THREE.InstancedMesh(stemGeo, stemMat, totalBlooms);
  stemInst.userData.localPlanterMat = true;
  const tmpColor = new THREE.Color();

  let bIdx = 0;
  for (let c = 0; c < clusterCount; c++) {
    const cx = -w * 0.36 + (c / Math.max(1, clusterCount - 1)) * w * 0.72 + (rng() - 0.5) * 0.16;
    const cz = (rng() - 0.5) * (d * 0.34);
    for (let k = 0; k < bloomsPerCluster; k++) {
      const ang = rng() * Math.PI * 2;
      const rad = rng() * 0.28;
      const bx = cx + Math.cos(ang) * rad;
      const bz = cz + Math.sin(ang) * rad;
      const stemH = isLavender ? 0.34 + rng() * 0.2 : 0.44 + rng() * 0.24;
      const bloomY = 0.62 + stemH;

      const tiltX = (rng() - 0.5) * (isLavender ? 0.3 : 0.52);
      const tiltZ = (rng() - 0.5) * (isLavender ? 0.3 : 0.52);
      dummy.position.set(bx, 0.61 + stemH * 0.5, bz);
      dummy.rotation.set(tiltX * 0.45, ang, tiltZ * 0.45);
      dummy.scale.set(1, stemH / 0.36, 1);
      dummy.updateMatrix();
      stemInst.setMatrixAt(bIdx, dummy.matrix);

      dummy.position.set(bx, bloomY, bz);
      dummy.rotation.set(tiltX, rng() * Math.PI * 2, tiltZ);
      const bScale = 0.92 + rng() * 0.42;
      dummy.scale.set(bScale, bScale, bScale);
      dummy.updateMatrix();
      bloomInst.setMatrixAt(bIdx, dummy.matrix);

      // Rich vibrant marigold & lavender hues
      if (isLavender) {
        tmpColor.setHSL(0.73 + (rng() - 0.5) * 0.04, 0.68 + rng() * 0.16, 0.56 + rng() * 0.14);
      } else {
        tmpColor.setHSL(0.095 + (rng() - 0.5) * 0.035, 0.95, 0.55 + rng() * 0.12);
      }
      bloomInst.setColorAt(bIdx, tmpColor);
      bIdx++;
    }
  }
  stemInst.instanceMatrix.needsUpdate = true;
  bloomInst.instanceMatrix.needsUpdate = true;
  if (bloomInst.instanceColor) bloomInst.instanceColor.needsUpdate = true;
  g.add(stemInst);
  g.add(bloomInst);

  return g;
}

export interface LawnPatchSpec {
  x: number;
  z: number;
  w: number;
  d: number;
}

export interface LawnLandscapingResult {
  lawnMaterials: Array<{ mat: THREE.MeshStandardMaterial; repeatX: number; repeatY: number }>;
  disposables: Array<{ dispose: () => void }>;
}

/**
 * Builds sculpted stone-curbed Civic Plaza lawns with per-patch UV-scaled grass PBR
 * materials, dark mulch edging, single-draw-call grass blade tufts, real alpha-cutout
 * border shrubs, and subtle wildflower accents. Keeps Cafe Verde patio tables & pergolas clear.
 */
export function buildRealisticLawns(
  patches: readonly LawnPatchSpec[],
  swH: number,
  mats: CityMaterials,
  shrubLeafMat: THREE.Material,
  getChunk: (x: number, z: number) => THREE.Group,
  exclusionSpots: ReadonlyArray<{ x: number; z: number; rx: number; rz: number }>,
): LawnLandscapingResult {
  const lawnMaterials: Array<{ mat: THREE.MeshStandardMaterial; repeatX: number; repeatY: number }> = [];
  const disposables: Array<{ dispose: () => void }> = [];
  const rng = mulberry32(20261227);

  const tuftMatrices: THREE.Matrix4[] = [];
  const shrubMatrices: THREE.Matrix4[] = [];
  const flowerMatrices: THREE.Matrix4[] = [];
  const flowerColors: THREE.Color[] = [];

  const dummy = new THREE.Object3D();
  const isExcluded = (px: number, pz: number, extraPad = 0): boolean => {
    for (let i = 0; i < exclusionSpots.length; i++) {
      const e = exclusionSpots[i];
      if (Math.abs(px - e.x) < e.rx + extraPad && Math.abs(pz - e.z) < e.rz + extraPad) {
        return true;
      }
    }
    return false;
  };

  for (const p of patches) {
    const chunk = getChunk(p.x, p.z);

    // Sculpted granite curb border framing each lawn bed (recessed inner soil seam)
    const curbFrame = new THREE.Mesh(
      new THREE.BoxGeometry(p.w + 0.9, 0.34, p.d + 0.9),
      mats.granite,
    );
    curbFrame.position.set(p.x, swH + 0.17, p.z);
    curbFrame.castShadow = false;
    curbFrame.receiveShadow = true;
    chunk.add(curbFrame);

    // Subtle dark soil mulch ring right inside the stone edge
    const soilTrim = new THREE.Mesh(
      new THREE.BoxGeometry(p.w + 0.12, 0.08, p.d + 0.12),
      mats.dirtSoil,
    );
    soilTrim.position.set(p.x, swH + 0.315, p.z);
    soilTrim.receiveShadow = true;
    chunk.add(soilTrim);

    // Per-lawn grass material with crisp ~2.8m physical tile repeat & lush sunlit turf tone
    const lMat = mats.grass.clone();
    const repeatX = Math.max(3, Math.round(p.w / 2.8));
    const repeatY = Math.max(3, Math.round(p.d / 2.8));
    lMat.color.setHex(0xb8d486);
    lMat.roughness = 0.95;
    lMat.envMapIntensity = 0.22;
    lawnMaterials.push({ mat: lMat, repeatX, repeatY });
    disposables.push(lMat);

    const lawn = new THREE.Mesh(new THREE.BoxGeometry(p.w - 0.18, 0.1, p.d - 0.18), lMat);
    lawn.position.set(p.x, swH + 0.33, p.z);
    lawn.receiveShadow = true;
    chunk.add(lawn);

    const lawnTopY = swH + 0.375;

    // Dense velvety manicured grass tufts organically carpeting every lawn bed
    const tuftDensity = Math.floor((p.w * p.d) / 0.82);
    for (let i = 0; i < tuftDensity; i++) {
      const tx = p.x + (rng() - 0.5) * (p.w - 0.65);
      const tz = p.z + (rng() - 0.5) * (p.d - 0.65);
      if (isExcluded(tx, tz, 0.12)) continue;
      const sc = 0.85 + rng() * 0.58;
      dummy.position.set(tx, lawnTopY - 0.015, tz);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      dummy.scale.set(sc * (1.1 + rng() * 0.45), sc * (0.62 + rng() * 0.36), sc * (1.1 + rng() * 0.45));
      dummy.updateMatrix();
      tuftMatrices.push(dummy.matrix.clone());
    }

    // Lush ornamental border shrubs framing lawn corners & inner walkway edges
    const cornerOffsets: Array<[number, number]> = [
      [-p.w * 0.4, -p.d * 0.36],
      [p.w * 0.4, -p.d * 0.36],
      [-p.w * 0.4, p.d * 0.36],
      [p.w * 0.4, p.d * 0.36],
      [-p.w * 0.41, -p.d * 0.12],
      [-p.w * 0.41, p.d * 0.14],
      [-p.w * 0.18, p.d * 0.38],
      [p.w * 0.16, p.d * 0.38],
      [0, -p.d * 0.38],
    ];
    for (const [ox, oz] of cornerOffsets) {
      const sx = p.x + ox + (rng() - 0.5) * 0.9;
      const sz = p.z + oz + (rng() - 0.5) * 0.7;
      if (isExcluded(sx, sz, 1.35)) continue;
      // Add 2–3 layered spray clusters per shrub mound for natural irregular silhouettes
      const subCount = 2 + (rng() > 0.45 ? 1 : 0);
      for (let s = 0; s < subCount; s++) {
        const lx = sx + (rng() - 0.5) * 0.7;
        const lz = sz + (rng() - 0.5) * 0.6;
        if (isExcluded(lx, lz, 1.0)) continue;
        const sc = 0.72 + rng() * 0.42;
        dummy.position.set(lx, lawnTopY - 0.04, lz);
        dummy.rotation.set((rng() - 0.5) * 0.14, rng() * Math.PI * 2, (rng() - 0.5) * 0.14);
        dummy.scale.set(sc * (1.05 + rng() * 0.25), sc * (0.72 + rng() * 0.24), sc * (1.05 + rng() * 0.25));
        dummy.updateMatrix();
        shrubMatrices.push(dummy.matrix.clone());
      }

      // Subtle wildflower accents nestled right beside the shrub edges
      const wfCount = 3 + Math.floor(rng() * 3);
      for (let f = 0; f < wfCount; f++) {
        const ang = rng() * Math.PI * 2;
        const dist = 0.55 + rng() * 0.75;
        const fx = sx + Math.cos(ang) * dist;
        const fz = sz + Math.sin(ang) * dist;
        if (Math.abs(fx - p.x) > p.w * 0.46 || Math.abs(fz - p.z) > p.d * 0.46) continue;
        if (isExcluded(fx, fz, 0.75)) continue;
        const sc = 0.8 + rng() * 0.55;
        dummy.position.set(fx, lawnTopY + 0.08 + rng() * 0.09, fz);
        dummy.rotation.set((rng() - 0.5) * 0.45, rng() * Math.PI * 2, (rng() - 0.5) * 0.45);
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        flowerMatrices.push(dummy.matrix.clone());

        const c = new THREE.Color();
        const pick = rng();
        if (pick < 0.42) c.setHex(0xf2e8cf); // soft warm white daisies
        else if (pick < 0.75) c.setHex(0xe8b946); // marigold gold
        else c.setHex(0x9d86c9); // soft lavender
        flowerColors.push(c);
      }
    }
  }

  // Batched grass blades (1 single draw call for all 4 lawns!)
  if (tuftMatrices.length > 0) {
    const tuftGeo = createGrassTuftGeometry();
    const tuftMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    const tuftInst = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftMatrices.length);
    tuftInst.receiveShadow = true;
    for (let i = 0; i < tuftMatrices.length; i++) {
      tuftInst.setMatrixAt(i, tuftMatrices[i]);
    }
    tuftInst.instanceMatrix.needsUpdate = true;
    getChunk(0, 0).add(tuftInst);
    disposables.push(tuftGeo, tuftMat);
  }

  // Batched real-texture shrubs (1 single draw call for all 4 lawns!)
  if (shrubMatrices.length > 0) {
    const shrubGeo = createShrubSprayGeometry(1.15, 0.82);
    const shrubInst = new THREE.InstancedMesh(shrubGeo, shrubLeafMat, shrubMatrices.length);
    shrubInst.castShadow = true;
    shrubInst.receiveShadow = true;
    for (let i = 0; i < shrubMatrices.length; i++) {
      shrubInst.setMatrixAt(i, shrubMatrices[i]);
    }
    shrubInst.instanceMatrix.needsUpdate = true;
    getChunk(0, 0).add(shrubInst);
    disposables.push(shrubGeo);
  }

  // Batched wildflowers (1 single draw call for all 4 lawns!)
  if (flowerMatrices.length > 0) {
    const wfGeo = createBlossomGeometry('rosette', 0.082);
    const wfMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.78,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    const wfInst = new THREE.InstancedMesh(wfGeo, wfMat, flowerMatrices.length);
    for (let i = 0; i < flowerMatrices.length; i++) {
      wfInst.setMatrixAt(i, flowerMatrices[i]);
      wfInst.setColorAt(i, flowerColors[i]);
    }
    wfInst.instanceMatrix.needsUpdate = true;
    if (wfInst.instanceColor) wfInst.instanceColor.needsUpdate = true;
    getChunk(0, 0).add(wfInst);
    disposables.push(wfGeo, wfMat);
  }

  return { lawnMaterials, disposables };
}
