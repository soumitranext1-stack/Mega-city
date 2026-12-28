/**
 * Pure deterministic math for the infinite Alpine terrain, ridged mountain peaks,
 * lakeside basin, slope-based biome weights, and endless chunk streaming grid.
 * Zero Three.js / DOM imports so Node unit tests run directly.
 */

export const ALPINE_CONFIG = {
  /** Mega City flat square plateau half-extent (city roads/buildings sit inside ±244). */
  cityHalfExtent: 244,
  /** Width of smooth blend from city plateau into rolling foothills/mountains. */
  cityBlendWidth: 46,
  /** World water level for the hero Alpine Lake & shoreline wet-stone band. */
  waterLevel: -1.6,
  /** Center and radii of the hero Alpine Lake framing the northern valley. */
  lakeCenterX: 0,
  lakeCenterZ: -332,
  lakeRadiusX: 60,
  lakeRadiusZ: 44,
  /** Waterfall impact zone on the north shore directly beneath the vertical cliff. */
  waterfallX: -12,
  waterfallZ: -372,
  /** Infinite procedural chunk streaming cell size (meters). */
  chunkSize: 80,
  /** Number of infinite terrain chunks streamed outward around the player (radius 3 => 7x7 grid). */
  streamRadius: 3,
} as const;

export interface SurfaceWeights {
  snow: number;
  rock: number;
  moss: number;
  grass: number;
  wetStone: number;
}

function fract(x: number): number {
  return x - Math.floor(x);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Deterministic 2D hash in [0, 1). */
export function alpineHash2(x: number, y: number): number {
  return fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453123);
}

/** Smooth 2D value noise in [0, 1]. */
export function alpineNoise2(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = alpineHash2(ix, iy);
  const b = alpineHash2(ix + 1, iy);
  const c = alpineHash2(ix, iy + 1);
  const d = alpineHash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** Soft fractal Brownian motion in [0, 1] for rolling hills and gullies. */
export function alpineFbm2(x: number, y: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * alpineNoise2(x * freq, y * freq);
    norm += amp;
    // Slight domain rotation reduces axis-aligned grid artifacts
    const nx = x * 0.866 - y * 0.5;
    const ny = x * 0.5 + y * 0.866;
    x = nx;
    y = ny;
    amp *= 0.5;
    freq *= 2.04;
  }
  return norm > 0 ? sum / norm : 0;
}

/**
 * Ridged multifractal noise in [0, 1] producing sharp alpine ridges, crests, and V-shaped gullies
 * rather than smooth rounded bumps.
 */
export function ridgedFbm2(x: number, y: number, octaves = 5): number {
  let sum = 0;
  let amp = 0.55;
  let weight = 1.0;
  let norm = 0;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    let n = alpineNoise2(x * freq, y * freq);
    // Sharp crease at 0.5 -> inverted ridge peak
    n = 1.0 - Math.abs(n * 2.0 - 1.0);
    n = n * n;
    n *= weight;
    weight = Math.max(0.18, Math.min(1.0, n * 1.85));
    sum += n * amp;
    norm += amp;
    const nx = x * 0.8 - y * 0.6;
    const ny = x * 0.6 + y * 0.8;
    x = nx;
    y = ny;
    amp *= 0.48;
    freq *= 2.11;
  }
  return norm > 0 ? sum / norm : 0;
}

/**
 * Samples deterministic infinite alpine terrain height at any world (x, z).
 * - Flat city plateau inside Mega City (|x|, |z| <= 244)
 * - Hero Alpine Lake basin carved smoothly below WATER_LEVEL north of the city
 * - Soft fractal foothills blending into dramatic sharp ridged mountain peaks infinitely outward
 */
