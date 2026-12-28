import * as THREE from 'three';
import { ProceduralAudio } from './audio';
import {
  CAMERA_CONFIG,
  type CircleCollider,
  type GamePhase,
  type LandmarkDef,
  PLAYER_CONFIG,
  QUALITY_PROFILES,
  type QualityPreset,
  type ResolvedQuality,
  WORLD_CONFIG,
} from './config';
import {
  canCraftProduct,
  completeCraftProduct,
  type CraftState,
  createInitialCraftState,
  ECONOMY_CONFIG,
  fulfillContract,
  gatherOak,
  gatherSteel,
  getCraftDuration,
  parseCraftState,
  type ProductId,
  PRODUCTS,
  purchaseUpgrade,
  sellProduct,
  type TimeOfDay,
  type UpgradeId,
  UPGRADES,
} from './economy';
import { createCityMaterials, type CityMaterials } from './materials';
import { ParticlePool } from './particles';
import { CharacterAnimator } from './player/animations';
import {
  buildHumanoidCharacter,
  type HumanoidRig,
  NPC_PRESETS,
  PLAYER_APPEARANCE,
} from './player/character';
import { PlayerController } from './player/controller';
import {
  ANIME_NPC_PALETTES,
  type AnimeAssetPack,
  createAnimeCharacterInstance,
  type GlbCharacterHandle,
  loadAnimeAssetPack,
} from './player/glbCharacter';
import {
  dampValue,
  findDistrictAt,
  findNearestLandmark,
  resolveQualityPreset,
  stepNpcWithAvoidance,
  type TrafficObstacle,
  yawToCompassLabel,
} from './rules';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import { buildMegaCity, type CityWorld } from './world/cityBuilder';
import { CITY_SPAWN, DISTRICTS, LANDMARKS, PEDESTRIAN_PATHS } from './world/districts';
import {
  applyRealPbrTextures,
  type ExternalAssetPack,
  loadExternalPropModels,
  loadNatureModels,
  loadUrbanHdri,
  type NatureAssetPack,
} from './world/externalAssets';
import { createFilmPipeline, type FilmPipeline } from './postprocessing';
import { TrafficSystem } from './world/traffic';
import { installPcssShadows } from './world/snow';
import { createVolumetricAtmosphere, type VolumetricAtmosphere } from './world/volumetricLight';
import { type WheelEmitterState, WheelSnowSystem } from './world/wheelSnowParticles';

export interface HudSnapshot {
  phase: GamePhase;
  districtName: string;
  districtShort: string;
  districtAccent: string;
  compass: string;
  playerX: number;
  playerZ: number;
  playerYaw: number;
  speed: number;
  running: boolean;
  nearbyLandmark: LandmarkDef | null;
  activeChunks: number;
  resolvedQuality: ResolvedQuality;
  qualityPreset: QualityPreset;
  muted: boolean;
  isSoftwareGl: boolean;
  webglLost: boolean;
  craftState: CraftState;
  isCrafting: boolean;
  craftingProductId: ProductId;
  craftProgress: number;
  timeOfDay: TimeOfDay;
  toastMessage: string | null;
}

interface TimeOfDayPalette {
  skyTop: number;
  skyHorizon: number;
  sunColor: number;
  sunIntensity: number;
  sunOffset: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  rimColor: number;
  rimIntensity: number;
  lampGlow: number;
  headlightGlow: number;
  windowGlow: number;
  envIntensity: number;
}

const TIME_PALETTES: Record<TimeOfDay, TimeOfDayPalette> = {
  morning: {
    skyTop: WORLD_CONFIG.skyZenithHex,
    skyHorizon: WORLD_CONFIG.skyHorizonHex,
    sunColor: WORLD_CONFIG.sunColorHex,
    sunIntensity: 2.22,
    sunOffset: [42, 68, 46],
    hemiSky: WORLD_CONFIG.hemiSkyHex,
    hemiGround: WORLD_CONFIG.hemiGroundHex,
    hemiIntensity: 0.5,
    rimColor: 0xb7d4f0,
    rimIntensity: 0.42,
    lampGlow: 0.9,
    headlightGlow: 1.0,
    windowGlow: 0.0,
    envIntensity: 0.85,
  },
  golden: {
    skyTop: 0x1c4da8,
    skyHorizon: 0xf4a39a,
    sunColor: 0xffaa68,
    sunIntensity: 2.85,
    sunOffset: [42, 16, -92], // Low warm sun glowing visibly past Meridian Tower ahead!
    hemiSky: 0x8cb8ff, // Strong cool blue sky light from above onto snowy ground
    hemiGround: 0x829cc4, // Soft blue-grey bounce (never black!)
    hemiIntensity: 0.94,
    rimColor: 0xf8b0cb,
    rimIntensity: 0.45,
    lampGlow: 2.2,
    headlightGlow: 2.5,
    windowGlow: 0.56,
    envIntensity: 1.25,
  },
  dusk: {
    skyTop: 0x0e192f,
    skyHorizon: 0x354363,
    sunColor: 0xa4b8db,
    sunIntensity: 0.44,
    sunOffset: [-68, 24, -32],
    hemiSky: 0x283a61,
    hemiGround: 0x2a354d,
    hemiIntensity: 0.36,
    rimColor: 0x5c80b8,
    rimIntensity: 0.46,
    lampGlow: 4.5,
    headlightGlow: 4.2,
    windowGlow: 1.45,
    envIntensity: 0.38,
  },
};

const TIME_ORDER: readonly TimeOfDay[] = ['morning', 'golden', 'dusk'];
const _targetColor = new THREE.Color();
const _targetVec = new THREE.Vector3();

interface PedestrianAgent {
  anchor: THREE.Group;
  rig: HumanoidRig;
  anime: GlbCharacterHandle | null;
  animator: CharacterAnimator;
  path: ReadonlyArray<{ x: number; z: number }>;
  segIdx: number;
  x: number;
  z: number;
  yaw: number;
  radius: number;
  waitTimer: number;
  movedSpeed: number;
  speed: number;
  animAccum: number;
}

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

