import * as THREE from 'three';
import { type CityMaterials } from '../materials';

export type TreeSpecies = 'sakura' | 'oak' | 'golden';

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

/** Paints a 256x256 RGBA alpha-cutout branch cluster texture with individual blossoms or leaves. */
function makeClusterCanvas(species: TreeSpecies, seed: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const rng = mulberry32(seed);

  // Delicate inner twig skeleton
  ctx.strokeStyle = species === 'sakura' ? '#4a3538' : '#4a3928';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rng() * 0.4;
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.quadraticCurveTo(
      128 + Math.cos(a + 0.25) * 48,
      128 + Math.sin(a + 0.25) * 48,
      128 + Math.cos(a) * (88 + rng() * 24),
      128 + Math.sin(a) * (88 + rng() * 24),
    );
    ctx.stroke();
  }

  if (species === 'sakura') {
    // Layered 5-petal cherry blossoms (deep rose underside -> soft sakura pink -> bright white tips)
    const palettes = ['#d86c91', '#ee8fae', '#f7b2c7', '#fde0ea', '#fff2f6'];
    for (let i = 0; i < 68; i++) {
      const ang = rng() * Math.PI * 2;
      const rad = Math.sqrt(rng()) * 102;
      const x = 128 + Math.cos(ang) * rad;
      const y = 128 + Math.sin(ang) * rad;
      const size = 9 + rng() * 11;
      const rot = rng() * Math.PI * 2;
      const col = palettes[Math.min(palettes.length - 1, Math.floor((1 - rad / 120) * 1.4 + rng() * 3.8))];

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.fillStyle = col;
      for (let p = 0; p < 5; p++) {
        ctx.save();
        ctx.rotate((p / 5) * Math.PI * 2);
        ctx.beginPath();
        ctx.ellipse(size * 0.56, 0, size * 0.58, size * 0.38, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      // Subtle crimson/gold flower stamen center
      ctx.fillStyle = '#d94d78';
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffe58f';
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.09, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else {
    const palettes =
      species === 'golden'
        ? ['#8c5a18', '#b87a22', '#d69c32', '#e8be4a', '#f2cf68']
        : ['#2c4f24', '#3d6930', '#4f823a', '#689c46', '#82b556'];
    for (let i = 0; i < 95; i++) {
      const ang = rng() * Math.PI * 2;
      const rad = Math.sqrt(rng()) * 104;
      const x = 128 + Math.cos(ang) * rad;
      const y = 128 + Math.sin(ang) * rad;
      const len = 14 + rng() * 14;
      const wid = len * (0.48 + rng() * 0.18);
      const rot = rng() * Math.PI * 2;
      const col = palettes[Math.min(palettes.length - 1, Math.floor((1 - rad / 120) * 1.4 + rng() * 3.8))];

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(0, 0, len, wid, 0, 0, Math.PI * 2);
      ctx.fill();
      // Subtle central leaf vein
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-len * 0.75, 0);
      ctx.lineTo(len * 0.75, 0);
      ctx.stroke();
      ctx.restore();
    }
  }
  return c;
}

/**
 * Paints a complete crisp "still image" tree silhouette (trunk + forked limbs +
 * lush layered canopy) onto an alpha-cutout RGBA canvas for far LOD billboard impostors.
 */
function makeBillboardCanvas(species: TreeSpecies, seed: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const rng = mulberry32(seed);

  // Tapered organic trunk + main forks
  ctx.strokeStyle = species === 'sakura' ? '#4a3638' : '#4a392a';
  ctx.lineCap = 'round';
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.moveTo(128, 252);
  ctx.quadraticCurveTo(122, 198, 128, 152);
  ctx.stroke();

  const forks: Array<[number, number, number]> = [
    [76, 118, 9],
    [182, 116, 9],
    [104, 88, 7],
    [156, 86, 7],
  ];
  for (const [fx, fy, fw] of forks) {
    ctx.lineWidth = fw;
    ctx.beginPath();
    ctx.moveTo(128, 162);
    ctx.quadraticCurveTo((128 + fx) * 0.5, 136, fx, fy);
    ctx.stroke();
  }

  // Painted layered crown puffs (soft stippled strokes matching species)
  const pals =
    species === 'sakura'
      ? ['#c96689', '#e58ba9', '#f4b0c7', '#fce0ea']
      : species === 'golden'
        ? ['#8c5a18', '#b87a22', '#d69c32', '#ebd062']
        : ['#274a22', '#3a662e', '#52853a', '#78ab4e'];

  const lobes: Array<[number, number, number]> = [
    [128, 92, 62],
    [78, 114, 46],
    [178, 112, 46],
    [98, 68, 42],
    [158, 68, 42],
    [128, 52, 38],
  ];
  for (const [lx, ly, lr] of lobes) {
    for (let i = 0; i < 42; i++) {
      const a = rng() * Math.PI * 2;
      const d = Math.sqrt(rng()) * lr;
      const px = lx + Math.cos(a) * d;
      const py = ly + Math.sin(a) * d * 0.82;
      const r = 7 + rng() * 11;
      const shadeIdx = Math.min(
        pals.length - 1,
        Math.max(0, Math.floor((1 - (py - 28) / 130) * pals.length + (rng() - 0.35) * 1.4)),
      );
      ctx.fillStyle = pals[shadeIdx];
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return c;
}

export interface FoliageAssetBank {
  clusterMat: Record<TreeSpecies, THREE.MeshStandardMaterial>;
  billboardMat: Record<TreeSpecies, THREE.MeshBasicMaterial>;
  cardGeo: THREE.PlaneGeometry;
  billboardGeo: THREE.PlaneGeometry;
  dispose: () => void;
}

export function createFoliageAssetBank(maxAnisotropy: number): FoliageAssetBank {
  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];

  const mkTex = (canvas: HTMLCanvasElement): THREE.CanvasTexture => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = Math.max(1, maxAnisotropy);
    t.needsUpdate = true;
    textures.push(t);
    return t;
  };

  const clusterMat = {} as Record<TreeSpecies, THREE.MeshStandardMaterial>;
  const billboardMat = {} as Record<TreeSpecies, THREE.MeshBasicMaterial>;

  const speciesList: Array<[TreeSpecies, number, number]> = [
    ['sakura', 1201, 2201],
    ['oak', 1202, 2202],
    ['golden', 1203, 2203],
  ];

  for (const [sp, cSeed, bSeed] of speciesList) {
    const cTex = mkTex(makeClusterCanvas(sp, cSeed));
    const cm = new THREE.MeshStandardMaterial({
      map: cTex,
      alphaTest: 0.38,
      side: THREE.DoubleSide,
      roughness: sp === 'sakura' ? 0.72 : 0.84,
      metalness: 0.0,
      envMapIntensity: sp === 'sakura' ? 0.55 : 0.32,
    });
    clusterMat[sp] = cm;
    materials.push(cm);

    // Still-image billboard impostor uses unlit fog-matched MeshBasicMaterial (ultra-cheap!)
    const bTex = mkTex(makeBillboardCanvas(sp, bSeed));
    const bm = new THREE.MeshBasicMaterial({
      map: bTex,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      fog: true,
    });
    billboardMat[sp] = bm;
    materials.push(bm);
  }

  const cardGeo = new THREE.PlaneGeometry(2.35, 2.35);
  const billboardGeo = new THREE.PlaneGeometry(6.2, 6.2);
  billboardGeo.translate(0, 3.05, 0);

  return {
    clusterMat,
    billboardMat,
    cardGeo,
    billboardGeo,
    dispose: () => {
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
      cardGeo.dispose();
      billboardGeo.dispose();
    },
  };
}

/**
 * Builds a realistic 3-tier LOD tree:
 * - Near (0–38m): Sculpted curved bark trunk, forked limbs, 20 layered alpha-cutout leaf/blossom cards.
 * - Mid (38–85m): Simplified trunk + 5 compact foliage cards (no shadows).
 * - Far (85m+): Ultra-lightweight 2-plane "still image" billboard impostor (4 triangles total!).
 */
export function buildRealisticTree(
  mats: CityMaterials,
  bank: FoliageAssetBank,
  species: TreeSpecies,
  scale = 1,
  seed = 1,
): THREE.LOD {
  const rng = mulberry32(seed);
  const cMat = bank.clusterMat[species];
  const bMat = bank.billboardMat[species];

  // --- Tier 0: HIGH DETAIL (0–38m) ---
  const high = new THREE.Group();

  // Soft soil bed collar
  const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.94, 0.14, 10), mats.dirtSoil);
  soil.position.y = 0.07;
  high.add(soil);

  // Organic curved trunk via TubeGeometry along CatmullRomCurve3
  const leanX = (rng() - 0.5) * 0.45;
  const leanZ = (rng() - 0.5) * 0.45;
  const trunkCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(leanX * 0.4, 1.15, leanZ * 0.4),
    new THREE.Vector3(leanX, 2.55, leanZ),
  ]);
  const trunkGeo = new THREE.TubeGeometry(trunkCurve, 6, 0.22, 8, false);
  const trunk = new THREE.Mesh(trunkGeo, mats.treeBark);
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  high.add(trunk);

  // Flared root base
  const rootBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.42, 0.65, 8), mats.treeBark);
  rootBase.position.y = 0.32;
  rootBase.castShadow = true;
  high.add(rootBase);

  // 5 forked arching limbs
  const crownCenterY = 3.55;
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2 + rng() * 0.45;
    const reach = 1.45 + rng() * 0.55;
    const tipY = 3.6 + rng() * 0.9;
    const branchCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(leanX * 0.85, 2.15 + rng() * 0.35, leanZ * 0.85),
      new THREE.Vector3(leanX + Math.cos(ang) * reach * 0.55, 2.95 + rng() * 0.35, leanZ + Math.sin(ang) * reach * 0.55),
      new THREE.Vector3(leanX + Math.cos(ang) * reach, tipY, leanZ + Math.sin(ang) * reach),
    ]);
    const limb = new THREE.Mesh(new THREE.TubeGeometry(branchCurve, 4, 0.075, 5, false), mats.treeBark);
    high.add(limb);
  }

  // 18 layered crossed alpha-cutout leaf/blossom cards around crown
  const cardCount = species === 'sakura' ? 20 : 16;
  for (let i = 0; i < cardCount; i++) {
    const ang = (i / cardCount) * Math.PI * 2 + rng() * 0.5;
    const tier = i % 3;
    const radius = tier === 2 ? 0.5 + rng() * 0.6 : 1.05 + rng() * 1.1;
    const cy =
      tier === 0
        ? crownCenterY - 0.55 + rng() * 0.6
        : tier === 1
          ? crownCenterY + 0.15 + rng() * 0.65
          : crownCenterY + 0.85 + rng() * 0.65;

    const card = new THREE.Mesh(bank.cardGeo, cMat);
    card.position.set(leanX + Math.cos(ang) * radius, cy, leanZ + Math.sin(ang) * radius);
    card.rotation.set(
      (rng() - 0.5) * 0.95,
      ang + (rng() - 0.5) * 1.1,
      (rng() - 0.5) * 0.65,
    );
    const sc = (species === 'sakura' ? 0.92 : 0.86) + rng() * 0.42;
    card.scale.setScalar(sc);
    // Only upper cards cast shadows for mottled ground dappled light without heavy GPU cost
    card.castShadow = i < 4;
    card.receiveShadow = true;
    high.add(card);
  }
  high.scale.setScalar(scale);

  // --- Tier 1: MEDIUM DETAIL (38–85m, zero shadows) ---
  const mid = new THREE.Group();
  const mTrunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.28, 2.5, 6), mats.treeBark);
  mTrunk.position.y = 1.25;
  mid.add(mTrunk);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const c = new THREE.Mesh(bank.cardGeo, cMat);
    c.position.set(Math.cos(a) * 0.72, 3.4 + (i % 2) * 0.45, Math.sin(a) * 0.72);
    c.rotation.set(0.22, a, 0);
    c.scale.setScalar(1.22);
    mid.add(c);
  }
  mid.scale.setScalar(scale);

  // --- Tier 2: FAR "STILL IMAGE" BILLBOARD IMPOSTOR (85m+, only 4 triangles!) ---
  const far = new THREE.Group();
  const b1 = new THREE.Mesh(bank.billboardGeo, bMat);
  const b2 = new THREE.Mesh(bank.billboardGeo, bMat);
  b2.rotation.y = Math.PI * 0.5;
  far.add(b1, b2);
  far.scale.setScalar(scale);

  const lod = new THREE.LOD();
  lod.name = `tree_${species}`;
  lod.addLevel(high, 0);
  lod.addLevel(mid, 38);
  lod.addLevel(far, 85);
  return lod;
}

