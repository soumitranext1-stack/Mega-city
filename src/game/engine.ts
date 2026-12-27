import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ProceduralAudio } from './audio';
import {
  CAMERA_CONFIG,
  type GamePhase,
  type LandmarkDef,
  QUALITY_PROFILES,
  type QualityPreset,
  type ResolvedQuality,
  WORLD_CONFIG,
} from './config';
import {
  canCraftStool,
  completeCraftStool,
  type CraftState,
  createInitialCraftState,
  ECONOMY_CONFIG,
  gatherOak,
  parseCraftState,
  sellStool,
} from './economy';
import { createCityMaterials, type CityMaterials } from './materials';
import { CharacterAnimator } from './player/animations';
import {
  buildHumanoidCharacter,
  type HumanoidRig,
  NPC_PRESETS,
  PLAYER_APPEARANCE,
} from './player/character';
import { PlayerController } from './player/controller';
import {
  findDistrictAt,
  findNearestLandmark,
  resolveQualityPreset,
  yawToCompassLabel,
} from './rules';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import { buildMegaCity, type CityWorld } from './world/cityBuilder';
import { CITY_SPAWN, DISTRICTS, LANDMARKS, PEDESTRIAN_PATHS } from './world/districts';
import { TrafficSystem } from './world/traffic';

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
  craftProgress: number;
  toastMessage: string | null;
}