export function sampleAlpineHeight(x: number, z: number): {
  height: number;
  ridge: number;
  inLake: boolean;
} {
  const half = ALPINE_CONFIG.cityHalfExtent;
  const blend = ALPINE_CONFIG.cityBlendWidth;

  // Distance outside the square Mega City plateau
  const edgeDx = Math.max(0, Math.abs(x) - half);
  const edgeDz = Math.max(0, Math.abs(z) - half);
  const cityDist = Math.hypot(edgeDx, edgeDz);
  if (cityDist <= 0.001) {
    return { height: 0, ridge: 0, inLake: false };
  }
  const cityMask = smoothstep(0, blend, cityDist);

  // Soft fractal rolling hills + micro gully erosion
  const hills = alpineFbm2(x * 0.0055 + 4.2, z * 0.0055 - 2.7, 4);
  const gullies = Math.abs(alpineFbm2(x * 0.019 - 7.1, z * 0.019 + 3.5, 3) - 0.5) * 2.0;

  // Sharp ridged multifractal mountain peaks
  const ridge = ridgedFbm2(x * 0.0038 + 11.3, z * 0.0038 + 6.9, 5);
  const ridgeDetail = ridgedFbm2(x * 0.014 - 3.4, z * 0.014 + 9.2, 3);

  // Mountain amplitude grows nicely past the foothills into dramatic infinite alpine ranges
  const mountainRamp = smoothstep(35, 195, cityDist);
  let h =
    (hills - 0.34) * 18.0 +
    Math.pow(ridge, 1.35) * (24.0 + mountainRamp * 72.0) +
    ridgeDetail * (4.0 + mountainRamp * 12.0) -
    (1.0 - gullies) * (3.5 + mountainRamp * 8.0);

  // Hero northern alpine valley & lake basin (x ~ 0, z ~ -332)
  const ldx = (x - ALPINE_CONFIG.lakeCenterX) / ALPINE_CONFIG.lakeRadiusX;
  const ldz = (z - ALPINE_CONFIG.lakeCenterZ) / ALPINE_CONFIG.lakeRadiusZ;
  const shoreWarp = (alpineFbm2(x * 0.032 + 2.1, z * 0.032 - 5.4, 3) - 0.5) * 0.24;
  const lakeEllip = Math.hypot(ldx, ldz) + shoreWarp;

  let inLake = false;
  if (lakeEllip < 1.65) {
    // Flatten gentle grassy meadow & shoreline around the lake so cabin/dock/trees ground cleanly
    const meadowMask = 1.0 - smoothstep(0.92, 1.65, lakeEllip);
    const meadowHeight = 1.4 + (hills - 0.5) * 2.8;
    h = h * (1.0 - meadowMask) + meadowHeight * meadowMask;

    // Carve lake bowl down to -6.8m below waterline (-1.6m)
    if (lakeEllip < 1.08) {
      const bowl = 1.0 - smoothstep(0.28, 1.08, lakeEllip);
      const bedNoise = (alpineFbm2(x * 0.08, z * 0.08, 3) - 0.5) * 1.1;
      const bedY = ALPINE_CONFIG.waterLevel - 0.4 - bowl * 4.8 + bedNoise * (0.4 + bowl * 0.6);
      const carveT = 1.0 - smoothstep(0.84, 1.08, lakeEllip);
      h = h * (1.0 - carveT) + bedY * carveT;
      if (h < ALPINE_CONFIG.waterLevel) inLake = true;
    }
  }

  // Raised alpine cliff shelf behind the north waterfall edge (z < -374), low enough for ridged peaks to soar behind it!
  if (z < -362 && Math.abs(x + 12) < 92) {
    const xFade = 1.0 - smoothstep(38, 92, Math.abs(x + 12));
    const zRise = smoothstep(-366, -396, z);
    const summit = 22.0 + ridge * 26.0 + (hills - 0.5) * 8.0;
    const blendCliff = xFade * zRise;
    h = h * (1.0 - blendCliff) + Math.max(h, summit) * blendCliff;
  }

  // Keep a small flat landing apron for the lakeside timber cabin on the east shore
  const cabDx = x - 26;
  const cabDz = z - -304;
  const cabDist = Math.hypot(cabDx, cabDz);
  if (cabDist < 22) {
    const pad = 1.0 - smoothstep(9, 22, cabDist);
    h = h * (1.0 - pad) + 0.9 * pad;
  }

  return { height: h * cityMask, ridge, inLake };
}

/** Computes terrain surface normal via central finite difference. */
export function sampleAlpineNormal(x: number, z: number, step = 1.2): {
  x: number;
  y: number;
  z: number;
} {
  const hL = sampleAlpineHeight(x - step, z).height;
  const hR = sampleAlpineHeight(x + step, z).height;
  const hD = sampleAlpineHeight(x, z - step).height;
  const hU = sampleAlpineHeight(x, z + step).height;
  const nx = hL - hR;
  const ny = 2.0 * step;
  const nz = hD - hU;
  const invLen = 1.0 / Math.max(1e-6, Math.hypot(nx, ny, nz));
  return { x: nx * invLen, y: ny * invLen, z: nz * invLen };
}