interface PetalState {
  x: number;
  y: number;
  z: number;
  ox: number;
  oz: number;
  fallSpeed: number;
  swayPhase: number;
  swayAmp: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  spinX: number;
  spinY: number;
  scale: number;
}

const _dummy = new THREE.Object3D();

/**
 * Single-draw-call instanced falling cherry blossom petals & drifting leaves system.
 * Zero GC allocations inside update(dt).
 */
export class FallingPetalsSystem {
  readonly mesh: THREE.InstancedMesh;
  private petals: PetalState[] = [];
  private activeCount: number;
  private elapsed = 0;

  constructor(
    sources: ReadonlyArray<{ x: number; z: number; species: TreeSpecies }>,
    maxPetals = 260,
  ) {
    // Delicate slightly curved diamond-petal quad (1 draw call for all 260 petals)
    const geo = new THREE.PlaneGeometry(0.16, 0.11);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, maxPetals);
    this.mesh.name = 'falling_sakura_petals';
    this.mesh.frustumCulled = false;

    this.activeCount = maxPetals;
    const rng = mulberry32(4409);
    const color = new THREE.Color();

    const sakuraSpots = sources.filter((s) => s.species === 'sakura');
    const pool = sakuraSpots.length > 0 ? sakuraSpots : sources;

    const sakuraCols = [0xffb7cf, 0xffd1e0, 0xf799b8, 0xffeef4];
    const leafCols = [0xd99e32, 0xe8bc4e, 0x79a84a, 0xc77f28];

