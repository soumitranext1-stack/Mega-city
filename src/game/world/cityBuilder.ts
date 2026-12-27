import * as THREE from 'three';
import { type ColliderAABB, WORLD_CONFIG } from '../config';
import { chunkKey, computeActiveChunks } from '../rules';
import { type CityMaterials } from '../materials';
import { buildInstancedProps } from './assetPipeline';
import {
  buildArtisanWorkshop,
  buildBench,
  buildBusShelter,
  buildFountain,
  buildLitterBin,
  buildLuxuryVilla,
  buildPergola,
  buildPlanterBox,
  buildRetailBuilding,
  buildSkyscraper,
  buildStreetlight,
  buildStreetSign,
  buildTownhouse,
  buildTrafficLight,
  buildTree,
  buildVehicle,
  buildWarehouse,
  buildWayfindingKiosk,
} from './assets';
import { BLOCK_EDGE, LANDMARKS, ROAD_HALF_WIDTH, ROAD_LINES } from './districts';

export interface CityWorld {
  root: THREE.Group;
  colliders: ColliderAABB[];
  waterPlumes: THREE.Object3D[];
  waterRipples: THREE.Mesh[];
  updateStreaming: (playerX: number, playerZ: number, radius: number) => number;
  updateLandmarkMarkers: (playerX: number, playerZ: number) => void;
  dispose: () => void;
}

/**
 * Builds the 6-district Mega City into 40m x 40m streaming chunks, using
 * instanced road markings/bollards, THREE.LOD trees, tactile curb ramps,
 * traffic signal gantries, and continuous horizon terrain so no edge void appears.
 */