interface PedestrianAgent {
  rig: HumanoidRig;
  animator: CharacterAnimator;
  path: ReadonlyArray<{ x: number; z: number }>;
  segIdx: number;
  t: number;
  speed: number;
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

/** Creates a procedural Rayleigh/Mie daylight sky dome with soft drifting clouds. */
function createSkyDome(): { mesh: THREE.Mesh; uniforms: { uTime: { value: number } } } {
  const geo = new THREE.SphereGeometry(420, 28, 18);
  const uniforms = {
    uTopColor: { value: new THREE.Color(WORLD_CONFIG.skyZenithHex) },
    uHorizonColor: { value: new THREE.Color(WORLD_CONFIG.skyHorizonHex) },
    uSunDir: { value: new THREE.Vector3(0.48, 0.58, 0.65).normalize() },
    uTime: { value: 0 },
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
          p *= 2.02;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(uHorizonColor, uTopColor, pow(h, 0.55));

        // Mie horizon haze & crisp solar glow
        float sunAmt = max(dot(dir, uSunDir), 0.0);
        col += vec3(1.0, 0.94, 0.82) * pow(sunAmt, 14.0) * 0.22;
        col += vec3(1.0, 0.98, 0.92) * smoothstep(0.996, 0.9992, sunAmt) * 0.85;

        // Soft drifting cumulus wisps above horizon
        if (dir.y > 0.04) {
          vec2 uv = dir.xz / (dir.y + 0.18) * 1.4 + vec2(uTime * 0.012, uTime * 0.005);
          float n = fbm(uv);
          float cloudMask = smoothstep(0.48, 0.78, n) * smoothstep(0.04, 0.26, dir.y);
          vec3 cloudCol = mix(vec3(0.84, 0.89, 0.95), vec3(0.98, 0.97, 0.95), smoothstep(0.48, 0.82, n));
          col = mix(col, cloudCol, cloudMask * 0.62);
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
  private fog: THREE.FogExp2;
  private textures: ProceduralTextureSet;
  private mats: CityMaterials;
  private city: CityWorld;
  private traffic: TrafficSystem;
  private playerRig: HumanoidRig;
  private playerAnim = new CharacterAnimator();
  private controller = new PlayerController();
  private pedestrians: PedestrianAgent[] = [];
  private audio = new ProceduralAudio();
  private envRT: THREE.WebGLRenderTarget;
  private skyDome: THREE.Mesh;
  private skyUniforms: { uTime: { value: number } };
  private beaconRing: THREE.Mesh;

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
  private craftElapsed = 0;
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
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.setAttribute('data-testid', 'megacity-canvas');
    container.appendChild(this.renderer.domElement);

    // 2. Scene, Sky, Horizon-Matched Fog & Studio RoomEnvironment Reflections
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(WORLD_CONFIG.skyHorizonHex);
    this.fog = new THREE.FogExp2(WORLD_CONFIG.skyHorizonHex, 0.0034);
    this.scene.fog = this.fog;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    pmrem.dispose();

    const sky = createSkyDome();
    this.skyDome = sky.mesh;
    this.skyUniforms = sky.uniforms;
    this.scene.add(this.skyDome);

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

    // 4. Warm/Cool Daylight Lighting Rig (Key sun + Hemisphere + Cool Sky Rim Fill)
    const hemi = new THREE.HemisphereLight(
      WORLD_CONFIG.hemiSkyHex,
      WORLD_CONFIG.hemiGroundHex,
      0.62,
    );
    hemi.position.set(0, 120, 0);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(WORLD_CONFIG.sunColorHex, 1.92);
    this.sunLight.position.set(58, 88, 64);
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.028;
    this.sunLight.shadow.radius = 2.5;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const rimFill = new THREE.DirectionalLight(0xb7d4f0, 0.48);
    rimFill.position.set(-62, 46, -54);
    this.scene.add(rimFill);

    // 5. Procedural PBR textures & shared materials
    const maxAniso = this.isSoftwareGl
      ? 1
      : Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.textures = createProceduralTextures(maxAniso);
    this.mats = createCityMaterials(this.textures, this.isSoftwareGl);

    // 6. Build Chunk-Streamed 6-District City
    this.city = buildMegaCity(this.mats, maxAniso);
    this.scene.add(this.city.root);

    // 7. Traffic Pool
    this.traffic = new TrafficSystem(this.mats, 14);
    this.scene.add(this.traffic.group);

    // 8. Grounded Landmark Beacon Ring (guides eye to nearest interactable hub)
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

    // 9. Articulated Player Character
    this.playerRig = buildHumanoidCharacter(this.mats, PLAYER_APPEARANCE);
    this.scene.add(this.playerRig.root);
    this.controller.reset(CITY_SPAWN.x, CITY_SPAWN.z, CITY_SPAWN.yaw);
    this.playerRig.root.position.set(this.controller.x, this.controller.y, this.controller.z);
    this.playerRig.root.rotation.y = this.controller.yaw;

    // 10. Sidewalk NPC Pedestrians
    this.spawnPedestrians();

    // 11. Apply quality profile & pre-warm shaders on GPU
    this.applyQualityPreset('auto');
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // 12. Bind DOM listeners & ResizeObserver
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
    this.bindEvents();

    // 13. Set initial state (Title Live-World Tour or ?autostart=1)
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
    const total = 14;
    for (let i = 0; i < total; i++) {
      const preset = NPC_PRESETS[i % NPC_PRESETS.length];
      const path = PEDESTRIAN_PATHS[i % PEDESTRIAN_PATHS.length];
      const rig = buildHumanoidCharacter(this.mats, preset);
      const segIdx = i % path.length;
      const t = ((i * 0.37) % 1);
      const a = path[segIdx];
      const b = path[(segIdx + 1) % path.length];
      rig.root.position.set(
        a.x + (b.x - a.x) * t,
        WORLD_CONFIG.sidewalkHeight,
        a.z + (b.z - a.z) * t,
      );
      rig.root.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
      this.scene.add(rig.root);
      this.pedestrians.push({
        rig,
        animator: new CharacterAnimator(),
        path,
        segIdx,
        t,
        speed: 1.45 + (i % 4) * 0.22,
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
    const dpr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, profile.maxPixelRatio);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
  }

  applyQualityPreset(preset: QualityPreset): void {
    this.qualityPreset = preset;
    this.resolvedQuality = resolveQualityPreset(preset, {
      isSoftwareGl: this.isSoftwareGl,
      isTouchDevice: this.isTouchDevice,
      hardwareCores: navigator.hardwareConcurrency || 4,
    });
    const profile = QUALITY_PROFILES[this.resolvedQuality];
    const dpr = this.isSoftwareGl
      ? 1
      : Math.min(window.devicePixelRatio || 1, profile.maxPixelRatio);
    this.renderer.setPixelRatio(dpr);
    this.handleResize();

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
    }

    this.fog.density = profile.fogDensity;
    this.traffic.setActiveCount(profile.trafficCount);
    for (let i = 0; i < this.pedestrians.length; i++) {
      this.pedestrians[i].rig.root.visible = i < profile.pedestrianCount;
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
    this.playerRig.root.position.set(this.controller.x, this.controller.y, this.controller.z);
    this.playerRig.root.rotation.y = this.controller.yaw;
    this.controller.updateCamera(0.016, this.camera, true, this.reducedMotion);
    this.emitHud();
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
    this.playerAnim.triggerInteract();
    this.audio.playWoodPickup();
    this.showToast(`+${ECONOMY_CONFIG.oakBundleQty} Oak Planks loaded.`);
    this.emitHud();
  }

  startCraftStoolAction(): boolean {
    this.audio.unlock();
    if (this.isCrafting) return false;
    const check = canCraftStool(this.craftState);
    if (!check.ok) {
      this.showToast(check.reason ?? 'Cannot craft right now.');
      this.emitHud();
      return false;
    }
    this.isCrafting = true;
    this.craftElapsed = 0;
    this.playerAnim.resetWorkCycle();
    this.controller.clearHeldInputs();
    // Face workbench smoothly (-X west side of workshop courtyard)
    this.controller.yaw = -Math.PI * 0.5;
    this.playerRig.root.rotation.y = this.controller.yaw;
    this.showToast('Crafting Oak Stool… Move to cancel', ECONOMY_CONFIG.craftDurationSec);
    this.emitHud();
    return true;
  }

  cancelCrafting(showFeedback = true): void {
    if (!this.isCrafting) return;
    this.isCrafting = false;
    this.craftElapsed = 0;
    this.playerAnim.resetWorkCycle();
    if (showFeedback) {
      this.showToast('Crafting cancelled — materials kept.');
    }
    this.emitHud();
  }

  sellStoolAction(buyerLabel: string): void {
    this.audio.unlock();
    const res = sellStool(this.craftState, buyerLabel);
    if (!res.changed) {
      this.showToast(res.reason ?? 'Nothing to sell right now.');
      this.emitHud();
      return;
    }
    this.craftState = res.state;
    this.saveCraftState();
    this.playerAnim.triggerInteract();
    this.audio.playCoin();
    this.showToast(`Sold Oak Stool (+$${ECONOMY_CONFIG.stoolSalePrice}).`);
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

  private updateTitleCamera(t: number): void {
    // Postcard elevated sweep showing Master Craftsman, Fountain Plaza, Cafe Verde, Traffic & Skyline
    const sweep = Math.sin(t * 0.16) * 8;
    this.camera.position.set(16 + sweep, 11.4 + Math.sin(t * 0.11) * 1.1, 35 + Math.cos(t * 0.14) * 3);
    this.camera.lookAt(-4, 4.6, -14);
  }

  private updatePedestrians(dt: number): void {
    const profile = QUALITY_PROFILES[this.resolvedQuality];
    for (let i = 0; i < profile.pedestrianCount && i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      const a = p.path[p.segIdx];
      const b = p.path[(p.segIdx + 1) % p.path.length];
      const segLen = Math.max(0.1, Math.hypot(b.x - a.x, b.z - a.z));
      p.t += (p.speed * dt) / segLen;
      if (p.t >= 1) {
        p.t -= 1;
        p.segIdx = (p.segIdx + 1) % p.path.length;
      }
      const c = p.path[p.segIdx];
      const d = p.path[(p.segIdx + 1) % p.path.length];
      p.rig.root.position.set(
        c.x + (d.x - c.x) * p.t,
        WORLD_CONFIG.sidewalkHeight,
        c.z + (d.z - c.z) * p.t,
      );
      p.rig.root.rotation.y = Math.atan2(d.x - c.x, d.z - c.z);
      p.animator.update(p.rig, dt, p.speed, false, 0);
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
      if (this.phase === 'title') {
        this.elapsed += dt;
        this.skyUniforms.uTime.value = this.elapsed;
        this.traffic.update(dt);
        this.updatePedestrians(dt);
        this.playerAnim.update(this.playerRig, dt, 0, false, 0, 'idle');
        this.updateTitleCamera(this.elapsed);
        for (let i = 0; i < this.city.waterPlumes.length; i++) {
          const pl = this.city.waterPlumes[i];
          pl.scale.y = 0.94 + Math.sin(this.elapsed * 4.2 + i * 0.7) * 0.12;
        }
      } else if (this.phase === 'playing') {
        this.elapsed += dt;
        this.skyUniforms.uTime.value = this.elapsed;

        if (this.toastTimer > 0) {
          this.toastTimer = Math.max(0, this.toastTimer - dt);
          if (this.toastTimer === 0) this.toastMessage = null;
        }

        // If player moves while crafting, interrupt cleanly with zero material loss or duplicate reward
        if (this.isCrafting && this.controller.hasMoveIntent()) {
          this.cancelCrafting(true);
        }

        if (this.isCrafting) {
          this.craftElapsed += dt;
          this.controller.speed = 0;
          this.controller.forwardAccel = 0;
          this.controller.updateCamera(dt, this.camera, false, this.reducedMotion);
          const animEv = this.playerAnim.update(this.playerRig, dt, 0, false, 0, 'work', 0);
          if (animEv.hammerHit) this.audio.playHammerTap();

          if (this.craftElapsed >= ECONOMY_CONFIG.craftDurationSec) {
            this.isCrafting = false;
            this.craftElapsed = 0;
            this.playerAnim.resetWorkCycle();
            const res = completeCraftStool(this.craftState);
            if (res.changed) {
              this.craftState = res.state;
              this.saveCraftState();
              this.audio.playCoin();
              this.showToast(`Oak Stool ready! (-$${ECONOMY_CONFIG.craftHardwareCost}, -${ECONOMY_CONFIG.craftOakCost} Oak)`);
            } else {
              this.showToast(res.reason ?? 'Could not complete crafting.');
            }
            this.emitHud();
          }
        } else {
          this.controller.updateSimulation(dt, this.city.colliders, this.playerRig.root);
          this.controller.updateCamera(dt, this.camera, false, this.reducedMotion);

          const animEv = this.playerAnim.update(
            this.playerRig,
            dt,
            this.controller.speed,
            this.controller.running,
            this.controller.turnRate,
            undefined,
            this.controller.forwardAccel,
          );
          if (animEv.stepHit) this.audio.playFootstep(this.controller.running);
        }

        this.traffic.update(dt);
        this.updatePedestrians(dt);

        // Keep directional shadow frustum anchored tightly around player for razor-sharp shadows
        this.sunLight.position.set(this.controller.x + 42, 74, this.controller.z + 48);
        this.sunLight.target.position.set(this.controller.x, 0, this.controller.z);

        // Update chunk streaming around player
        const profile = QUALITY_PROFILES[this.resolvedQuality];
        this.activeChunks = this.city.updateStreaming(
          this.controller.x,
          this.controller.z,
          profile.chunkRadius,
        );

        // Animate fountain plume & arched jets gently
        for (let i = 0; i < this.city.waterPlumes.length; i++) {
          const pl = this.city.waterPlumes[i];
          pl.scale.y = 0.94 + Math.sin(this.elapsed * 4.2 + i * 0.7) * 0.12;
        }

        // Check landmark interaction cue & E press
        const near = findNearestLandmark(this.controller.x, this.controller.z, LANDMARKS);
        if (near) {
          this.beaconRing.visible = true;
          this.beaconRing.position.set(near.landmark.x, WORLD_CONFIG.sidewalkHeight + 0.04, near.landmark.z);
          const s = 1 + Math.sin(this.elapsed * 3.0) * 0.08;
          this.beaconRing.scale.set(s, 1, s);
        } else {
          this.beaconRing.visible = false;
        }

        if (this.controller.consumeInteract() && near) {
          this.playerAnim.triggerInteract();
          this.audio.playInteract();
          this.onInteractLandmark(near.landmark);
        }
      }

      this.renderer.render(this.scene, this.camera);
    }

    // Throttle React HUD updates to <= 10 Hz
    this.hudEmitTimer += dt;
    if (this.hudEmitTimer >= 0.1) {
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
      craftProgress: this.isCrafting
        ? Math.min(1, this.craftElapsed / ECONOMY_CONFIG.craftDurationSec)
        : 0,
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
    this.playerRig.dispose();
    for (const p of this.pedestrians) p.rig.dispose();
    this.mats.dispose();
    this.textures.dispose();
    this.envRT.dispose();
    this.skyDome.geometry.dispose();
    (this.skyDome.material as THREE.Material).dispose();
    this.beaconRing.geometry.dispose();
    (this.beaconRing.material as THREE.Material).dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}