    for (let i = 0; i < maxPetals; i++) {
      const src = pool[i % pool.length] ?? { x: 0, z: 0, species: 'sakura' as TreeSpecies };
      const ox = src.x + (rng() - 0.5) * 9.5;
      const oz = src.z + (rng() - 0.5) * 9.5;
      const p: PetalState = {
        x: ox,
        y: 0.4 + rng() * 6.8,
        z: oz,
        ox,
        oz,
        fallSpeed: 0.48 + rng() * 0.55,
        swayPhase: rng() * Math.PI * 2,
        swayAmp: 0.45 + rng() * 0.85,
        rotX: rng() * Math.PI,
        rotY: rng() * Math.PI,
        rotZ: rng() * Math.PI,
        spinX: (rng() - 0.5) * 2.8,
        spinY: (rng() - 0.5) * 2.4,
        scale: 0.72 + rng() * 0.75,
      };
      this.petals.push(p);

      const isSakura = src.species === 'sakura' || i % 3 !== 0;
      const pal = isSakura ? sakuraCols : leafCols;
      color.setHex(pal[Math.floor(rng() * pal.length)]);
      this.mesh.setColorAt(i, color);
      this.writeMatrix(i, p);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  private writeMatrix(i: number, p: PetalState): void {
    _dummy.position.set(p.x, p.y, p.z);
    _dummy.rotation.set(p.rotX, p.rotY, p.rotZ);
    _dummy.scale.setScalar(p.scale);
    _dummy.updateMatrix();
    this.mesh.setMatrixAt(i, _dummy.matrix);
  }

  setActiveCount(count: number): void {
    this.activeCount = Math.max(0, Math.min(this.petals.length, count));
    this.mesh.count = this.activeCount;
  }

  update(dt: number): void {
    this.elapsed += dt;
    const t = this.elapsed;
    for (let i = 0; i < this.activeCount; i++) {
      const p = this.petals[i];
      p.y -= p.fallSpeed * dt;
      p.x += (Math.sin(t * 1.15 + p.swayPhase) * p.swayAmp + 0.32) * dt;
      p.z += Math.cos(t * 0.92 + p.swayPhase * 1.3) * p.swayAmp * 0.65 * dt;
      p.rotX += p.spinX * dt;
      p.rotY += p.spinY * dt;
      if (p.y < 0.16) {
        p.y = 5.4 + ((i * 0.37) % 2.1);
        p.x = p.ox;
        p.z = p.oz;
      }
      this.writeMatrix(i, p);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
