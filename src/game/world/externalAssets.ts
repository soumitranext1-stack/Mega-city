import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { type CityMaterials } from '../materials';

const BASE = import.meta.env.BASE_URL;

export type PropModelId =
  | 'street_lamp_01'
  | 'painted_wooden_bench'
  | 'planter_box_01'
  | 'utility_box_01'
  | 'concrete_road_barrier'
  | 'fire_hydrant'
  | 'metal_trash_can'
  | 'bench_vice_01'
  | 'tool_cart'
  | 'metal_toolbox'
  | 'ferrari';

export interface ExternalAssetPack {
  models: Partial<Record<PropModelId, THREE.Group>>;
  envRT: THREE.WebGLRenderTarget | null;
  dispose: () => void;
}

export interface PropPlacement {
  id: PropModelId;
  x: number;
  y: number;
  z: number;
  rotY: number;
  targetHeight?: number;
  scale?: number;
  paintHex?: number;
  collider?: { w: number; d: number; pad?: number };
}

/**
 * Normalizes a loaded GLTF scene so its bottom-center sits flush at (0, 0, 0)
 * and configures shadows / PBR material settings cleanly.
 */
function normalizeTemplate(
  scene: THREE.Group,
  id: PropModelId,
  maxAnisotropy: number,
  isSoftwareGl: boolean,
): THREE.Group {
  const wrap = new THREE.Group();
  wrap.name = `tpl_${id}`;

  scene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = !isSoftwareGl;
    obj.receiveShadow = true;

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (mat instanceof THREE.MeshStandardMaterial) {
        if (mat.map) {
          mat.map.colorSpace = THREE.SRGBColorSpace;
          mat.map.anisotropy = Math.max(1, maxAnisotropy);
        }
        if (mat.normalMap) mat.normalMap.anisotropy = Math.max(1, maxAnisotropy);
        if (mat.roughnessMap) mat.roughnessMap.anisotropy = Math.max(1, maxAnisotropy);
        if (mat.metalnessMap) mat.metalnessMap.anisotropy = Math.max(1, maxAnisotropy);
        // Ensure matte materials respond naturally under HDRI
        if (id === 'ferrari') {
          if (mat.name === 'body') {
            mat.color.setHex(0xb82222);
            mat.metalness = 0.85;
            mat.roughness = 0.18;
            mat.envMapIntensity = 1.45;
          } else if (mat.name === 'glass') {
            mat.transparent = true;
            mat.opacity = 0.42;
            mat.roughness = 0.08;
            mat.metalness = 0.25;
            mat.envMapIntensity = 1.5;
          }
        }
      }
    }
  });

  // For Ferrari GLB, rotate only if needed (Three.js Ferrari faces -Z by default)
  wrap.add(scene);
  wrap.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  if (!box.isEmpty()) {
    const center = new THREE.Vector3();
    box.getCenter(center);
    scene.position.x -= center.x;
    scene.position.z -= center.z;
    scene.position.y -= box.min.y;
  }

  return wrap;
}

/** Clones a normalized prop template, optionally scaling to a target real-world height. */
export function instantiateProp(
  pack: ExternalAssetPack,
  placement: PropPlacement,
): THREE.Group | null {
  const tpl = pack.models[placement.id];
  if (!tpl) return null;

  const instance = tpl.clone(true);
  instance.name = `ext_${placement.id}`;

  if (placement.paintHex !== undefined) {
    instance.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mat = obj.material;
      if (mat instanceof THREE.MeshStandardMaterial && mat.name === 'body') {
        const cloned = mat.clone();
        cloned.color.setHex(placement.paintHex!);
        obj.material = cloned;
      }
    });
  }

  if (placement.targetHeight !== undefined) {
    const box = new THREE.Box3().setFromObject(instance);
    const size = new THREE.Vector3();
    box.getSize(size);
    if (size.y > 1e-4) {
      const s = placement.targetHeight / size.y;
      instance.scale.setScalar(s);
    }
  } else if (placement.scale !== undefined) {
    instance.scale.setScalar(placement.scale);
  }

  instance.position.set(placement.x, placement.y, placement.z);
  instance.rotation.y = placement.rotY;
  return instance;
}

/**
 * Upgrades the city's procedural materials in-place with real 1K Poly Haven CC0 PBR
 * textures (diffuse, normal, roughness, AO). Returns a dispose callback for loaded textures.
 */
