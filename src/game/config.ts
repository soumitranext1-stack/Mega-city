export type QualityPreset = 'auto' | 'low' | 'balanced' | 'high';
export type ResolvedQuality = 'low' | 'balanced' | 'high';
export type GamePhase = 'title' | 'playing' | 'paused';

export interface QualityProfile {
  label: string;
  maxPixelRatio: number;
  shadows: boolean;
  shadowMapSize: number;
  shadowFrustum: number;
  chunkRadius: number;
  fogDensity: number;
  trafficCount: number;
  pedestrianCount: number;
}

export const WORLD_CONFIG = {
  /** Total playable square extent (-120 to +120 on X and Z) */
  halfSize: 120,
  size: 240,
  /** Playable boundary clamp so the player stays inside the curb/promenade */
  playableBound: 108,
  /** Chunk streaming cell size (6x6 grid across 240m) */
  chunkSize: 40,
  /** Road dimensions */
  roadWidth: 12,
  sidewalkWidth: 3.5,
  sidewalkHeight: 0.12,
  /** Road centerlines along X and Z forming clean modern city blocks */
  roadCenters: [-80, 0, 80] as readonly number[],
  /** Player spawn on wide sunlit promenade facing Central Fountain & Downtown skyline */
  spawn: {
    x: -10,
    z: 36,
    yaw: Math.PI, // facing -Z toward Central Plaza & towering glass skyline
  },
  /** Horizon sky & fog match */
  skyHorizonHex: 0xdceaf4,
  skyZenithHex: 0x6ea6dc,
  sunColorHex: 0xfff0d4,
  hemiSkyHex: 0xb7d8f5,
  hemiGroundHex: 0x8d8272,
} as const;

export const PLAYER_CONFIG = {
  height: 1.78,
  radius: 0.42,
  walkSpeed: 4.8,
  runSpeed: 8.6,
  acceleration: 14,
  deceleration: 16,
  turnSpeed: 11,
  jumpVelocity: 6.8,
  gravity: 20.5,
  interactRadius: 6.2,
} as const;

export const CAMERA_CONFIG = {
  fov: 52,
  runFovBoost: 4.5,
  near: 0.25,
  far: 620,
  defaultDistance: 7.4,
  minDistance: 4.2,
  maxDistance: 13.5,
  defaultPitch: 0.34,
  minPitch: 0.12,
  maxPitch: 0.92,
  targetHeight: 1.52,
  followDamping: 8.5,
  lookSensitivity: 0.0046,
  touchLookSensitivity: 0.0055,
} as const;

export const QUALITY_PROFILES: Record<ResolvedQuality, QualityProfile> = {
  low: {
    label: 'Low (30 FPS Saver)',
    maxPixelRatio: 1,
    shadows: false,
    shadowMapSize: 512,
    shadowFrustum: 24,
    chunkRadius: 1,
    fogDensity: 0.0042,
    trafficCount: 5,
    pedestrianCount: 3,
  },
  balanced: {
    label: 'Balanced (Smooth HD)',
    maxPixelRatio: 1.15,
    shadows: true,
    shadowMapSize: 1024,
    shadowFrustum: 26,
    chunkRadius: 2,
    fogDensity: 0.0031,
    trafficCount: 7,
    pedestrianCount: 5,
  },
  high: {
    label: 'High (Cinematic)',
    maxPixelRatio: 1.35,
    shadows: true,
    shadowMapSize: 1024,
    shadowFrustum: 36,
    chunkRadius: 2,
    fogDensity: 0.0024,
    trafficCount: 10,
    pedestrianCount: 7,
  },
};

export interface DistrictMeta {
  id: string;
  name: string;
  shortLabel: string;
  accentHex: string;
  description: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface LandmarkDef {
  id: string;
  name: string;
  districtId: string;
  role: string;
  description: string;
  x: number;
  z: number;
  radius: number;
  accentHex: string;
  milestoneNote: string;
}

export interface ColliderAABB {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface DynamicBoxCollider {
  x: number;
  z: number;
  cos: number;
  sin: number;
  halfW: number;
  halfL: number;
}