/**
 * Classifies ground material weights by height and slope (normalY):
 * - Snow only on high, flat places
 * - Bare rock on steep walls
 * - Wet dark stones right at the waterline
 * - Moss & grass on gentle lower/mid slopes
 */
export function classifySurfaceWeights(
  height: number,
  normalY: number,
  waterLevel: number = ALPINE_CONFIG.waterLevel,
): SurfaceWeights {
  const relH = height - waterLevel;
  const flat = smoothstep(0.62, 0.88, normalY);
  const steep = 1.0 - smoothstep(0.45, 0.78, normalY);

  // Wet dark stone right around & just below the waterline
  const wetBand = 1.0 - smoothstep(0.0, 2.2, Math.abs(relH - 0.15));
  const submerged = smoothstep(0.4, -0.8, relH);
  const wetStone = Math.max(wetBand * 0.92, submerged);

  // Snow ONLY on high AND flat places
  const snowHeight = smoothstep(14.0, 31.0, relH);
  const snow = snowHeight * flat * (1.0 - wetStone);

  // Bare rock on steep walls & high jagged crests
  const highRock = smoothstep(18.0, 34.0, relH) * (1.0 - flat);
  const rock = Math.max(steep * 0.96, highRock) * (1.0 - wetStone * 0.75) * (1.0 - snow * 0.85);

  // Grass & moss on lower gentle slopes
  const vegBase = Math.max(0, 1.0 - wetStone - snow - rock);
  const mossFactor = smoothstep(0.55, 0.85, relH / 16.0);
  const moss = vegBase * (0.28 + mossFactor * 0.44);
  const grass = Math.max(0, vegBase - moss);

  const total = snow + rock + moss + grass + wetStone;
  if (total <= 1e-6) return { snow: 0, rock: 0, moss: 0, grass: 1, wetStone: 0 };
  return {
    snow: snow / total,
    rock: rock / total,
    moss: moss / total,
    grass: grass / total,
    wetStone: wetStone / total,
  };
}

/** Deterministic string key for an infinite terrain chunk grid cell. */
export function alpineChunkKey(cx: number, cz: number): string {
  return `a_${cx}_${cz}`;
}

/** Converts world (x, z) to infinite terrain chunk indices. */
export function worldToAlpineChunk(
  x: number,
  z: number,
  chunkSize: number = ALPINE_CONFIG.chunkSize,
): { cx: number; cz: number } {
  return {
    cx: Math.floor(x / chunkSize),
    cz: Math.floor(z / chunkSize),
  };
}

/**
 * Returns true if the given infinite chunk overlaps the central Mega City plateau
 * (so we skip spawning duplicate procedural mountains directly over downtown streets).
 */
export function isChunkInsideCityCore(
  cx: number,
  cz: number,
  chunkSize: number = ALPINE_CONFIG.chunkSize,
): boolean {
  const minX = cx * chunkSize;
  const maxX = minX + chunkSize;
  const minZ = cz * chunkSize;
  const maxZ = minZ + chunkSize;
  const coreHalf = ALPINE_CONFIG.cityHalfExtent - 16;
  return maxX > -coreHalf && minX < coreHalf && maxZ > -coreHalf && minZ < coreHalf;
}

/** Lists all infinite chunk coordinates within Chebyshev radius around the player. */
export function getInfiniteChunkCoords(
  playerX: number,
  playerZ: number,
  radius: number = ALPINE_CONFIG.streamRadius,
  chunkSize: number = ALPINE_CONFIG.chunkSize,
): Array<{ cx: number; cz: number; key: string }> {
  const center = worldToAlpineChunk(playerX, playerZ, chunkSize);
  const out: Array<{ cx: number; cz: number; key: string }> = [];
  for (let dz = -radius; dz <= radius; dz++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const cx = center.cx + dx;
      const cz = center.cz + dz;
      out.push({ cx, cz, key: alpineChunkKey(cx, cz) });
    }
  }
  return out;
}

/** Deterministic PRNG (Mulberry32) for repeatable per-chunk vegetation placement. */
export function createSeededRng(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