export async function applyRealPbrTextures(
  mats: CityMaterials,
  maxAnisotropy: number,
): Promise<() => void> {
  const loader = new THREE.TextureLoader();
  const loaded: THREE.Texture[] = [];

  const loadTex = async (
    relPath: string,
    isColor: boolean,
    rx: number,
    ry: number,
  ): Promise<THREE.Texture | null> => {
    try {
      const tex = await loader.loadAsync(`${BASE}assets/textures/${relPath}`);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(rx, ry);
      tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.anisotropy = Math.max(1, maxAnisotropy);
      tex.channel = 0;
      tex.needsUpdate = true;
      loaded.push(tex);
      return tex;
    } catch {
      return null;
    }
  };

  const jobs = [
    // Asphalt road (longitudinal boulevard tiling)
    (async () => {
      const [diff, nor, rough] = await Promise.all([
        loadTex('asphalt_02/diff.jpg', true, 2, 34),
        loadTex('asphalt_02/nor.jpg', false, 2, 34),
        loadTex('asphalt_02/rough.jpg', false, 2, 34),
      ]);
      if (diff) mats.asphalt.map = diff;
      if (nor) {
        mats.asphalt.normalMap = nor;
        mats.asphalt.normalScale.set(1.2, 1.2);
      }
      if (rough) {
        mats.asphalt.roughnessMap = rough;
        mats.asphalt.roughness = 0.96;
      }
      mats.asphalt.color.setHex(0xc8cbd0);
      mats.asphalt.needsUpdate = true;
    })(),

    // Sidewalk stone paving
    (async () => {
      const [diff, nor, rough, ao] = await Promise.all([
        loadTex('precast_stone_paving/diff.jpg', true, 26, 26),
        loadTex('precast_stone_paving/nor.jpg', false, 26, 26),
        loadTex('precast_stone_paving/rough.jpg', false, 26, 26),
        loadTex('precast_stone_paving/ao.jpg', false, 26, 26),
      ]);
      if (diff) mats.sidewalk.map = diff;
      if (nor) {
        mats.sidewalk.normalMap = nor;
        mats.sidewalk.normalScale.set(1.1, 1.1);
      }
      if (rough) {
        mats.sidewalk.roughnessMap = rough;
        mats.sidewalk.roughness = 0.94;
      }
      if (ao) {
        mats.sidewalk.aoMap = ao;
        mats.sidewalk.aoMapIntensity = 0.65;
      }
      mats.sidewalk.color.setHex(0xe8e2d8);
      mats.sidewalk.needsUpdate = true;
    })(),

    // Masonry brick facades (workshop, retail, townhouses)
    (async () => {
      const [diff, nor, rough, ao] = await Promise.all([
        loadTex('brick_wall_001/diff.jpg', true, 2, 2),
        loadTex('brick_wall_001/nor.jpg', false, 2, 2),
        loadTex('brick_wall_001/rough.jpg', false, 2, 2),
        loadTex('brick_wall_001/ao.jpg', false, 2, 2),
      ]);
      for (const m of [mats.brick, mats.brickDark]) {
        if (diff) m.map = diff;
        if (nor) {
          m.normalMap = nor;
          m.normalScale.set(1.15, 1.15);
        }
        if (rough) {
          m.roughnessMap = rough;
          m.roughness = 0.95;
        }
        if (ao) {
          m.aoMap = ao;
          m.aoMapIntensity = 0.6;
        }
        m.needsUpdate = true;
      }
      mats.brick.color.setHex(0xf2e8de);
      mats.brickDark.color.setHex(0xa89286);
    })(),

    // Architectural concrete (warehouses, podiums, villas)
    (async () => {
      const [diff, nor, rough, ao] = await Promise.all([
        loadTex('concrete_floor_02/diff.jpg', true, 2, 2),
        loadTex('concrete_floor_02/nor.jpg', false, 2, 2),
        loadTex('concrete_floor_02/rough.jpg', false, 2, 2),
        loadTex('concrete_floor_02/ao.jpg', false, 2, 2),
      ]);
      for (const m of [mats.concrete, mats.concreteWarm]) {
        if (diff) m.map = diff;
        if (nor) {
          m.normalMap = nor;
          m.normalScale.set(0.95, 0.95);
        }
        if (rough) {
          m.roughnessMap = rough;
          m.roughness = 0.9;
        }
        if (ao) {
          m.aoMap = ao;
          m.aoMapIntensity = 0.52;
        }
        m.needsUpdate = true;
      }
      mats.concrete.color.setHex(0xd8d2c8);
      mats.concreteWarm.color.setHex(0xcfc2ae);
    })(),

    // Natural timber planks (workshop, pergolas, benches)
    (async () => {
      const [diff, nor, rough] = await Promise.all([
        loadTex('brown_planks_04/diff.jpg', true, 1.5, 1.5),
        loadTex('brown_planks_04/nor.jpg', false, 1.5, 1.5),
        loadTex('brown_planks_04/rough.jpg', false, 1.5, 1.5),
      ]);
      for (const m of [mats.wood, mats.woodDark]) {
        if (diff) m.map = diff;
        if (nor) {
          m.normalMap = nor;
          m.normalScale.set(0.95, 0.95);
        }
        if (rough) {
          m.roughnessMap = rough;
          m.roughness = 0.85;
        }
        m.needsUpdate = true;
      }
      mats.wood.color.setHex(0xe8d6be);
      mats.woodDark.color.setHex(0x7c5a40);
    })(),

    // Park grass ground
    (async () => {
      const [diff, nor, rough] = await Promise.all([
        loadTex('grass_ground/diff.jpg', true, 24, 24),
        loadTex('grass_ground/nor.jpg', false, 24, 24),
        loadTex('grass_ground/rough.jpg', false, 24, 24),
      ]);
      if (diff) mats.grass.map = diff;
      if (nor) {
        mats.grass.normalMap = nor;
        mats.grass.normalScale.set(0.85, 0.85);
      }
      if (rough) {
        mats.grass.roughnessMap = rough;
        mats.grass.roughness = 0.98;
      }
      mats.grass.color.setHex(0xb8c89e);
      mats.grass.needsUpdate = true;
    })(),

    // Real tree bark PBR texture (bark_brown_02)
    (async () => {
      const [diff, nor, rough] = await Promise.all([
        loadTex('bark_brown_02/diff.jpg', true, 1, 2.5),
        loadTex('bark_brown_02/nor.jpg', false, 1, 2.5),
        loadTex('bark_brown_02/rough.jpg', false, 1, 2.5),
      ]);
      if (diff) mats.treeBark.map = diff;
      if (nor) {
        mats.treeBark.normalMap = nor;
        mats.treeBark.normalScale.set(1.3, 1.3);
      }
      if (rough) {
        mats.treeBark.roughnessMap = rough;
        mats.treeBark.roughness = 0.95;
      }
      mats.treeBark.color.setHex(0xd8c8b6);
      mats.treeBark.needsUpdate = true;
    })(),
  ];

  await Promise.all(jobs);

  return () => {
    for (const t of loaded) t.dispose();
  };
}