/** Creates a procedural evening sky dome: low warm sun ahead, blue zenith, pink clouds. */
function createSkyDome(): {
  mesh: THREE.Mesh;
  uniforms: {
    uTopColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uTime: { value: number };
    uEveningAmount: { value: number };
  };
} {
  const geo = new THREE.SphereGeometry(740, 32, 20);
  const eveningPal = TIME_PALETTES.golden;
  const uniforms = {
    uTopColor: { value: new THREE.Color(eveningPal.skyTop) },
    uHorizonColor: { value: new THREE.Color(eveningPal.skyHorizon) },
    uSunDir: { value: new THREE.Vector3(...eveningPal.sunOffset).normalize() },
    uTime: { value: 0 },
    uEveningAmount: { value: 1.0 },
  };
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunDir;
      uniform float uTime;
      uniform float uEveningAmount;
      varying vec3 vWorldPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.03;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = clamp(dir.y, 0.0, 1.0);

        // Rich blue zenith descending into warm peach-pink evening horizon
        vec3 midBand = mix(uHorizonColor, vec3(0.42, 0.54, 0.80), uEveningAmount * 0.45);
        vec3 col = mix(uHorizonColor, midBand, smoothstep(0.0, 0.22, h));
        col = mix(col, uTopColor, smoothstep(0.16, 0.82, h));

        // Ground bounce reflection below horizon (soft blue-grey snowy floor for PMREM!)
        if (dir.y < 0.0) {
          vec3 groundBounce = mix(vec3(0.32, 0.38, 0.48), vec3(0.48, 0.56, 0.72), clamp(-dir.y * 2.0, 0.0, 1.0));
          col = mix(uHorizonColor * 0.78, groundBounce, smoothstep(0.0, -0.35, dir.y));
        }

        // Low warm evening sun ahead & radiant Mie scattering halo
        float sunAmt = max(dot(dir, uSunDir), 0.0);
        vec3 warmHalo = mix(vec3(1.0, 0.90, 0.76), vec3(1.0, 0.62, 0.34), uEveningAmount);
        col += warmHalo * pow(sunAmt, 5.5) * (0.28 + 0.38 * uEveningAmount);
        col += vec3(1.0, 0.82, 0.58) * pow(sunAmt, 24.0) * (0.45 + 0.55 * uEveningAmount);
        col += vec3(1.0, 0.96, 0.88) * smoothstep(0.9965, 0.9993, sunAmt) * 1.45;

        // Lush drifting pink & rose-gold evening clouds above the horizon
        if (dir.y > 0.015) {
          vec2 uv = dir.xz / (dir.y + 0.20) * 1.25 + vec2(uTime * 0.008, uTime * 0.003);
          float n = fbm(uv);
          float nDetail = fbm(uv * 2.1 + vec2(4.7, -2.3));
          float cloudDensity = n * 0.72 + nDetail * 0.28;
          float cloudMask = smoothstep(0.40, 0.72, cloudDensity) * smoothstep(0.015, 0.16, dir.y) * smoothstep(0.98, 0.55, dir.y);

          // Sunlit rose-peach edges vs soft lavender-pink undersides
          float rim = smoothstep(0.38, 0.78, cloudDensity) * (0.45 + 0.55 * pow(sunAmt, 2.0));
          vec3 dayShadow = vec3(0.82, 0.87, 0.94);
          vec3 dayLit = vec3(0.99, 0.97, 0.95);
          vec3 eveShadow = vec3(0.68, 0.52, 0.72); // cool lilac-rose underside
          vec3 eveLit = mix(vec3(0.98, 0.66, 0.74), vec3(1.0, 0.82, 0.66), pow(sunAmt, 1.8)); // pink -> peach gold

          vec3 cloudShade = mix(dayShadow, eveShadow, uEveningAmount);
          vec3 cloudBright = mix(dayLit, eveLit, uEveningAmount);
          vec3 cloudCol = mix(cloudShade, cloudBright, clamp(rim, 0.0, 1.0));
          col = mix(col, cloudCol, cloudMask * (0.68 + 0.16 * uEveningAmount));
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return { mesh: new THREE.Mesh(geo, mat), uniforms };
}

export class MegaCityEngine {
  private container: HTMLElement;
  private onHudUpdate: (snap: HudSnapshot) => void;
  private onInteractLandmark: (landmark: LandmarkDef) => void;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private fog: THREE.FogExp2;
  private textures: ProceduralTextureSet;
  private mats: CityMaterials;
  private city: CityWorld;
  private traffic: TrafficSystem;
  private particles: ParticlePool;
  private wheelSnow: WheelSnowSystem;
  private wheelBuf: WheelEmitterState[] = [];
  private volumetrics: VolumetricAtmosphere;
  private filmPipeline: FilmPipeline;
  private sharpFocusVec = new THREE.Vector3();
  private playerRoot = new THREE.Group();
  private playerRig: HumanoidRig;
  private animePack: AnimeAssetPack | null = null;
  private glbPlayer: GlbCharacterHandle | null = null;
  private playerAnim = new CharacterAnimator();
  private controller = new PlayerController();
  private pedestrians: PedestrianAgent[] = [];
  private npcColliders: CircleCollider[] = [];
  private otherNpcBuf: CircleCollider[] = [];
  private trafficObstacles: TrafficObstacle[] = [];
  private playerObstacle: TrafficObstacle = { x: 0, z: 0, radius: PLAYER_CONFIG.radius };
  private playerCircle: CircleCollider = { x: 0, z: 0, r: PLAYER_CONFIG.radius };
  private audio = new ProceduralAudio();
  private envRT: THREE.WebGLRenderTarget;
  private urbanHdriRT: THREE.WebGLRenderTarget | null = null;
  private skyEnvRT: THREE.WebGLRenderTarget | null = null;
  private externalPack: ExternalAssetPack | null = null;
  private naturePack: NatureAssetPack | null = null;
  private disposeRealTextures: (() => void) | null = null;
  private skyDome: THREE.Mesh;
  private skyUniforms: {
    uTopColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uTime: { value: number };
    uEveningAmount: { value: number };
  };
  private beaconRing: THREE.Mesh;
  private contractBeacon: THREE.Mesh;

  private phase: GamePhase = 'title';
  private qualityPreset: QualityPreset = 'auto';
  private resolvedQuality: ResolvedQuality = 'balanced';
  private readonly isSoftwareGl: boolean;
  private readonly isTouchDevice: boolean;
  private readonly reducedMotion: boolean;
  private webglLost = false;
  private disposed = false;

  private craftState: CraftState;
  private isCrafting = false;
  private craftingProductId: ProductId = 'stool';
  private craftElapsed = 0;
  private timeOfDay: TimeOfDay = 'golden';
  private lightingSettled = true;
  private shadowFrameCounter = 0;
  private lastShadowX = Number.NaN;
  private lastShadowZ = Number.NaN;
  private lastBeaconLandmarkId: string | null = null;
  private smoothedFrameMs = 16.7;
  private slowFrameDuration = 0;
  private dprThrottled = false;
  private mistTimer = 0;
  private toastMessage: string | null = null;
  private toastTimer = 0;

  private frameId = 0;
  private lastTime = 0;
  private elapsed = 0;
  private hudEmitTimer = 0;
  private activeChunks = 0;
  private resizeObserver: ResizeObserver;

  constructor(
    container: HTMLElement,
    opts: {
      autostart: boolean;
      onHudUpdate: (snap: HudSnapshot) => void;
      onInteractLandmark: (landmark: LandmarkDef) => void;
    },
  ) {
    this.container = container;
    this.onHudUpdate = opts.onHudUpdate;
    this.onInteractLandmark = opts.onInteractLandmark;
    this.isSoftwareGl = detectSoftwareGl();
    this.isTouchDevice =
      typeof window !== 'undefined' &&
      ('ontouchstart' in window || navigator.maxTouchPoints > 0);
    this.reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    try {
      this.craftState = parseCraftState(
        typeof window !== 'undefined'
          ? window.localStorage.getItem(ECONOMY_CONFIG.saveStorageKey)
          : null,
      );
    } catch {
      this.craftState = createInitialCraftState();
    }

    // 1. Renderer setup with ACESFilmic tone mapping and software-GL guard
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.setAttribute('data-testid', 'megacity-canvas');
    container.appendChild(this.renderer.domElement);

    // 2. Scene, Evening Sky Dome, Horizon-Matched Fog & Same-Sky PMREM Reflections
    const initPal = TIME_PALETTES[this.timeOfDay];
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(initPal.skyHorizon);
    this.fog = new THREE.FogExp2(initPal.skyHorizon, 0.0028);
    this.scene.fog = this.fog;

    const sky = createSkyDome();
    this.skyDome = sky.mesh;
    this.skyUniforms = sky.uniforms;
    this.scene.add(this.skyDome);

    // Bake the EXACT evening sky dome (low warm sun ahead, blue above, pink clouds) into scene.environment
    // so car paint, glass skyscrapers, water, and icy 0.20 snow patches all reflect the exact same sky!
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const skyEnvScene = new THREE.Scene();
    const skyEnvClone = new THREE.Mesh(this.skyDome.geometry, this.skyDome.material);
    skyEnvScene.add(skyEnvClone);
    this.skyEnvRT = pmrem.fromScene(skyEnvScene, 0);
    this.envRT = this.skyEnvRT;
    this.scene.environment = this.skyEnvRT.texture;
    this.scene.environmentIntensity = initPal.envIntensity;
    pmrem.dispose();

    // 3. Camera
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(
      CAMERA_CONFIG.fov,
      w / h,
      CAMERA_CONFIG.near,
      CAMERA_CONFIG.far,
    );
    this.renderer.setSize(w, h, false);

    // 4. Evening Sky Lighting Rig (Low warm sun ahead + Blue light from above + Soft blue-grey bounce)
    this.hemiLight = new THREE.HemisphereLight(
      initPal.hemiSky,
      initPal.hemiGround,
      initPal.hemiIntensity,
    );
    this.hemiLight.position.set(0, 120, 0);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(initPal.sunColor, initPal.sunIntensity);
    this.sunLight.position.set(initPal.sunOffset[0], initPal.sunOffset[1], initPal.sunOffset[2]);
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.028;
    this.sunLight.shadow.radius = 1.5;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(initPal.rimColor, initPal.rimIntensity);
    this.rimLight.position.set(-48, 38, 62);
    this.scene.add(this.rimLight);

    // 5. Upgrade shadow chunk to contact-hardening PCSS (Prompt 6) BEFORE creating materials
    installPcssShadows();

    // Procedural PBR textures & shared materials
    const maxAniso = this.isSoftwareGl
      ? 1
      : Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.textures = createProceduralTextures(maxAniso);
    this.mats = createCityMaterials(this.textures, this.isSoftwareGl);

    // 6. Build Chunk-Streamed 6-District City (includes frozen mirror lake & SSS snowbanks)
    this.city = buildMegaCity(this.mats, maxAniso, this.isSoftwareGl);
    this.scene.add(this.city.root);

    // 7. Traffic Pool, Wheel Snow Spray (Prompt 9), Volumetric Haze/Shafts (Prompt 10) & Particle Pool
    this.traffic = new TrafficSystem(this.mats, 22);
    this.scene.add(this.traffic.group);

    this.wheelSnow = new WheelSnowSystem(2400, 180);
    this.scene.add(this.wheelSnow.group);
    this.wheelSnow.prewarm(this.traffic.getWheelStates(this.wheelBuf));

    this.volumetrics = createVolumetricAtmosphere();
    this.scene.add(this.volumetrics.group);

    this.particles = new ParticlePool(96);
    this.scene.add(this.particles.mesh);

    // Film post-processing pipeline: Bloom + Velocity Motion Blur + Film Color Grade (Prompts 11 & 12)
    this.filmPipeline = createFilmPipeline(this.renderer, this.scene, this.camera, w, h);

    // 8. Grounded Landmark Beacon Ring & Rotating Active Contract Diamond
    const ringGeo = new THREE.RingGeometry(1.05, 1.32, 32);
    ringGeo.rotateX(-Math.PI * 0.5);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xd4822a,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.beaconRing = new THREE.Mesh(ringGeo, ringMat);
    this.beaconRing.position.set(LANDMARKS[0].x, WORLD_CONFIG.sidewalkHeight + 0.03, LANDMARKS[0].z);
    this.scene.add(this.beaconRing);

    const diamondGeo = new THREE.OctahedronGeometry(0.85, 0);
    const diamondMat = new THREE.MeshStandardMaterial({
      color: 0xf4c462,
      emissive: 0xc9821d,
      emissiveIntensity: 0.75,
      roughness: 0.25,
      metalness: 0.65,
    });
    this.contractBeacon = new THREE.Mesh(diamondGeo, diamondMat);
    this.scene.add(this.contractBeacon);
    this.syncContractBeaconPosition(0);

    // Tower dusk emissiveMaps carry their own warm amber & cool office pane tints
    this.mats.glassTowerCool.emissive.setHex(0xffffff);
    this.mats.glassTowerWarm.emissive.setHex(0xffffff);
    this.mats.glassTowerBronze.emissive.setHex(0xffffff);
    this.mats.glassTowerCool.emissiveIntensity = 0;
    this.mats.glassTowerWarm.emissiveIntensity = 0;
    this.mats.glassTowerBronze.emissiveIntensity = 0;

    // 9. Articulated Player Character (instant procedural fallback + async CC0 anime swap)
    this.playerRig = buildHumanoidCharacter(this.mats, PLAYER_APPEARANCE);
    this.playerRoot.add(this.playerRig.root);
    this.scene.add(this.playerRoot);
    const urlParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const viewParam = urlParams?.get('view');
    if (viewParam === 'road') {
      // Clear close-up vista framing parked blue sedan (40,2), plowed snowbanks (50), and glossy tyre tracks (52.9) looking toward low evening sun
      this.controller.reset(46.8, 12.5, 0.14);
      this.controller.camYaw = 0.08;
      this.controller.camPitch = 0.28;
    } else if (viewParam === 'lake') {
      // Low grazing shoreline angle straight across the frozen mirror lake (25.5, -10.5) toward Meridian/Apex towers & evening sun
      this.controller.reset(24.5, -3.2, -0.12);
      this.controller.camYaw = -0.14;
      this.controller.camPitch = 0.15;
    } else {
      this.controller.reset(CITY_SPAWN.x, CITY_SPAWN.z, CITY_SPAWN.yaw);
    }
    this.playerRoot.position.set(this.controller.x, this.controller.y, this.controller.z);
    this.playerRoot.rotation.y = this.controller.yaw;

    // 10. Sidewalk NPC Pedestrians
    this.spawnPedestrians();

    // Load CC0 VRoid anime cast + retargeted Mixamo locomotion once and apply to player & all NPCs
    void loadAnimeAssetPack()
      .then((pack) => {
        if (this.disposed) {
          pack.dispose();
          return;
        }
        this.animePack = pack;

        // Player: handsome anime protagonist (HairSample_Male)
        const hero = createAnimeCharacterInstance(pack, this.mats, {
          kind: 'hero',
          isPlayer: true,
        });
        this.glbPlayer = hero;
        this.playerRoot.add(hero.root);
        this.playerRig.root.visible = false;

        // Replace all city pedestrians with matching diverse anime citizens
        for (let i = 0; i < this.pedestrians.length; i++) {
          const p = this.pedestrians[i];
          const spec = ANIME_NPC_PALETTES[i % ANIME_NPC_PALETTES.length];
          const npc = createAnimeCharacterInstance(pack, this.mats, {
            kind: spec.kind,
            isPlayer: false,
            tint: spec.tint,
            initialPhase: (i * 0.29) % 1,
          });
          p.anime = npc;
          p.anchor.add(npc.root);
          p.rig.root.visible = false;
        }

        if (this.renderer.shadowMap.enabled) {
          this.renderer.shadowMap.needsUpdate = true;
        }
      })
      .catch(() => {
        // Keep upgraded procedural rigs if anime assets fail to load
      });

    // Load real CC0 Poly Haven HDRI for morning daylight mode ONLY — never overwrite the evening sky PMREM!
    void loadUrbanHdri(this.renderer).then((hdriRT) => {
      if (!hdriRT) return;
      if (this.disposed) {
        hdriRT.dispose();
        return;
      }
      this.urbanHdriRT = hdriRT;
      if (this.timeOfDay === 'morning') {
        this.scene.environment = hdriRT.texture;
      }
    });

    void applyRealPbrTextures(this.mats, maxAniso).then((disposeFn) => {
      if (this.disposed) {
        disposeFn();
        return;
      }
      this.disposeRealTextures = disposeFn;
      this.city.syncLawnTextures();
      if (this.renderer.shadowMap.enabled) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    });

    void loadExternalPropModels(maxAniso, this.isSoftwareGl).then((pack) => {
      if (this.disposed) {
        pack.dispose();
        return;
      }
      this.externalPack = pack;
      this.city.populateExternalProps(pack, this.renderer);
      if (this.renderer.shadowMap.enabled) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    });

    void loadNatureModels(maxAniso, this.isSoftwareGl).then((pack) => {
      if (this.disposed) {
        pack.dispose();
        return;
      }
      this.naturePack = pack;
      this.city.populateNatureAssets(this.renderer, pack);
      if (this.renderer.shadowMap.enabled) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    });

    void this.city.foliageBank.loadPhotorealAssets(this.renderer, maxAniso).then(() => {
      if (this.disposed) return;
      if (this.renderer.shadowMap.enabled) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    });

    // 11. Apply quality profile & pre-warm shaders on GPU
    this.applyQualityPreset('auto');
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // 12. Bind DOM listeners & ResizeObserver
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
    this.bindEvents();

    // 13. Set initial state (Title Live-World Tour or ?autostart=1) & snap evening lighting/glows
    this.applyTimeOfDayLighting(0.016, true);
    this.setPhase(opts.autostart ? 'playing' : 'title', false);
    this.controller.updateCamera(0.016, this.camera, true);
    if (this.phase === 'title') {
      this.updateTitleCamera(0);
    }
    this.emitHud();

    // 14. Start render loop
    this.lastTime = performance.now();
    this.tick();
  }

  private spawnPedestrians(): void {
    const total = 7;
    for (let i = 0; i < total; i++) {
      const preset = NPC_PRESETS[i % NPC_PRESETS.length];
      const path = PEDESTRIAN_PATHS[i % PEDESTRIAN_PATHS.length];
      const anchor = new THREE.Group();
      const rig = buildHumanoidCharacter(this.mats, preset);
      anchor.add(rig.root);
      const segIdx = i % path.length;
      const t = (i * 0.37) % 1;
      const a = path[segIdx];
      const b = path[(segIdx + 1) % path.length];
      const startX = a.x + (b.x - a.x) * t;
      const startZ = a.z + (b.z - a.z) * t;
      const startYaw = Math.atan2(b.x - a.x, b.z - a.z);
      anchor.position.set(startX, WORLD_CONFIG.sidewalkHeight, startZ);
      anchor.rotation.y = startYaw;
      this.scene.add(anchor);
      this.pedestrians.push({
        anchor,
        rig,
        anime: null,
        animator: new CharacterAnimator(),
        path,
        segIdx: (segIdx + 1) % path.length,
        x: startX,
        z: startZ,
        yaw: startYaw,
        radius: 0.42,
        waitTimer: 0,
        movedSpeed: 0,
        speed: 1.45 + (i % 4) * 0.22,
        animAccum: 0,
      });
    }
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.controller.handleKeyDown);
    window.addEventListener('keyup', this.controller.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', this.controller.handlePointerDown);
    window.addEventListener('pointermove', this.controller.handlePointerMove);
    window.addEventListener('pointerup', this.controller.handlePointerUp);
    canvas.addEventListener('wheel', this.controller.handleWheel, { passive: true });
    canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);
  }

  private handleWindowBlur = (): void => {
    this.controller.clearHeldInputs();
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.controller.clearHeldInputs();
    }
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.webglLost = true;
    this.emitHud();
  };

  private handleContextRestored = (): void => {
    this.webglLost = false;
    this.emitHud();
  };

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const profile = QUALITY_PROFILES[this.resolvedQuality];
    const dpr =
      this.isSoftwareGl || this.dprThrottled
        ? 1
        : Math.min(window.devicePixelRatio || 1, profile.maxPixelRatio);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.filmPipeline.setSize(w, h, dpr);
    if (this.phase === 'paused' && !this.webglLost) {
      this.filmPipeline.render();
    }
  }

  applyQualityPreset(preset: QualityPreset): void {
    this.qualityPreset = preset;
    this.resolvedQuality = resolveQualityPreset(preset, {
      isSoftwareGl: this.isSoftwareGl,
      isTouchDevice: this.isTouchDevice,
      hardwareCores: navigator.hardwareConcurrency || 4,
    });
    this.dprThrottled = false;
    this.slowFrameDuration = 0;
    this.smoothedFrameMs = 16.7;
    this.handleResize();

    const profile = QUALITY_PROFILES[this.resolvedQuality];
    const useShadows = profile.shadows && !this.isSoftwareGl;
    this.renderer.shadowMap.enabled = useShadows;
    this.sunLight.castShadow = useShadows;
    if (useShadows) {
      this.sunLight.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
      const d = profile.shadowFrustum;
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.camera.near = 10;
      this.sunLight.shadow.camera.far = 220;
      this.sunLight.shadow.camera.updateProjectionMatrix();
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
      this.lastShadowX = Number.NaN;
      this.lastShadowZ = Number.NaN;
      this.renderer.shadowMap.needsUpdate = true;
    }

    this.fog.density = profile.fogDensity;
    this.traffic.setActiveCount(profile.trafficCount);
    this.city.petals.setActiveCount(
      this.resolvedQuality === 'low' ? 95 : this.resolvedQuality === 'balanced' ? 185 : 260,
    );
    for (let i = 0; i < this.pedestrians.length; i++) {
      this.pedestrians[i].anchor.visible = i < profile.pedestrianCount;
    }
    this.activeChunks = this.city.updateStreaming(
      this.controller.x,
      this.controller.z,
      profile.chunkRadius,
    );
    this.emitHud();
  }

  setPhase(next: GamePhase, playClick = true): void {
    if (playClick) {
      this.audio.unlock();
      this.audio.playClick();
    }
    this.phase = next;
    document.body.dataset.state = next;
    if (next === 'playing') {
      if (playClick) this.audio.unlock();
      this.controller.clearHeldInputs();
      this.controller.updateCamera(0.016, this.camera, true);
      // Attempt landscape lock on supported mobile browsers
      try {
        const orientation = screen.orientation as unknown as { lock?: (mode: string) => Promise<void> };
        void orientation.lock?.('landscape')?.catch(() => {});
      } catch {
        // Ignore unsupported orientation lock
      }
    } else if (next === 'paused') {
      this.controller.clearHeldInputs();
    }
    this.emitHud();
  }

  resetPlayerPosition(): void {
    this.cancelCrafting(false);
    this.controller.reset(CITY_SPAWN.x, CITY_SPAWN.z, CITY_SPAWN.yaw);
    this.playerRoot.position.set(this.controller.x, this.controller.y, this.controller.z);
    this.playerRoot.rotation.y = this.controller.yaw;
    this.controller.updateCamera(0.016, this.camera, true, this.reducedMotion);
    this.emitHud();
  }

  private triggerPlayerInteractAnim(): void {
    this.playerAnim.triggerInteract();
    this.glbPlayer?.triggerInteract();
  }

  private saveCraftState(): void {
    try {
      window.localStorage.setItem(
        ECONOMY_CONFIG.saveStorageKey,
        JSON.stringify(this.craftState),
      );
    } catch {
      // Ignore storage quota/private-mode errors
    }
  }

  private showToast(msg: string, duration = 2.6): void {
    this.toastMessage = msg;
    this.toastTimer = duration;
  }

  private syncContractBeaconPosition(t: number): void {
    const targetLm = LANDMARKS.find((l) => l.id === this.craftState.activeContract.landmarkId);
    if (!targetLm) {
      this.contractBeacon.visible = false;
      return;
    }
    this.contractBeacon.visible = true;
    this.contractBeacon.position.set(
      targetLm.x,
      7.4 + Math.sin(t * 2.4) * 0.55,
      targetLm.z,
    );
    this.contractBeacon.rotation.y = t * 1.4;
  }

  private applyTimeOfDayLighting(dt: number, snap = false): void {
    if (this.lightingSettled && !snap) return;
    const p = TIME_PALETTES[this.timeOfDay];
    const lambda = snap ? 100 : 7.5;
    const k = snap ? 1 : 1 - Math.exp(-lambda * dt);

    _targetColor.setHex(p.skyTop);
    this.skyUniforms.uTopColor.value.lerp(_targetColor, k);

    _targetColor.setHex(p.skyHorizon);
    this.skyUniforms.uHorizonColor.value.lerp(_targetColor, k);
    (this.scene.background as THREE.Color).lerp(_targetColor, k);
    this.fog.color.lerp(_targetColor, k);

    _targetVec.set(p.sunOffset[0], p.sunOffset[1], p.sunOffset[2]).normalize();
    this.skyUniforms.uSunDir.value.lerp(_targetVec, k).normalize();

    const targetEvening = this.timeOfDay === 'golden' ? 1.0 : this.timeOfDay === 'dusk' ? 0.5 : 0.0;
    this.skyUniforms.uEveningAmount.value = dampValue(
      this.skyUniforms.uEveningAmount.value,
      targetEvening,
      lambda,
      dt,
    );

    _targetColor.setHex(p.sunColor);
    this.sunLight.color.lerp(_targetColor, k);
    this.sunLight.intensity = dampValue(this.sunLight.intensity, p.sunIntensity, lambda, dt);

    _targetColor.setHex(p.hemiSky);
    this.hemiLight.color.lerp(_targetColor, k);
    _targetColor.setHex(p.hemiGround);
    this.hemiLight.groundColor.lerp(_targetColor, k);
    this.hemiLight.intensity = dampValue(this.hemiLight.intensity, p.hemiIntensity, lambda, dt);

    _targetColor.setHex(p.rimColor);
    this.rimLight.color.lerp(_targetColor, k);
    this.rimLight.intensity = dampValue(this.rimLight.intensity, p.rimIntensity, lambda, dt);

    this.scene.environmentIntensity = dampValue(this.scene.environmentIntensity, p.envIntensity, lambda, dt);

    this.mats.lampGlow.emissiveIntensity = dampValue(this.mats.lampGlow.emissiveIntensity, p.lampGlow, lambda, dt);
    this.mats.headlightGlow.emissiveIntensity = dampValue(this.mats.headlightGlow.emissiveIntensity, p.headlightGlow, lambda, dt);
    this.mats.glassTowerCool.emissiveIntensity = dampValue(this.mats.glassTowerCool.emissiveIntensity, p.windowGlow, lambda, dt);
    this.mats.glassTowerWarm.emissiveIntensity = dampValue(this.mats.glassTowerWarm.emissiveIntensity, p.windowGlow, lambda, dt);
    this.mats.glassTowerBronze.emissiveIntensity = dampValue(this.mats.glassTowerBronze.emissiveIntensity, p.windowGlow, lambda, dt);
    const targetFountainGlow = this.timeOfDay === 'dusk' ? 2.4 : this.timeOfDay === 'golden' ? 0.95 : 0.25;
    this.mats.fountainGlow.emissiveIntensity = dampValue(this.mats.fountainGlow.emissiveIntensity, targetFountainGlow, lambda, dt);
    const targetBeam = this.timeOfDay === 'dusk' ? 0.42 : this.timeOfDay === 'golden' ? 0.28 : 0.08;
    this.traffic.setHeadlightBeamIntensity(targetBeam);

    const converged =
      snap ||
      (Math.abs(this.sunLight.intensity - p.sunIntensity) < 0.008 &&
        Math.abs(this.scene.environmentIntensity - p.envIntensity) < 0.008 &&
        Math.abs(this.mats.lampGlow.emissiveIntensity - p.lampGlow) < 0.02);
    if (converged) {
      this.skyUniforms.uTopColor.value.setHex(p.skyTop);
      this.skyUniforms.uHorizonColor.value.setHex(p.skyHorizon);
      (this.scene.background as THREE.Color).setHex(p.skyHorizon);
      this.fog.color.setHex(p.skyHorizon);
      this.skyUniforms.uSunDir.value.set(p.sunOffset[0], p.sunOffset[1], p.sunOffset[2]).normalize();
      this.skyUniforms.uEveningAmount.value = targetEvening;
      this.sunLight.color.setHex(p.sunColor);
      this.sunLight.intensity = p.sunIntensity;
      this.hemiLight.color.setHex(p.hemiSky);
      this.hemiLight.groundColor.setHex(p.hemiGround);
      this.hemiLight.intensity = p.hemiIntensity;
      this.rimLight.color.setHex(p.rimColor);
      this.rimLight.intensity = p.rimIntensity;
      this.scene.environmentIntensity = p.envIntensity;
      this.mats.lampGlow.emissiveIntensity = p.lampGlow;
      this.mats.headlightGlow.emissiveIntensity = p.headlightGlow;
      this.mats.glassTowerCool.emissiveIntensity = p.windowGlow;
      this.mats.glassTowerWarm.emissiveIntensity = p.windowGlow;
      this.mats.glassTowerBronze.emissiveIntensity = p.windowGlow;
      this.mats.fountainGlow.emissiveIntensity = targetFountainGlow;
      this.lightingSettled = true;
      if (this.renderer.shadowMap.enabled) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    }
  }

  private updateFountainEffects(dt: number): void {
    // Scroll water normal ripples gently across basin surfaces
    if (this.mats.water.normalMap) {
      this.mats.water.normalMap.offset.x = (this.mats.water.normalMap.offset.x + dt * 0.06) % 1;
      this.mats.water.normalMap.offset.y = (this.mats.water.normalMap.offset.y + dt * 0.04) % 1;
    }
    // Scroll overflowing 360° waterfall curtain downward
    if (this.mats.waterfallFoam.map) {
      this.mats.waterfallFoam.map.offset.y = (this.mats.waterfallFoam.map.offset.y + dt * 0.65) % 1;
    }
    // Scroll central foaming geyser upward
    if (this.mats.fountainPlume.map) {
      this.mats.fountainPlume.map.offset.y = (this.mats.fountainPlume.map.offset.y - dt * 0.95 + 1) % 1;
    }
    // Gentle vertical breathing pulse on central geyser layers
    for (let i = 0; i < this.city.waterPlumes.length; i++) {
      const pl = this.city.waterPlumes[i];
      pl.scale.y = 0.95 + Math.sin(this.elapsed * 4.8 + i * 0.85) * 0.08;
    }
    // Concentric expanding surface ripples on the pool
    for (let i = 0; i < this.city.waterRipples.length; i++) {
      const rip = this.city.waterRipples[i];
      const basePhase = Number(rip.userData.ripplePhase ?? 0);
      const phase = (this.elapsed * 0.34 + basePhase) % 1;
      const sc = 0.96 + phase * 1.18;
      rip.scale.set(sc, sc, 1);
      const mat = rip.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - phase) * 0.44;
    }
  }

  cycleTimeOfDay(): TimeOfDay {
    this.audio.unlock();
    this.audio.playClick();
    const idx = TIME_ORDER.indexOf(this.timeOfDay);
    this.timeOfDay = TIME_ORDER[(idx + 1) % TIME_ORDER.length];
    this.lightingSettled = false;
    this.lastShadowX = Number.NaN;
    this.lastShadowZ = Number.NaN;
    const p = TIME_PALETTES[this.timeOfDay];
    if (this.phase === 'title') {
      this.sunLight.position.set(p.sunOffset[0], p.sunOffset[1], p.sunOffset[2]);
      this.sunLight.target.position.set(0, 0, 0);
    }
    if (this.renderer.shadowMap.enabled) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    const labels: Record<TimeOfDay, string> = {
      morning: 'Morning Daylight',
      golden: 'Evening Sky',
      dusk: 'City Dusk',
    };
    // Swap environment map cleanly so evening mode ALWAYS reflects the exact pink/blue evening sky!
    if (this.timeOfDay === 'morning' && this.urbanHdriRT) {
      this.scene.environment = this.urbanHdriRT.texture;
    } else if (this.skyEnvRT) {
      this.scene.environment = this.skyEnvRT.texture;
    }
    this.showToast(`Lighting: ${labels[this.timeOfDay]}`, 1.8);
    this.emitHud();
    return this.timeOfDay;
  }

  gatherOakAction(sourceLabel: string): void {
    this.audio.unlock();
    const res = gatherOak(this.craftState, sourceLabel);
    if (!res.changed) {
      this.showToast(res.reason ?? 'Cannot gather oak right now.');
      this.emitHud();
      return;
    }
    this.craftState = res.state;
    this.saveCraftState();
    this.triggerPlayerInteractAnim();
    this.audio.playWoodPickup();
    this.particles.emitBurst(this.controller.x, this.controller.y + 1.1, this.controller.z, 8, {
      colorHex: 0xc29258,
      speed: 1.8,
      upBias: 2.0,
      scale: 0.9,
    });
    this.showToast(`+${ECONOMY_CONFIG.oakBundleQty} Oak Planks loaded.`);
    this.emitHud();
  }

  gatherSteelAction(sourceLabel: string): void {
    this.audio.unlock();
    const res = gatherSteel(this.craftState, sourceLabel);
    if (!res.changed) {
      this.showToast(res.reason ?? 'Cannot buy steel right now.');
      this.emitHud();
      return;
    }
    this.craftState = res.state;
    this.saveCraftState();
    this.triggerPlayerInteractAnim();
    this.audio.playWoodPickup();
    this.particles.emitBurst(this.controller.x, this.controller.y + 1.1, this.controller.z, 9, {
      colorHex: 0xbac7d4,
      speed: 2.1,
      upBias: 2.3,
      scale: 0.85,
    });
    this.showToast(`+${ECONOMY_CONFIG.steelBundleQty} Steel Bracket (-$${ECONOMY_CONFIG.steelBundleCost}).`);
    this.emitHud();
  }

  startCraftProductAction(productId: ProductId): boolean {
    this.audio.unlock();
    if (this.isCrafting) return false;
    const check = canCraftProduct(this.craftState, productId);
    if (!check.ok) {
      this.showToast(check.reason ?? 'Cannot craft right now.');
      this.emitHud();
      return false;
    }
    this.isCrafting = true;
    this.craftingProductId = productId;
    this.craftElapsed = 0;
    this.playerAnim.resetWorkCycle();
    this.glbPlayer?.resetWorkCycle();
    this.controller.clearHeldInputs();
    this.controller.yaw = -Math.PI * 0.5;
    this.playerRoot.rotation.y = this.controller.yaw;
    this.showToast(
      `Crafting ${PRODUCTS[productId].name}… Move to cancel`,
      getCraftDuration(this.craftState, productId),
    );
    this.emitHud();
    return true;
  }

  startCraftStoolAction(): boolean {
    return this.startCraftProductAction('stool');
  }

  cancelCrafting(showFeedback = true): void {
    if (!this.isCrafting) return;
    this.isCrafting = false;
    this.craftElapsed = 0;
    this.playerAnim.resetWorkCycle();
    this.glbPlayer?.resetWorkCycle();
    if (showFeedback) {
      this.showToast('Crafting cancelled — materials kept.');
    }
    this.emitHud();
  }

  sellProductAction(productId: ProductId, buyerLabel: string): void {
    this.audio.unlock();
    const res = sellProduct(this.craftState, productId, buyerLabel);
    if (!res.changed) {
      this.showToast(res.reason ?? 'Nothing to sell right now.');
      this.emitHud();
      return;
    }
    this.craftState = res.state;
    this.saveCraftState();
    this.triggerPlayerInteractAnim();
    this.audio.playCoin();
    this.particles.emitBurst(this.controller.x, this.controller.y + 1.4, this.controller.z, 14, {
      colorHex: 0xf4c462,
      speed: 2.6,
      upBias: 3.1,
      gravity: -5.2,
      scale: 0.95,
    });
    this.showToast(`Sold ${PRODUCTS[productId].name} (+$${res.payout}).`);
    this.emitHud();
  }

  sellStoolAction(buyerLabel: string): void {
    this.sellProductAction('stool', buyerLabel);
  }

  fulfillContractAction(landmarkId: string): void {
    this.audio.unlock();
    const buyer = this.craftState.activeContract.buyerName;
    const bonus = this.craftState.activeContract.bonusPayout;
    const res = fulfillContract(this.craftState, landmarkId);
    if (!res.changed) {
      this.showToast(res.reason ?? 'Cannot fulfill contract right now.');
      this.emitHud();
      return;
    }
    this.craftState = res.state;
    this.saveCraftState();
    this.triggerPlayerInteractAnim();
    this.audio.playContractComplete();
    this.syncContractBeaconPosition(this.elapsed);
    this.particles.emitBurst(this.controller.x, this.controller.y + 1.5, this.controller.z, 22, {
      colorHex: 0xffd166,
      speed: 3.4,
      upBias: 3.8,
      gravity: -4.8,
      scale: 1.15,
      life: 0.95,
    });
    this.showToast(`Contract delivered to ${buyer}! +$${res.payout} (incl. $${bonus} bonus)`, 3.6);
    this.emitHud();
  }

  purchaseUpgradeAction(upgradeId: UpgradeId): void {
    this.audio.unlock();
    const res = purchaseUpgrade(this.craftState, upgradeId);
    if (!res.changed) {
      this.showToast(res.reason ?? 'Cannot purchase upgrade.');
      this.emitHud();
      return;
    }
    this.craftState = res.state;
    this.saveCraftState();
    this.triggerPlayerInteractAnim();
    this.audio.playUpgrade();
    this.particles.emitBurst(this.controller.x, this.controller.y + 1.5, this.controller.z, 20, {
      colorHex: 0x61c4d9,
      speed: 3.0,
      upBias: 3.4,
      gravity: -4.2,
      scale: 1.1,
    });
    this.showToast(`Unlocked ${UPGRADES[upgradeId].name}!`, 3.2);
    this.emitHud();
  }

  resetProgress(): void {
    this.cancelCrafting(false);
    this.craftState = createInitialCraftState();
    this.saveCraftState();
    this.showToast('Workshop progress & ledger reset.');
    this.emitHud();
  }

  setMuted(muted: boolean): void {
    this.audio.unlock();
    this.audio.setMuted(muted);
    this.emitHud();
  }

  setVirtualMove(x: number, y: number, run?: boolean): void {
    this.controller.setVirtualMove(x, y, run);
  }

  setVirtualRun(run: boolean): void {
    this.controller.setVirtualRun(run);
  }

  applyTouchLookDelta(dx: number, dy: number): void {
    this.controller.applyLookDelta(dx, dy, true);
  }

  triggerInteract(): void {
    this.audio.unlock();
    this.controller.queueInteract();
  }

  triggerJump(): void {
    this.audio.unlock();
    this.controller.queueJump();
  }

  private updateTitleCamera(t: number): void {
    // Elevated postcard vista clear of foreground oak canopy: shows pink/blue evening sky,
    // low warm sun ahead, snowy plaza, parked car, fountain, and glass tower reflections!
    const sweep = Math.sin(t * 0.14) * 5;
    this.camera.position.set(-13 + sweep, 14.2 + Math.sin(t * 0.11) * 0.8, 39 + Math.cos(t * 0.12) * 2.5);
    this.camera.lookAt(10, 4.8, -22);
  }

  private syncTrafficObstacles(includePlayer: boolean): void {
    this.trafficObstacles.length = 0;
    if (includePlayer) {
      this.playerObstacle.x = this.controller.x;
      this.playerObstacle.z = this.controller.z;
      this.playerObstacle.radius = PLAYER_CONFIG.radius;
      this.trafficObstacles.push(this.playerObstacle);
    }
    for (let i = 0; i < this.npcColliders.length; i++) {
      const nc = this.npcColliders[i];
      this.trafficObstacles.push({ x: nc.x, z: nc.z, radius: nc.r });
    }
  }

  private updatePedestrians(dt: number): void {
    const profile = QUALITY_PROFILES[this.resolvedQuality];
    const activeCount = Math.min(this.pedestrians.length, profile.pedestrianCount);
    const cx = this.camera.position.x;
    const cz = this.camera.position.z;
    const fwdX = -Math.sin(this.controller.camYaw);
    const fwdZ = -Math.cos(this.controller.camYaw);
    const isTitle = this.phase === 'title';
    const cars = this.traffic.getColliders();

    let playerCircle: CircleCollider | null = null;
    if (!isTitle) {
      this.playerCircle.x = this.controller.x;
      this.playerCircle.z = this.controller.z;
      this.playerCircle.r = PLAYER_CONFIG.radius;
      playerCircle = this.playerCircle;
    }

    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (i >= activeCount) {
        p.anchor.visible = false;
        continue;
      }

      // Build list of other active NPC circles (reused buffer)
      this.otherNpcBuf.length = 0;
      for (let j = 0; j < activeCount; j++) {
        if (j === i) continue;
        const o = this.pedestrians[j];
        this.otherNpcBuf.push({ x: o.x, z: o.z, r: o.radius });
      }

      const goal = p.path[p.segIdx];
      const res = stepNpcWithAvoidance({
        index: i,
        x: p.x,
        z: p.z,
        goalX: goal.x,
        goalZ: goal.z,
        speed: p.speed,
        radius: p.radius,
        waitTimer: p.waitTimer,
        dt,
        otherNpcs: this.otherNpcBuf,
        player: playerCircle,
        cars,
        aabbs: this.city.colliders,
        staticCircles: this.city.circleColliders,
        staticBoxes: this.city.staticBoxes,
        worldBound: WORLD_CONFIG.playableBound,
      });

      p.x = res.x;
      p.z = res.z;
      p.yaw = res.yaw;
      p.waitTimer = res.waitTimer;
      p.movedSpeed = res.movedSpeed;
      if (res.reachedGoal) {
        p.segIdx = (p.segIdx + 1) % p.path.length;
      }

      // Keep feet grounded cleanly across sidewalks and any road crossing
      const absX = Math.abs(p.x);
      const absZ = Math.abs(p.z);
      let onRoad = false;
      for (let r = 0; r < WORLD_CONFIG.roadCenters.length; r++) {
        const rc = Math.abs(WORLD_CONFIG.roadCenters[r]);
        if (Math.abs(absX - rc) < 6.5 || Math.abs(absZ - rc) < 6.5) {
          onRoad = true;
          break;
        }
      }
      const groundY = onRoad ? 0.02 : WORLD_CONFIG.sidewalkHeight;
      p.anchor.position.set(p.x, groundY, p.z);
      p.anchor.rotation.y = p.yaw;

      const dx = p.x - cx;
      const dz = p.z - cz;
      const distSq = dx * dx + dz * dz;
      const inRange = distSq < 56 * 56;
      // Fast behind-camera cull during gameplay (keep all visible during title sweep)
      const inFront = isTitle || distSq < 12 * 12 || dx * fwdX + dz * fwdZ > -2;
      const shouldShow = inRange && inFront;
      p.anchor.visible = shouldShow;
      if (!shouldShow) continue;

      // Throttle distant NPC skeletal updates (~20–30 Hz past 18m) to cut CPU skinning overhead
      p.animAccum += dt;
      const minStep = distSq > 18 * 18 ? 0.048 : 0.0;
      if (p.animAccum >= minStep) {
        const stepDt = Math.min(0.1, p.animAccum);
        p.animAccum = 0;
        const animSpeed = p.movedSpeed > 0.12 ? p.movedSpeed : 0;
        if (p.anime) {
          p.anime.update(stepDt, animSpeed, false);
        } else {
          p.animator.update(p.rig, stepDt, animSpeed, false, 0);
        }
      }
    }

    // Sync active NPC circle colliders for player collision & traffic braking
    this.npcColliders.length = 0;
    for (let i = 0; i < activeCount; i++) {
      const p = this.pedestrians[i];
      this.npcColliders.push({ x: p.x, z: p.z, r: p.radius });
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.ALREADY_SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    if (!this.webglLost) {
      this.shadowFrameCounter++;
      if (this.phase === 'title') {
        this.elapsed += dt;
        this.skyUniforms.uTime.value = this.elapsed;
        this.applyTimeOfDayLighting(dt);
        this.updatePedestrians(dt);
        this.syncTrafficObstacles(false);
        this.traffic.update(dt, this.trafficObstacles);
        this.wheelSnow.update(dt, this.traffic.getWheelStates(this.wheelBuf));
        this.particles.update(dt);
        this.syncContractBeaconPosition(this.elapsed);
        if (this.glbPlayer) {
          this.glbPlayer.update(dt, 0, false, 'idle');
        } else {
          this.playerAnim.update(this.playerRig, dt, 0, false, 0, 'idle');
        }
        this.updateTitleCamera(this.elapsed);
        this.updateFountainEffects(dt);
        this.city.petals.update(dt);
        if (this.renderer.shadowMap.enabled && (!this.lightingSettled || this.shadowFrameCounter % 4 === 0)) {
          this.renderer.shadowMap.needsUpdate = true;
        }
      } else if (this.phase === 'playing') {
        this.elapsed += dt;
        this.skyUniforms.uTime.value = this.elapsed;
        this.applyTimeOfDayLighting(dt);

        if (this.toastTimer > 0) {
          this.toastTimer = Math.max(0, this.toastTimer - dt);
          if (this.toastTimer === 0) this.toastMessage = null;
        }

        // If player moves or jumps while crafting, interrupt cleanly with zero material loss
        if (this.isCrafting && (this.controller.hasMoveIntent() || this.controller.hasJumpIntent())) {
          this.cancelCrafting(true);
        }

        if (this.isCrafting) {
          this.craftElapsed += dt;
          this.controller.speed = 0;
          this.controller.forwardAccel = 0;
          this.controller.updateCamera(dt, this.camera, false, this.reducedMotion);
          const animEv = this.glbPlayer
            ? this.glbPlayer.update(dt, 0, false, 'work')
            : this.playerAnim.update(this.playerRig, dt, 0, false, 0, 'work', 0);
          if (animEv.hammerHit) {
            this.audio.playHammerTap();
            this.particles.emitBurst(this.controller.x - 0.6, this.controller.y + 0.95, this.controller.z, 6, {
              colorHex: 0xd8b17b,
              speed: 1.7,
              upBias: 1.8,
              spread: 0.3,
              scale: 0.75,
              life: 0.5,
            });
          }

          const duration = getCraftDuration(this.craftState, this.craftingProductId);
          if (this.craftElapsed >= duration) {
            const finishedId = this.craftingProductId;
            this.isCrafting = false;
            this.craftElapsed = 0;
            this.playerAnim.resetWorkCycle();
            this.glbPlayer?.resetWorkCycle();
            const res = completeCraftProduct(this.craftState, finishedId);
            if (res.changed) {
              const p = PRODUCTS[finishedId];
              this.craftState = res.state;
              this.saveCraftState();
              this.audio.playCoin();
              this.particles.emitBurst(this.controller.x, this.controller.y + 1.35, this.controller.z, 16, {
                colorHex: 0xf4c462,
                speed: 2.5,
                upBias: 3.0,
                scale: 0.95,
              });
              this.showToast(`${p.name} ready! (-$${p.hardwareCost}, -${p.oakCost} Oak${p.steelCost ? `, -${p.steelCost} Steel` : ''})`);
            } else {
              this.showToast(res.reason ?? 'Could not complete crafting.');
            }
            this.emitHud();
          }
        } else {
          this.controller.updateSimulation(
            dt,
            this.city.colliders,
            this.playerRoot,
            this.traffic.getColliders(),
            this.city.circleColliders,
            this.city.staticBoxes,
            this.npcColliders,
          );
          this.controller.updateCamera(dt, this.camera, false, this.reducedMotion);

          if (this.controller.justJumped) {
            this.audio.playJump();
            this.particles.emitBurst(this.controller.x, this.controller.y + 0.08, this.controller.z, 5, {
              colorHex: 0xddd6c9,
              speed: 1.4,
              upBias: 0.7,
              spread: 0.35,
              scale: 0.65,
              life: 0.38,
            });
          } else if (this.controller.justLanded) {
            this.audio.playLand();
            this.particles.emitBurst(this.controller.x, this.controller.y + 0.06, this.controller.z, 6, {
              colorHex: 0xd5cebf,
              speed: 1.6,
              upBias: 0.45,
              spread: 0.42,
              scale: 0.7,
              life: 0.42,
            });
          }

          const animEv = this.glbPlayer
            ? this.glbPlayer.update(
                dt,
                this.controller.speed,
                this.controller.running,
                undefined,
                !this.controller.grounded,
                this.controller.airHeight,
              )
            : this.playerAnim.update(
                this.playerRig,
                dt,
                this.controller.speed,
                this.controller.running,
                this.controller.turnRate,
                undefined,
                this.controller.forwardAccel,
              );
          if (animEv.stepHit && this.controller.grounded) {
            this.audio.playFootstep(this.controller.running);
          }
        }

        this.updatePedestrians(dt);
        this.syncTrafficObstacles(true);
        this.traffic.update(dt, this.trafficObstacles);
        this.wheelSnow.update(dt, this.traffic.getWheelStates(this.wheelBuf));

        // Ambient fountain crest mist sparkles (only when within 55m of Civic Plaza fountain)
        this.mistTimer += dt;
        const distToPlazaSq =
          this.controller.x * this.controller.x + this.controller.z * this.controller.z;
        if (this.mistTimer >= 0.36) {
          this.mistTimer = 0;
          if (distToPlazaSq < 55 * 55) {
            this.particles.emitBurst(0, 4.9, 0, 2, {
              colorHex: 0xecf8ff,
              speed: 1.05,
              upBias: 1.65,
              spread: 0.65,
              gravity: -3.2,
              scale: 0.7,
              life: 0.9,
            });
          }
        }
        this.particles.update(dt);

        // Snap directional shadow frustum to a 2m grid and throttle shadow redraws
        const pal = TIME_PALETTES[this.timeOfDay];
        const snapX = Math.round(this.controller.x * 0.5) * 2;
        const snapZ = Math.round(this.controller.z * 0.5) * 2;
        const shadowMoved =
          !(Math.abs(snapX - this.lastShadowX) < 2) ||
          !(Math.abs(snapZ - this.lastShadowZ) < 2);
        if (shadowMoved || !this.lightingSettled) {
          this.sunLight.position.set(
            snapX + pal.sunOffset[0],
            pal.sunOffset[1],
            snapZ + pal.sunOffset[2],
          );
          this.sunLight.target.position.set(snapX, 0, snapZ);
        }
        if (
          this.renderer.shadowMap.enabled &&
          (shadowMoved ||
            !this.lightingSettled ||
            (this.controller.speed > 0.25 && this.shadowFrameCounter % 6 === 0) ||
            this.shadowFrameCounter % 18 === 0)
        ) {
          this.lastShadowX = snapX;
          this.lastShadowZ = snapZ;
          this.renderer.shadowMap.needsUpdate = true;
        }

        // Update chunk streaming & distant landmark locator tags around player
        const profile = QUALITY_PROFILES[this.resolvedQuality];
        this.activeChunks = this.city.updateStreaming(
          this.controller.x,
          this.controller.z,
          profile.chunkRadius,
        );
        this.city.updateLandmarkMarkers(this.controller.x, this.controller.z);

        // Animate fountain ripples, overflow waterfall curtain, aerated plume & falling sakura petals
        this.updateFountainEffects(dt);
        this.city.petals.update(dt);

        // Rotating contract beacon & grounded nearest-landmark ring
        this.syncContractBeaconPosition(this.elapsed);
        const near = findNearestLandmark(this.controller.x, this.controller.z, LANDMARKS);
        if (near) {
          this.beaconRing.visible = true;
          if (this.lastBeaconLandmarkId !== near.landmark.id) {
            this.lastBeaconLandmarkId = near.landmark.id;
            this.beaconRing.position.set(near.landmark.x, WORLD_CONFIG.sidewalkHeight + 0.04, near.landmark.z);
            (this.beaconRing.material as THREE.MeshBasicMaterial).color.set(near.landmark.accentHex);
          }
          const s = 1 + Math.sin(this.elapsed * 3.0) * 0.08;
          this.beaconRing.scale.set(s, 1, s);
        } else {
          this.beaconRing.visible = false;
          this.lastBeaconLandmarkId = null;
        }

        if (this.controller.consumeInteract() && near) {
          this.triggerPlayerInteractAnim();
          this.audio.playInteract();
          this.onInteractLandmark(near.landmark);
        }

        // Adaptive DPR guard: step pixel ratio down to 1 swiftly if sustained frame time lags
        if (!this.isSoftwareGl && !this.dprThrottled && this.renderer.getPixelRatio() > 1) {
          const clampedMs = Math.min(100, Math.max(1, rawDt * 1000));
          this.smoothedFrameMs = this.smoothedFrameMs * 0.94 + clampedMs * 0.06;
          if (this.smoothedFrameMs > 28) {
            this.slowFrameDuration += dt;
            if (this.slowFrameDuration >= 1.4) {
              this.dprThrottled = true;
              this.handleResize();
            }
          } else {
            this.slowFrameDuration = Math.max(0, this.slowFrameDuration - dt * 0.5);
          }
        }
      } else if (this.phase === 'paused' && !this.lightingSettled) {
        this.applyTimeOfDayLighting(dt);
      }

      if (this.phase !== 'paused' || !this.lightingSettled) {
        this.volumetrics.update(this.elapsed, this.skyUniforms.uSunDir.value, this.sunLight.color);
        this.city.updateSnowSSS(this.skyUniforms.uSunDir.value, this.sunLight.color);
        // Planar reflection pass from below the ice plane BEFORE main EffectComposer pass
        this.city.frozenLake.renderReflection(
          this.renderer,
          this.scene,
          this.camera,
          this.skyUniforms.uSunDir.value,
          this.sunLight.color,
          this.elapsed,
        );
        let focus: THREE.Vector3 | null = null;
        let motionStrength = 0.04; // Keep title sweep crystal sharp like a film postcard
        if (this.phase === 'playing') {
          this.sharpFocusVec.set(this.playerRoot.position.x, this.playerRoot.position.y + 1.1, this.playerRoot.position.z);
          focus = this.sharpFocusVec;
          const speedRatio = Math.min(1, this.controller.speed / PLAYER_CONFIG.runSpeed);
          motionStrength = 0.14 + speedRatio * 0.44;
        }
        this.filmPipeline.updateMotion(
          this.camera,
          focus,
          this.elapsed,
          0.96,
          motionStrength,
        );
        this.filmPipeline.render();
      }
    }

    // Throttle React HUD updates to <= 8 Hz
    this.hudEmitTimer += dt;
    if (this.hudEmitTimer >= 0.125) {
      this.hudEmitTimer = 0;
      this.emitHud();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private emitHud(): void {
    const dist = findDistrictAt(this.controller.x, this.controller.z, DISTRICTS);
    const near = findNearestLandmark(this.controller.x, this.controller.z, LANDMARKS);
    this.onHudUpdate({
      phase: this.phase,
      districtName: dist.name,
      districtShort: dist.shortLabel,
      districtAccent: dist.accentHex,
      compass: yawToCompassLabel(this.controller.camYaw),
      playerX: Math.round(this.controller.x),
      playerZ: Math.round(this.controller.z),
      playerYaw: this.controller.yaw,
      speed: this.controller.speed,
      running: this.controller.running,
      nearbyLandmark: near ? near.landmark : null,
      activeChunks: this.activeChunks,
      resolvedQuality: this.resolvedQuality,
      qualityPreset: this.qualityPreset,
      muted: this.audio.isMuted(),
      isSoftwareGl: this.isSoftwareGl,
      webglLost: this.webglLost,
      craftState: this.craftState,
      isCrafting: this.isCrafting,
      craftingProductId: this.craftingProductId,
      craftProgress: this.isCrafting
        ? Math.min(1, this.craftElapsed / getCraftDuration(this.craftState, this.craftingProductId))
        : 0,
      timeOfDay: this.timeOfDay,
      toastMessage: this.toastMessage,
    });
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();

    window.removeEventListener('keydown', this.controller.handleKeyDown);
    window.removeEventListener('keyup', this.controller.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.controller.handlePointerDown);
    window.removeEventListener('pointermove', this.controller.handlePointerMove);
    window.removeEventListener('pointerup', this.controller.handlePointerUp);
    canvas.removeEventListener('wheel', this.controller.handleWheel);
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.city.dispose();
    this.traffic.dispose();
    this.wheelSnow.dispose();
    this.volumetrics.dispose();
    this.filmPipeline.dispose();
    this.particles.dispose();
    this.glbPlayer?.dispose();
    this.playerRig.dispose();
    for (const p of this.pedestrians) {
      p.anime?.dispose();
      p.rig.dispose();
    }
    this.animePack?.dispose();
    this.externalPack?.dispose();
    this.naturePack?.dispose();
    this.disposeRealTextures?.();
    this.mats.dispose();
    this.textures.dispose();
    this.skyEnvRT?.dispose();
    this.urbanHdriRT?.dispose();
    this.skyDome.geometry.dispose();
    (this.skyDome.material as THREE.Material).dispose();
    this.beaconRing.geometry.dispose();
    (this.beaconRing.material as THREE.Material).dispose();
    this.contractBeacon.geometry.dispose();
    (this.contractBeacon.material as THREE.Material).dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}