export function buildMegaCity(
  mats: CityMaterials,
  maxAnisotropy: number,
): CityWorld {
  const root = new THREE.Group();
  const colliders: ColliderAABB[] = [];
  const waterPlumes: THREE.Object3D[] = [];
  const waterRipples: THREE.Mesh[] = [];
  const chunks = new Map<string, THREE.Group>();
  const proxyChunks = new Map<string, THREE.Group>();
  const localMaterials: THREE.Material[] = [];
  const localTextures: THREE.Texture[] = [];

  const accentMatCache = new Map<number, THREE.MeshBasicMaterial>();
  const getAccentMat = (hex: number): THREE.MeshBasicMaterial => {
    let m = accentMatCache.get(hex);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color: hex });
      accentMatCache.set(hex, m);
      localMaterials.push(m);
    }
    return m;
  };

  const getChunk = (x: number, z: number): THREE.Group => {
    const cx = Math.floor(x / WORLD_CONFIG.chunkSize);
    const cz = Math.floor(z / WORLD_CONFIG.chunkSize);
    const key = chunkKey(cx, cz);
    let grp = chunks.get(key);
    if (!grp) {
      grp = new THREE.Group();
      grp.name = `chunk_${key}`;
      chunks.set(key, grp);
      root.add(grp);
    }
    return grp;
  };

  const getProxyChunk = (x: number, z: number): THREE.Group => {
    const cx = Math.floor(x / WORLD_CONFIG.chunkSize);
    const cz = Math.floor(z / WORLD_CONFIG.chunkSize);
    const key = chunkKey(cx, cz);
    let grp = proxyChunks.get(key);
    if (!grp) {
      grp = new THREE.Group();
      grp.name = `proxy_${key}`;
      grp.visible = false;
      proxyChunks.set(key, grp);
      root.add(grp);
    }
    return grp;
  };

  /**
   * Registers an ultra-lightweight (~12–24 tri) "frozen stand-in" box proxy in the
   * matching chunk's proxy group. Shown automatically whenever the full detailed
   * chunk streams out so buildings never pop into thin air at long distances.
   */
  const addProxyBox = (
    x: number,
    y: number,
    z: number,
    rotY: number,
    w: number,
    h: number,
    d: number,
    bodyMat: THREE.Material,
    opts?: { accentHex?: number; hasSpire?: boolean },
  ) => {
    const grp = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), bodyMat);
    box.position.y = h * 0.5;
    grp.add(box);

    const cap = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.5, Math.min(1.4, Math.max(0.45, h * 0.04)), d + 0.5),
      opts?.accentHex !== undefined ? getAccentMat(opts.accentHex) : mats.paintedSteelDark,
    );
    cap.position.y = h + Math.min(0.7, Math.max(0.22, h * 0.02));
    grp.add(cap);

    if (opts?.hasSpire) {
      const spire = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.45, 16, 6),
        mats.paintedSteelDark,
      );
      spire.position.y = h + 8.5;
      grp.add(spire);
    }

    grp.position.set(x, y, z);
    grp.rotation.y = rotY;
    getProxyChunk(x, z).add(grp);
  };

  const addStatic = (
    obj: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    rotY = 0,
    colliderSize?: { w: number; d: number; pad?: number },
  ) => {
    obj.position.set(x, y, z);
    obj.rotation.y = rotY;
    getChunk(x, z).add(obj);
    if (colliderSize) {
      const p = colliderSize.pad ?? 0.25;
      const hw = (Math.abs(Math.sin(rotY)) < 0.707 ? colliderSize.w : colliderSize.d) * 0.5 + p;
      const hd = (Math.abs(Math.sin(rotY)) < 0.707 ? colliderSize.d : colliderSize.w) * 0.5 + p;
      colliders.push({
        minX: x - hw,
        maxX: x + hw,
        minZ: z - hd,
        maxZ: z + hd,
      });
    }
  };

  // --- 1. CONTINUOUS BASE TERRAIN & HORIZON RING (never floating in a void) ---
  const baseGround = new THREE.Mesh(new THREE.PlaneGeometry(760, 760), mats.grass);
  baseGround.rotation.x = -Math.PI * 0.5;
  baseGround.position.y = -0.06;
  baseGround.receiveShadow = true;
  root.add(baseGround);

  const coreGround = new THREE.Mesh(new THREE.PlaneGeometry(252, 252), mats.curb);
  coreGround.rotation.x = -Math.PI * 0.5;
  coreGround.position.y = -0.02;
  coreGround.receiveShadow = true;
  root.add(coreGround);

  const bay = new THREE.Mesh(new THREE.PlaneGeometry(280, 620), mats.water);
  bay.rotation.x = -Math.PI * 0.5;
  bay.position.set(275, -0.04, 0);
  root.add(bay);

  // Soft rolling coastal headland domes (no sharp triangular cones)
  const hillGeo = new THREE.SphereGeometry(92, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.52);
  const hillMat = mats.grass.clone();
  hillMat.color.setHex(0xb8c9a8);
  const hillCoords: Array<[number, number, number, number]> = [
    [-255, -185, 1.35, 0.24],
    [-275, 45, 1.55, 0.3],
    [-235, 235, 1.25, 0.22],
    [-40, -305, 1.55, 0.24],
    [135, -310, 1.4, 0.22],
    [0, 290, 1.65, 0.24],
  ];
  for (const [hx, hz, sx, sy] of hillCoords) {
    const hill = new THREE.Mesh(hillGeo, hillMat);
    hill.position.set(hx, -2, hz);
    hill.scale.set(sx, sy, sx * 0.85);
    root.add(hill);
  }

  // --- 2. ROAD NETWORK & INSTANCED MARKINGS (Dual-lane boulevards at X/Z = ±56) ---
  const roadLen = 248;
  const roadW = ROAD_HALF_WIDTH * 2;
  const dashTransforms: Array<{ x: number; y: number; z: number; rotY?: number }> = [];
  const yellowTransforms: Array<{ x: number; y: number; z: number; rotY?: number }> = [];
  const edgeTransforms: Array<{ x: number; y: number; z: number; rotY?: number }> = [];
  const manholeTransforms: Array<{ x: number; y: number; z: number; rotY?: number }> = [];
  const drainTransforms: Array<{ x: number; y: number; z: number; rotY?: number }> = [];
  const stripeTransforms: Array<{ x: number; y: number; z: number; rotY?: number; scaleX?: number; scaleZ?: number }> = [];

  for (const pos of ROAD_LINES) {
    // Both NS and EW roads share exact oriented geometry so wheel tracks & aggregate run ALONG the lane!
    const ns = new THREE.Mesh(new THREE.PlaneGeometry(roadW, roadLen), mats.asphalt);
    ns.rotation.x = -Math.PI * 0.5;
    ns.position.set(pos, 0.01, 0);
    ns.receiveShadow = true;
    root.add(ns);

    const ew = new THREE.Mesh(new THREE.PlaneGeometry(roadW, roadLen), mats.asphalt);
    ew.rotation.x = -Math.PI * 0.5;
    ew.rotation.z = Math.PI * 0.5;
    ew.position.set(0, 0.012, pos);
    ew.receiveShadow = true;
    root.add(ew);

    for (let d = -108; d <= 108; d += 12) {
      if (Math.abs(Math.abs(d) - 56) < 10) continue;
      // Double solid yellow centerline segments
      yellowTransforms.push({ x: pos - 0.16, y: 0.031, z: d, rotY: 0 });
      yellowTransforms.push({ x: pos + 0.16, y: 0.031, z: d, rotY: 0 });
      yellowTransforms.push({ x: d, y: 0.032, z: pos - 0.16, rotY: Math.PI * 0.5 });
      yellowTransforms.push({ x: d, y: 0.032, z: pos + 0.16, rotY: Math.PI * 0.5 });
      // Crisp outer shoulder white edge dashes
      for (const side of [-1, 1]) {
        edgeTransforms.push({ x: pos + side * (ROAD_HALF_WIDTH - 0.65), y: 0.03, z: d, rotY: 0 });
        edgeTransforms.push({ x: d, y: 0.031, z: pos + side * (ROAD_HALF_WIDTH - 0.65), rotY: Math.PI * 0.5 });
      }
      // Subtle dashed lane divider reference
      if (Math.abs(d) % 24 === 0) {
        manholeTransforms.push({ x: pos + 1.8, y: 0.029, z: d + 4 });
        manholeTransforms.push({ x: d - 4, y: 0.03, z: pos - 1.8 });
        drainTransforms.push({ x: pos - (ROAD_HALF_WIDTH - 0.45), y: 0.029, z: d, rotY: 0 });
        drainTransforms.push({ x: d, y: 0.03, z: pos + (ROAD_HALF_WIDTH - 0.45), rotY: Math.PI * 0.5 });
      }
    }
    // Keep subtle white dashes only near intersections for lane guidance
    for (const d of [-38, 38]) {
      dashTransforms.push({ x: pos - 3.0, y: 0.032, z: d, rotY: 0 });
      dashTransforms.push({ x: pos + 3.0, y: 0.032, z: d, rotY: 0 });
    }
  }

  // Batched double yellow centerline markings (single draw call)
  const yellowGeo = new THREE.PlaneGeometry(0.14, 12.1);
  yellowGeo.rotateX(-Math.PI * 0.5);
  root.add(buildInstancedProps(yellowGeo, mats.roadYellow, yellowTransforms, false, false));

  // Batched outer shoulder lines (single draw call)
  const edgeGeo = new THREE.PlaneGeometry(0.16, 12.1);
  edgeGeo.rotateX(-Math.PI * 0.5);
  root.add(buildInstancedProps(edgeGeo, mats.roadStripe, edgeTransforms, false, false));

  // Subtle dashed lane guides
  const dashGeo = new THREE.PlaneGeometry(0.22, 4.2);
  dashGeo.rotateX(-Math.PI * 0.5);
  root.add(buildInstancedProps(dashGeo, mats.roadStripe, dashTransforms, false, false));

  // Cast-iron manhole covers & curbside storm drain grates for street authenticity
  const manholeGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.02, 16);
  root.add(buildInstancedProps(manholeGeo, mats.paintedSteelDark, manholeTransforms, false, false));
  const drainGeo = new THREE.BoxGeometry(0.52, 0.02, 1.05);
  root.add(buildInstancedProps(drainGeo, mats.paintedSteelDark, drainTransforms, false, false));

  // Zebra crosswalk stripes + solid stop bars at all 4 central intersections (single InstancedMesh)
  const crosswalkOffsets = [-47.5, 47.5];
  for (const rx of ROAD_LINES) {
    for (const cz of crosswalkOffsets) {
      for (let s = -4.2; s <= 4.2; s += 1.4) {
        stripeTransforms.push({ x: rx + s, y: 0.034, z: cz, rotY: 0, scaleX: 1, scaleZ: 1 });
      }
      // Solid stop bars ahead of crosswalks
      const barZ = cz < 0 ? cz + 3.1 : cz - 3.1;
      stripeTransforms.push({ x: rx + 2.8, y: 0.035, z: barZ, rotY: Math.PI * 0.5, scaleX: 0.72, scaleZ: 1.55 });
    }
  }
  const zebraGeo = new THREE.PlaneGeometry(0.68, 3.2);
  zebraGeo.rotateX(-Math.PI * 0.5);
  root.add(buildInstancedProps(zebraGeo, mats.roadStripe, stripeTransforms, false, false));

  // Painted straight/turn lane directional arrows on North & South approaches
  const arrowTransforms: Array<{ x: number; y: number; z: number; rotY?: number }> = [];
  for (const rx of ROAD_LINES) {
    arrowTransforms.push({ x: rx - 2.9, y: 0.035, z: -28, rotY: 0 });
    arrowTransforms.push({ x: rx + 2.9, y: 0.035, z: 28, rotY: Math.PI });
  }
  const arrowGeo = new THREE.ConeGeometry(0.55, 1.85, 3);
  arrowGeo.rotateX(-Math.PI * 0.5);
  root.add(buildInstancedProps(arrowGeo, mats.roadStripe, arrowTransforms, false, false));

  // --- 3. ELEVATED SIDEWALKS, GRANITE CURBS & TACTILE RAMPS (Y = 0.12) ---
  const swH = WORLD_CONFIG.sidewalkHeight;
  const centralPad = new THREE.Mesh(
    new THREE.BoxGeometry(BLOCK_EDGE * 2, swH, BLOCK_EDGE * 2),
    mats.sidewalk,
  );
  centralPad.position.set(0, swH * 0.5, 0);
  centralPad.receiveShadow = true;
  root.add(centralPad);

  // Granite curb frame around central Civic Plaza perimeter
  const curbThick = 0.42;
  for (const sz of [-1, 1]) {
    const edgeNS = new THREE.Mesh(
      new THREE.BoxGeometry(BLOCK_EDGE * 2 + curbThick, swH + 0.04, curbThick),
      mats.granite,
    );
    edgeNS.position.set(0, (swH + 0.04) * 0.5, sz * (BLOCK_EDGE + curbThick * 0.25));
    edgeNS.receiveShadow = true;
    root.add(edgeNS);

    const edgeEW = new THREE.Mesh(
      new THREE.BoxGeometry(curbThick, swH + 0.04, BLOCK_EDGE * 2 + curbThick),
      mats.granite,
    );
    edgeEW.position.set(sz * (BLOCK_EDGE + curbThick * 0.25), (swH + 0.04) * 0.5, 0);
    edgeEW.receiveShadow = true;
    root.add(edgeEW);
  }

  // Tactile yellow ADA curb ramps at the 4 Civic Plaza corners
  const tactileGeo = new THREE.PlaneGeometry(2.2, 0.85);
  tactileGeo.rotateX(-Math.PI * 0.5);
  const tactileSpots = [
    { x: -45.2, y: swH + 0.025, z: -43.5, rotY: Math.PI * 0.5 },
    { x: 45.2, y: swH + 0.025, z: -43.5, rotY: Math.PI * 0.5 },
    { x: -45.2, y: swH + 0.025, z: 43.5, rotY: Math.PI * 0.5 },
    { x: 45.2, y: swH + 0.025, z: 43.5, rotY: Math.PI * 0.5 },
    { x: 0, y: swH + 0.025, z: -45.2, rotY: 0 },
    { x: 0, y: swH + 0.025, z: 45.2, rotY: 0 },
  ];
  root.add(buildInstancedProps(tactileGeo, mats.tactileYellow, tactileSpots, false, true));

  // Corner block sidewalk pads outside ring road
  const outerPadCenters: Array<[number, number, number, number]> = [
    [-92, -92, 60, 60],
    [0, -92, 96, 60],
    [92, -92, 60, 60],
    [92, 0, 60, 96],
    [92, 92, 60, 60],
    [0, 92, 96, 60],
    [-92, 0, 60, 96],
    [-92, 92, 60, 60],
  ];
  for (const [cx, cz, pw, pd] of outerPadCenters) {
    const pad = new THREE.Mesh(new THREE.BoxGeometry(pw, swH, pd), mats.sidewalk);
    pad.position.set(cx, swH * 0.5, cz);
    pad.receiveShadow = true;
    root.add(pad);
  }

  // --- 4. CIVIC PLAZA SHOWCASE (Lawn beds, Pergolas, Granite Rings, Planters, Kiosk) ---
  const lawnPatches: Array<[number, number, number, number]> = [
    [17, -23, 18, 15],
    [17, 22, 18, 14],
    [-17, -23, 18, 15],
    [-17, 30, 14, 10],
  ];
  for (const [lx, lz, lw, ld] of lawnPatches) {
    const curbFrame = new THREE.Mesh(
      new THREE.BoxGeometry(lw + 0.9, 0.34, ld + 0.9),
      mats.granite,
    );
    curbFrame.position.set(lx, swH + 0.17, lz);
    curbFrame.castShadow = false;
    curbFrame.receiveShadow = true;
    getChunk(lx, lz).add(curbFrame);

    const lawn = new THREE.Mesh(new THREE.BoxGeometry(lw, 0.1, ld), mats.grass);
    lawn.position.set(lx, swH + 0.32, lz);
    lawn.receiveShadow = true;
    getChunk(lx, lz).add(lawn);
  }

  // Decorative dark granite plaza medallion rings around Founder's Fountain
  const innerPlazaRing = new THREE.Mesh(new THREE.RingGeometry(8.2, 11.4, 40), mats.granite);
  innerPlazaRing.rotation.x = -Math.PI * 0.5;
  innerPlazaRing.position.set(0, swH + 0.018, 0);
  innerPlazaRing.receiveShadow = true;
  root.add(innerPlazaRing);

  const outerPlazaBand = new THREE.Mesh(new THREE.RingGeometry(13.6, 14.35, 44), mats.paintedSteelDark);
  outerPlazaBand.rotation.x = -Math.PI * 0.5;
  outerPlazaBand.position.set(0, swH + 0.02, 0);
  root.add(outerPlazaBand);

  // Cardinal promenade runners with clean dressed sandstone ashlar flags (no tie-rod dots!)
  const runnerMatNS = mats.promenade.clone();
  const nsTexMap = runnerMatNS.map?.clone();
  const nsTexNorm = runnerMatNS.normalMap?.clone();
  const nsTexAO = runnerMatNS.aoMap?.clone();
  if (nsTexMap) {
    nsTexMap.repeat.set(2, 26);
    nsTexMap.needsUpdate = true;
    runnerMatNS.map = nsTexMap;
  }
  if (nsTexNorm) {
    nsTexNorm.repeat.set(2, 26);
    nsTexNorm.needsUpdate = true;
    runnerMatNS.normalMap = nsTexNorm;
  }
  if (nsTexAO) {
    nsTexAO.repeat.set(2, 26);
    nsTexAO.needsUpdate = true;
    runnerMatNS.aoMap = nsTexAO;
  }

  const runnerMatEW = mats.promenade.clone();
  const ewTexMap = runnerMatEW.map?.clone();
  const ewTexNorm = runnerMatEW.normalMap?.clone();
  const ewTexAO = runnerMatEW.aoMap?.clone();
  if (ewTexMap) {
    ewTexMap.repeat.set(26, 2);
    ewTexMap.needsUpdate = true;
    runnerMatEW.map = ewTexMap;
  }
  if (ewTexNorm) {
    ewTexNorm.repeat.set(26, 2);
    ewTexNorm.needsUpdate = true;
    runnerMatEW.normalMap = ewTexNorm;
  }
  if (ewTexAO) {
    ewTexAO.repeat.set(26, 2);
    ewTexAO.needsUpdate = true;
    runnerMatEW.aoMap = ewTexAO;
  }

  const nsRunner = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 90), runnerMatNS);
  nsRunner.rotation.x = -Math.PI * 0.5;
  nsRunner.position.set(0, swH + 0.014, 0);
  nsRunner.receiveShadow = true;
  root.add(nsRunner);

  const ewRunner = new THREE.Mesh(new THREE.PlaneGeometry(90, 5.2), runnerMatEW);
  ewRunner.rotation.x = -Math.PI * 0.5;
  ewRunner.position.set(0, swH + 0.014, 0);
  ewRunner.receiveShadow = true;
  root.add(ewRunner);

  // Stepping stone path leading from central promenade to Master Craftsman Workshop
  const inlayGeo = new THREE.PlaneGeometry(1.6, 1.0);
  inlayGeo.rotateX(-Math.PI * 0.5);
  const inlaySpots: Array<{ x: number; y: number; z: number }> = [];
  for (let z = 14; z <= 36; z += 4.2) {
    inlaySpots.push({ x: -1.65, y: swH + 0.022, z });
    inlaySpots.push({ x: 1.65, y: swH + 0.022, z });
  }
  for (let x = -18; x <= -6; x += 2.6) {
    inlaySpots.push({ x, y: swH + 0.022, z: 10.5 });
  }
  root.add(buildInstancedProps(inlayGeo, mats.granite, inlaySpots, false, true));

  // Instanced steel bollards along North & South plaza edges (single draw call)
  const bollardGeo = new THREE.CylinderGeometry(0.11, 0.135, 0.88, 10);
  const bollardSpots: Array<{ x: number; y: number; z: number }> = [];
  for (let bx = -42; bx <= 42; bx += 6) {
    if (Math.abs(bx) < 6) continue;
    bollardSpots.push({ x: bx, y: swH + 0.44, z: -45.1 });
    bollardSpots.push({ x: bx, y: swH + 0.44, z: 45.1 });
  }
  root.add(buildInstancedProps(bollardGeo, mats.paintedSteelDark, bollardSpots, true, true));

  // Two civic timber pergolas flanking the plaza walkways
  addStatic(buildPergola(mats), -16.5, swH + 0.34, -22.5, 0, { w: 7.4, d: 4.2, pad: 0.1 });
  addStatic(buildPergola(mats), 16.5, swH + 0.34, -22.5, 0, { w: 7.4, d: 4.2, pad: 0.1 });

  // Sculpted granite planter boxes with gold/lavender flower beds framing spawn promenade
  addStatic(buildPlanterBox(mats, { width: 3.2, depth: 1.3, flower: 'gold' }), -6.2, swH, 23, 0, { w: 3.2, d: 1.3 });
  addStatic(buildPlanterBox(mats, { width: 3.2, depth: 1.3, flower: 'lavender' }), 6.2, swH, 23, 0, { w: 3.2, d: 1.3 });
  addStatic(buildPlanterBox(mats, { width: 3.0, depth: 1.25, flower: 'lavender' }), -6.2, swH, -15, 0, { w: 3.0, d: 1.25 });
  addStatic(buildPlanterBox(mats, { width: 3.0, depth: 1.25, flower: 'gold' }), 6.2, swH, -15, 0, { w: 3.0, d: 1.25 });

  // Civic Wayfinding Map Kiosk beside South-East plaza approach
  addStatic(buildWayfindingKiosk(mats, maxAnisotropy), 6.2, swH, 32, -0.35, { w: 1.6, d: 0.6 });

  // Outdoor patio tables with parasols beside Cafe Verde
  for (const [tx, tz] of [
    [22.5, 19.5],
    [22.5, 24.5],
  ] as const) {
    const tableGrp = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.08, 10), mats.paintedSteelDark);
    base.position.y = 0.04;
    tableGrp.add(base);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.35, 8), mats.paintedSteelDark);
    pole.position.y = 1.18;
    tableGrp.add(pole);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.06, 14), mats.wood);
    top.position.y = 0.76;
    top.castShadow = true;
    tableGrp.add(top);
    const canopy = new THREE.Mesh(new THREE.ConeGeometry(1.55, 0.48, 8), mats.stuccoLight);
    canopy.position.y = 2.48;
    canopy.castShadow = true;
    tableGrp.add(canopy);
    addStatic(tableGrp, tx, swH, tz, 0, { w: 1.5, d: 1.5, pad: 0.1 });
  }

  // Grand Multi-Tier Founder's Fountain + ultra-light distant stand-in
  const fountain = buildFountain(mats);
  fountain.traverse((o) => {
    if (o.userData.isWaterPlume) waterPlumes.push(o);
    if (o.userData.isWaterRipple && o instanceof THREE.Mesh) waterRipples.push(o);
  });
  addStatic(fountain, 0, swH, 0, 0, { w: 13.6, d: 13.6, pad: 0.35 });
  {
    const fProxy = new THREE.Group();
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 7.1, 1.0, 12), mats.granite);
    basin.position.y = 0.5;
    fProxy.add(basin);
    const pool = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 6.2, 0.2, 12), mats.water);
    pool.position.y = 0.95;
    fProxy.add(pool);
    const spout = new THREE.Mesh(new THREE.ConeGeometry(1.4, 4.6, 8), mats.stuccoLight);
    spout.position.y = 2.6;
    fProxy.add(spout);
    fProxy.position.set(0, swH, 0);
    getProxyChunk(0, 0).add(fProxy);
  }

  // Circular plaza benches facing Founder's Fountain + litter bins
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const bx = Math.sin(ang) * 10.2;
    const bz = Math.cos(ang) * 10.2;
    addStatic(buildBench(mats), bx, swH, bz, ang + Math.PI, { w: 1.9, d: 0.65, pad: 0.2 });
    if (i % 2 === 0) {
      const lx = Math.sin(ang + 0.16) * 10.9;
      const lz = Math.cos(ang + 0.16) * 10.9;
      addStatic(buildLitterBin(mats), lx, swH, lz, 0, { w: 0.5, d: 0.5, pad: 0.05 });
    }
  }

  // --- 5. SIGNATURE ARTISAN WORKSHOP HQ & CAFE VERDE ---
  const workshop = buildArtisanWorkshop(mats, maxAnisotropy);
  addStatic(workshop, -27, swH, 10, 0, { w: 15.6, d: 12.0, pad: 0.35 });
  addProxyBox(-27, swH, 10, 0, 15.6, 7.6, 12.0, mats.brick, { accentHex: 0xc9742a });

  const cafe = buildRetailBuilding(mats, {
    width: 11.5,
    depth: 9.5,
    floors: 1,
    title: 'CAFE VERDE',
    subtitle: 'Coffee & Bakery',
    awningHex: 0x2f6a4b,
    facadeType: 'stucco',
    maxAnisotropy,
  });
  addStatic(cafe, 31, swH, 22, -Math.PI * 0.5, { w: 11.5, d: 9.5, pad: 0.35 });
  addProxyBox(31, swH, 22, -Math.PI * 0.5, 11.5, 5.2, 9.5, mats.stuccoLight, { accentHex: 0x2f6a4b });

  // --- 6. DOWNTOWN FINANCIAL DISTRICT (Cool, Warm & Bronze Glass Skyscrapers) ---
  addStatic(
    buildSkyscraper(mats, {
      width: 22,
      depth: 18,
      height: 68,
      warm: false,
      hasSpire: true,
      signLabel: 'MERIDIAN',
      maxAnisotropy,
    }),
    0,
    swH,
    -82,
    0,
    { w: 24.4, d: 20.4, pad: 0.3 },
  );
  addProxyBox(0, swH, -82, 0, 22, 68, 18, mats.glassTowerCool, { hasSpire: true });

  addStatic(
    buildSkyscraper(mats, {
      width: 18,
      depth: 18,
      height: 54,
      bronze: true,
      hasHelipad: true,
      signLabel: 'APEX',
      maxAnisotropy,
    }),
    -30,
    swH,
    -84,
    0,
    { w: 20.4, d: 20.4, pad: 0.3 },
  );
  addProxyBox(-30, swH, -84, 0, 18, 54, 18, mats.glassTowerBronze);

  addStatic(
    buildSkyscraper(mats, { width: 17, depth: 17, height: 48, warm: true }),
    30,
    swH,
    -84,
    0,
    { w: 19.4, d: 19.4, pad: 0.3 },
  );
  addProxyBox(30, swH, -84, 0, 17, 48, 17, mats.glassTowerWarm);

  addStatic(
    buildSkyscraper(mats, { width: 20, depth: 20, height: 42, bronze: true }),
    -82,
    swH,
    -84,
    0,
    { w: 22.4, d: 22.4, pad: 0.3 },
  );
  addProxyBox(-82, swH, -84, 0, 20, 42, 20, mats.glassTowerBronze);

  // --- 7. COMMERCIAL SHOPPING ARCADE (East across avenue) ---
  addStatic(
    buildRetailBuilding(mats, {
      width: 14,
      depth: 11,
      floors: 2,
      title: 'OAK & LOOM',
      subtitle: 'Furniture Gallery',
      awningHex: 0x1f6f7e,
      facadeType: 'sand',
      maxAnisotropy,
    }),
    82,
    swH,
    -18,
    -Math.PI * 0.5,
    { w: 14, d: 11, pad: 0.35 },
  );
  addProxyBox(82, swH, -18, -Math.PI * 0.5, 14, 9.2, 11, mats.stuccoSand, { accentHex: 0x1f6f7e });

  addStatic(
    buildRetailBuilding(mats, {
      width: 15,
      depth: 11,
      floors: 3,
      title: 'HARBOR ARCADE',
      subtitle: 'Design & Living',
      awningHex: 0xb64b3a,
      facadeType: 'brick',
      maxAnisotropy,
    }),
    82,
    swH,
    0,
    -Math.PI * 0.5,
    { w: 15, d: 11, pad: 0.35 },
  );
  addProxyBox(82, swH, 0, -Math.PI * 0.5, 15, 12.6, 11, mats.brick, { accentHex: 0xb64b3a });

  addStatic(
    buildRetailBuilding(mats, {
      width: 13.5,
      depth: 11,
      floors: 2,
      title: 'STUDIO NORD',
      subtitle: 'Homeware & Lighting',
      awningHex: 0x354b63,
      facadeType: 'stucco',
      maxAnisotropy,
    }),
    82,
    swH,
    18,
    -Math.PI * 0.5,
    { w: 13.5, d: 11, pad: 0.35 },
  );
  addProxyBox(82, swH, 18, -Math.PI * 0.5, 13.5, 9.2, 11, mats.stuccoLight, { accentHex: 0x354b63 });
  addStatic(buildBusShelter(mats), 65.5, swH, -6, -Math.PI * 0.5, { w: 4.6, d: 1.9, pad: 0.15 });

  // --- 8. INDUSTRIAL MANUFACTURING & TIMBER DEPOT ---
  addStatic(buildWarehouse(mats), -84, swH, 10, Math.PI * 0.5, { w: 20, d: 14, pad: 0.4 });
  addProxyBox(-84, swH, 10, Math.PI * 0.5, 20, 9.2, 14, mats.concrete);
  addStatic(buildWarehouse(mats), -84, swH, -24, Math.PI * 0.5, { w: 20, d: 14, pad: 0.4 });
  addProxyBox(-84, swH, -24, Math.PI * 0.5, 20, 9.2, 14, mats.concrete);
  addStatic(
    buildRetailBuilding(mats, {
      width: 14,
      depth: 11,
      floors: 1,
      title: 'STEEL & TIMBER',
      subtitle: 'Supply Co.',
      awningHex: 0xc9742a,
      facadeType: 'brick',
      maxAnisotropy,
    }),
    -82,
    swH,
    82,
    Math.PI * 0.5,
    { w: 14, d: 11, pad: 0.35 },
  );
  addProxyBox(-82, swH, 82, Math.PI * 0.5, 14, 5.4, 11, mats.brick, { accentHex: 0xc9742a });

  // --- 9. RESIDENTIAL NEIGHBOURHOOD ---
  const townCoords: Array<[number, number, number, 'brick' | 'stucco' | 'sand']> = [
    [78, 78, 0, 'brick'],
    [94, 78, 0, 'stucco'],
    [78, 96, Math.PI, 'sand'],
    [94, 96, Math.PI, 'brick'],
    [-20, 82, Math.PI, 'stucco'],
    [-4, 82, Math.PI, 'brick'],
    [12, 82, Math.PI, 'sand'],
    [28, 82, Math.PI, 'stucco'],
  ];
  for (const [tx, tz, rot, variant] of townCoords) {
    addStatic(
      buildTownhouse(mats, { width: 11, depth: 9.5, floors: 3, variant }),
      tx,
      swH,
      tz,
      rot,
      { w: 11, d: 9.5, pad: 0.35 },
    );
    const townMat =
      variant === 'brick' ? mats.brick : variant === 'sand' ? mats.stuccoSand : mats.stuccoLight;
    addProxyBox(tx, swH, tz, rot, 11, 10.6, 9.5, townMat);
  }

  // --- 10. LUXURY TERRACE DISTRICT ---
  addStatic(buildLuxuryVilla(mats), 82, swH, -82, 0, { w: 18, d: 15, pad: 0.35 });
  addProxyBox(82, swH, -82, 0, 18, 7.6, 15, mats.stuccoLight, { accentHex: 0xc5a25d });
  addStatic(buildLuxuryVilla(mats), 104, swH, -82, -Math.PI * 0.5, { w: 18, d: 15, pad: 0.35 });
  addProxyBox(104, swH, -82, -Math.PI * 0.5, 18, 7.6, 15, mats.stuccoLight, { accentHex: 0xc5a25d });

  // --- 11. PARKED BAY VEHICLES (seated flush on sidewalk elevation swH so tires never sink) ---
  const parkedConfigs: Array<[number, number, number, 'sedan' | 'suv' | 'van', number]> = [
    [-19, 22.4, Math.PI * 0.5, 'van', 0xdce0e5],
    [40, 2, 0, 'sedan', 0x355c7d],
    [40, -14, Math.PI, 'suv', 0x7b3e3e],
    [68, 22, 0, 'sedan', 0x2d4a43],
    [68, -28, Math.PI, 'van', 0xc9742a],
  ];
  for (const [vx, vz, rot, type, color] of parkedConfigs) {
    const { group, halfW, halfL } = buildVehicle(mats, type, color);
    addStatic(group, vx, swH, vz, rot, { w: halfW * 2, d: halfL * 2, pad: 0.1 });
  }

  // --- 12. INTERSECTION TRAFFIC LIGHT GANTRIES & STREET SIGNS ---
  addStatic(buildTrafficLight(mats), -45.4, swH, -45.4, Math.PI, { w: 0.6, d: 0.6 });
  addStatic(buildTrafficLight(mats), 45.4, swH, -45.4, 0, { w: 0.6, d: 0.6 });
  addStatic(buildTrafficLight(mats), -45.4, swH, 45.4, Math.PI, { w: 0.6, d: 0.6 });
  addStatic(buildTrafficLight(mats), 45.4, swH, 45.4, 0, { w: 0.6, d: 0.6 });

  addStatic(buildStreetSign(mats, 'PLAZA AVE', maxAnisotropy, 'street'), -44.2, swH, -44.2, 0);
  addStatic(buildStreetSign(mats, 'MARKET ST', maxAnisotropy, 'street'), 44.2, swH, 44.2, -Math.PI * 0.5);
  addStatic(buildStreetSign(mats, 'STOP', maxAnisotropy, 'stop'), -44.5, swH, 43.0, 0);
  addStatic(buildStreetSign(mats, 'STOP', maxAnisotropy, 'stop'), 44.5, swH, -43.0, Math.PI);

  // --- 13. STREETLIGHTS & BRANCHING THREE.LOD TREES ---
  const lampPositions: Array<[number, number, number]> = [
    [-46.5, -34, 0],
    [-46.5, 0, 0],
    [-46.5, 34, 0],
    [46.5, -34, Math.PI],
    [46.5, 0, Math.PI],
    [46.5, 34, Math.PI],
    [-32, -46.5, -Math.PI * 0.5],
    [0, -46.5, -Math.PI * 0.5],
    [32, -46.5, -Math.PI * 0.5],
    [-32, 46.5, Math.PI * 0.5],
    [0, 46.5, Math.PI * 0.5],
    [32, 46.5, Math.PI * 0.5],
  ];
  for (const [lx, lz, rot] of lampPositions) {
    addStatic(buildStreetlight(mats), lx, swH, lz, rot);
  }

  const treeSpots: Array<[number, number, number, number]> = [
    [22, -26, 1.15, 0x89aa70],
    [11, -18, 0.92, 0x98b97c],
    [22, -16, 1.05, 0x7a9c64],
    [-22, -26, 1.12, 0x8eae75],
    [-11, -18, 0.95, 0x7f9f69],
    [18, 22, 1.18, 0x88aa6e],
    [14, 30, 0.94, 0x9abd80],
    [-16, 32, 1.02, 0x85a76d],
    [42, -32, 1.08, 0x84a56c],
    [42, 32, 0.96, 0x94b578],
    [-42, -30, 1.04, 0x7d9e66],
    [68, 60, 1.1, 0x8caf73],
    [68, -60, 1.05, 0x82a36b],
    [-14, -68, 1.12, 0x88a970],
    [14, -68, 1.0, 0x95b67a],
    [28, 64, 1.06, 0x83a46c],
    [-28, 64, 0.98, 0x8eb075],
  ];
  for (const [tx, tz, sc, tint] of treeSpots) {
    addStatic(buildTree(mats, sc, tint), tx, swH, tz, (tx * tz) % Math.PI);
  }

  for (let p = -100; p <= 100; p += 28) {
    addStatic(buildTree(mats, 1.25, 0x82a36a), -114, 0, p, p * 0.1);
    addStatic(buildTree(mats, 1.2, 0x8cac73), p, 0, 114, p * 0.2);
  }

  // Distant decorative backdrop towers with stepped crowns & cornice lips for seamless skyline depth
  const bgSpecs: Array<[number, number, number, number, number, number]> = [
    [-125, -135, 22, 74, 22, 0],
    [-65, -148, 24, 62, 20, 1],
    [5, -155, 28, 92, 22, 2],
    [62, -145, 20, 52, 20, 0],
    [-145, -75, 22, 46, 24, 2],
    [115, -142, 20, 58, 20, 1],
  ];
  for (const [bx, bz, bw, bh, bd, matIdx] of bgSpecs) {
    const towerMat =
      matIdx === 2 ? mats.glassTowerBronze : matIdx === 1 ? mats.glassTowerWarm : mats.glassTowerCool;
    const tGrp = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), towerMat);
    shaft.position.y = bh * 0.5;
    tGrp.add(shaft);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.9, 1.4, bd + 0.9), mats.paintedSteelDark);
    cap.position.y = bh + 0.7;
    tGrp.add(cap);
    const crown = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.72, bh * 0.14, bd * 0.72), towerMat);
    crown.position.y = bh + 1.4 + bh * 0.07;
    tGrp.add(crown);
    tGrp.position.set(bx, 0, bz);
    root.add(tGrp);
  }

  // --- 14. DISTANT LANDMARK LOCATOR MARKERS (fade in cleanly beyond 26m so places are easy to spot) ---
  const MARKER_LABELS: Record<string, { label: string; y: number }> = {
    artisan_workshop: { label: 'WORKSHOP HQ', y: 8.2 },
    founders_fountain: { label: 'CIVIC PLAZA', y: 6.8 },
    meridian_tower: { label: 'MERIDIAN TOWER', y: 12.2 },
    harbor_arcade: { label: 'HARBOR ARCADE', y: 9.5 },
    alder_residences: { label: 'ALDER STREET', y: 9.0 },
    crestview_villa: { label: 'CRESTVIEW', y: 7.4 },
    timber_depot: { label: 'TIMBER DEPOT', y: 8.2 },
  };
  const landmarkSprites: Array<{ sprite: THREE.Sprite; x: number; z: number; mat: THREE.SpriteMaterial }> = [];

  for (const lm of LANDMARKS) {
    const info = MARKER_LABELS[lm.id];
    if (!info) continue;
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 84;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      // Crisp floating dark slate tag with subtle accent bar
      ctx.fillStyle = 'rgba(16, 24, 36, 0.84)';
      ctx.fillRect(10, 4, 300, 56);
      ctx.strokeStyle = 'rgba(255,255,255,0.24)';
      ctx.lineWidth = 2;
      ctx.strokeRect(10, 4, 300, 56);
      ctx.fillStyle = lm.accentHex;
      ctx.fillRect(10, 4, 12, 56);

      // Small downward pointer triangle so marker pins clearly to its building
      ctx.fillStyle = lm.accentHex;
      ctx.beginPath();
      ctx.moveTo(150, 60);
      ctx.lineTo(170, 60);
      ctx.lineTo(160, 78);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#F6F3ED';
      ctx.font = 'bold 25px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(info.label, 166, 33);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    localTextures.push(tex);
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: false,
    });
    localMaterials.push(mat);
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(lm.x, info.y, lm.z);
    sprite.scale.set(10, 10 * (84 / 320), 1);
    sprite.renderOrder = 10;
    sprite.visible = false;
    root.add(sprite);
    landmarkSprites.push({ sprite, x: lm.x, z: lm.z, mat });
  }

  let lastKey = '';
  let lastRadius = -1;
  let lastVisibleCount = 0;
  const updateStreaming = (playerX: number, playerZ: number, radius: number): number => {
    const cx = Math.floor(playerX / WORLD_CONFIG.chunkSize);
    const cz = Math.floor(playerZ / WORLD_CONFIG.chunkSize);
    const k = `${cx},${cz}`;
    if (k === lastKey && radius === lastRadius) {
      return lastVisibleCount;
    }
    lastKey = k;
    lastRadius = radius;
    const active = computeActiveChunks(
      playerX,
      playerZ,
      WORLD_CONFIG.chunkSize,
      radius,
      chunks.keys(),
    );
    let visibleCount = 0;
    chunks.forEach((grp, key) => {
      const show = active.has(key);
      grp.visible = show;
      const proxy = proxyChunks.get(key);
      if (proxy) proxy.visible = !show;
      if (show) visibleCount++;
    });
    // Ensure any proxy-only chunk stays visible as a frozen stand-in
    proxyChunks.forEach((proxy, key) => {
      if (!chunks.has(key)) proxy.visible = true;
    });
    lastVisibleCount = visibleCount;
    return visibleCount;
  };

  const updateLandmarkMarkers = (playerX: number, playerZ: number): void => {
    for (let i = 0; i < landmarkSprites.length; i++) {
      const item = landmarkSprites[i];
      const dist = Math.hypot(item.x - playerX, item.z - playerZ);
      if (dist < 26) {
        item.sprite.visible = false;
        continue;
      }
      const alpha = Math.min(0.82, (dist - 26) / 28);
      item.mat.opacity = alpha;
      const w = Math.max(6.4, Math.min(14.5, dist * 0.095));
      item.sprite.scale.set(w, w * (84 / 320), 1);
      item.sprite.visible = true;
    }
  };

  updateStreaming(0, 27, 3);
  updateLandmarkMarkers(0, 27);

  return {
    root,
    colliders,
    waterPlumes,
    waterRipples,
    updateStreaming,
    updateLandmarkMarkers,
    dispose: () => {
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
          obj.geometry.dispose();
          if (obj.userData.isWaterRipple && obj.material instanceof THREE.Material) {
            obj.material.dispose();
          }
        }
      });
      for (const m of localMaterials) m.dispose();
      for (const t of localTextures) t.dispose();
      hillMat.dispose();
      nsTexMap?.dispose();
      nsTexNorm?.dispose();
      nsTexAO?.dispose();
      runnerMatNS.dispose();
      ewTexMap?.dispose();
      ewTexNorm?.dispose();
      ewTexAO?.dispose();
      runnerMatEW.dispose();
    },
  };
}