/**
 * Loads the real Poly Haven urban daylight HDRI and generates a PMREM environment map
 * for crisp skyscraper glass, vehicle clearcoat, and brushed-metal reflections.
 */
export async function loadUrbanHdri(
  renderer: THREE.WebGLRenderer,
): Promise<THREE.WebGLRenderTarget | null> {
  try {
    const rgbeLoader = new RGBELoader();
    const hdr = await rgbeLoader.loadAsync(`${BASE}assets/hdri/german_town_street_1k.hdr`);
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const rt = pmrem.fromEquirectangular(hdr);
    hdr.dispose();
    pmrem.dispose();
    return rt;
  } catch {
    return null;
  }
}

/**
 * Loads all bundled real CC0 Poly Haven glTF city props, workshop tools, and the
 * Draco-compressed Ferrari sports car GLB in parallel.
 */
export async function loadExternalPropModels(
  maxAnisotropy: number,
  isSoftwareGl: boolean,
): Promise<ExternalAssetPack> {
  const gltfLoader = new GLTFLoader();
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath(`${BASE}draco/`);
  gltfLoader.setDRACOLoader(dracoLoader);

  const models: Partial<Record<PropModelId, THREE.Group>> = {};

  const polyHavenIds: Exclude<PropModelId, 'ferrari'>[] = [
    'street_lamp_01',
    'painted_wooden_bench',
    'planter_box_01',
    'utility_box_01',
    'concrete_road_barrier',
    'fire_hydrant',
    'metal_trash_can',
    'bench_vice_01',
    'tool_cart',
    'metal_toolbox',
  ];

  const loadOne = async (id: PropModelId, url: string) => {
    try {
      const gltf = await gltfLoader.loadAsync(url);
      models[id] = normalizeTemplate(gltf.scene, id, maxAnisotropy, isSoftwareGl);
    } catch {
      // Keep procedural fallback if an individual model fails to load
    }
  };

  await Promise.all([
    ...polyHavenIds.map((id) => loadOne(id, `${BASE}assets/models/${id}/${id}_1k.gltf`)),
    loadOne('ferrari', `${BASE}assets/models/ferrari.glb`),
  ]);

  dracoLoader.dispose();

  return {
    models,
    envRT: null,
    dispose: () => {
      const geos = new Set<THREE.BufferGeometry>();
      const mats = new Set<THREE.Material>();
      const texs = new Set<THREE.Texture>();
      Object.values(models).forEach((grp) => {
        if (!grp) return;
        grp.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          if (!geos.has(obj.geometry)) {
            geos.add(obj.geometry);
            obj.geometry.dispose();
          }
          const list = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of list) {
            if (mats.has(m)) continue;
            mats.add(m);
            if (m instanceof THREE.MeshStandardMaterial) {
              for (const t of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.aoMap, m.emissiveMap]) {
                if (t && !texs.has(t)) {
                  texs.add(t);
                  t.dispose();
                }
              }
            }
            m.dispose();
          }
        });
      });
    },
  };
}
