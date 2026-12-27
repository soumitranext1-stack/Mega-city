import {
  type ColliderAABB,
  type DistrictMeta,
  type DynamicBoxCollider,
  type LandmarkDef,
  type QualityPreset,
  type ResolvedQuality,
} from './config';

/** Returns a deterministic chunk key for grid cell (cx, cz). */
export function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

/** Converts world coordinate (x, z) to chunk grid indices. */
export function worldToChunk(
  x: number,
  z: number,
  chunkSize: number,
): { cx: number; cz: number } {
  return {
    cx: Math.floor(x / chunkSize),
    cz: Math.floor(z / chunkSize),
  };
}

/** Computes the set of active chunk keys within Chebyshev radius around player. */
export function computeActiveChunks(
  playerX: number,
  playerZ: number,
  chunkSize: number,
  radius: number,
  availableKeys: Iterable<string>,
): Set<string> {
  const { cx, cz } = worldToChunk(playerX, playerZ, chunkSize);
  const active = new Set<string>();
  for (const key of availableKeys) {
    const [sx, sz] = key.split(',').map(Number);
    if (Math.abs(sx - cx) <= radius && Math.abs(sz - cz) <= radius) {
      active.add(key);
    }
  }
  return active;
}

/** Shortest signed angle delta in [-PI, PI]. */
export function shortestAngleDelta(current: number, target: number): number {
  let diff = (target - current) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/** Frame-rate independent exponential damping toward target. */
export function dampValue(
  current: number,
  target: number,
  lambda: number,
  dt: number,
): number {
  const factor = 1 - Math.exp(-lambda * Math.max(0, dt));
  return current + (target - current) * factor;
}

/** Smoothly damps an angle along the shortest arc. */
export function dampAngle(
  current: number,
  target: number,
  lambda: number,
  dt: number,
): number {
  const delta = shortestAngleDelta(current, target);
  const factor = 1 - Math.exp(-lambda * Math.max(0, dt));
  return current + delta * factor;
}

/** Resolves a circle-vs-AABB overlap and clamps inside playable world bounds. */
export function resolveCircleCollisions(
  x: number,
  z: number,
  radius: number,
  colliders: readonly ColliderAABB[],
  worldBound: number,
): { x: number; z: number; collided: boolean } {
  let rx = Math.max(-worldBound + radius, Math.min(worldBound - radius, x));
  let rz = Math.max(-worldBound + radius, Math.min(worldBound - radius, z));
  let collided = rx !== x || rz !== z;

  for (let i = 0; i < colliders.length; i++) {
    const box = colliders[i];
    const closestX = Math.max(box.minX, Math.min(box.maxX, rx));
    const closestZ = Math.max(box.minZ, Math.min(box.maxZ, rz));
    const dx = rx - closestX;
    const dz = rz - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq < radius * radius) {
      collided = true;
      if (distSq > 1e-6) {
        const dist = Math.sqrt(distSq);
        const push = radius - dist;
        rx += (dx / dist) * push;
        rz += (dz / dist) * push;
      } else {
        // Inside AABB fallback: push out along nearest face.
        const left = Math.abs(rx - box.minX);
        const right = Math.abs(box.maxX - rx);
        const top = Math.abs(rz - box.minZ);
        const bottom = Math.abs(box.maxZ - rz);
        const minPen = Math.min(left, right, top, bottom);
        if (minPen === left) rx = box.minX - radius;
        else if (minPen === right) rx = box.maxX + radius;
        else if (minPen === top) rz = box.minZ - radius;
        else rz = box.maxZ + radius;
      }
    }
  }

  return { x: rx, z: rz, collided };
}

/**
 * Resolves a circle-vs-oriented-box (OBB) overlap against moving vehicles.
 * Local box forward (+Z) is rotated by yaw where cos = cos(yaw), sin = sin(yaw).
 */
export function resolveCircleOBBs(
  x: number,
  z: number,
  radius: number,
  boxes: readonly DynamicBoxCollider[],
  worldBound: number,
): { x: number; z: number; collided: boolean } {
  let rx = x;
  let rz = z;
  let collided = false;

  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const relX = rx - b.x;
    const relZ = rz - b.z;
    // Rotate world offset into vehicle local frame (inverse of Three.js Y rotation)
    const lx = relX * b.cos - relZ * b.sin;
    const lz = relX * b.sin + relZ * b.cos;

    const cx = Math.max(-b.halfW, Math.min(b.halfW, lx));
    const cz = Math.max(-b.halfL, Math.min(b.halfL, lz));
    const dx = lx - cx;
    const dz = lz - cz;
    const distSq = dx * dx + dz * dz;

    if (distSq < radius * radius) {
      collided = true;
      let pushLX = 0;
      let pushLZ = 0;
      if (distSq > 1e-6) {
        const dist = Math.sqrt(distSq);
        const push = radius - dist;
        pushLX = (dx / dist) * push;
        pushLZ = (dz / dist) * push;
      } else {
        // Inside vehicle hull fallback: eject out along nearest side/bumper
        const penX = b.halfW - Math.abs(lx) + radius;
        const penZ = b.halfL - Math.abs(lz) + radius;
        if (penX < penZ) {
          pushLX = lx >= 0 ? penX : -penX;
        } else {
          pushLZ = lz >= 0 ? penZ : -penZ;
        }
      }
      // Rotate push vector back to world XZ
      rx += pushLX * b.cos + pushLZ * b.sin;
      rz += -pushLX * b.sin + pushLZ * b.cos;
    }
  }

  if (collided) {
    rx = Math.max(-worldBound + radius, Math.min(worldBound - radius, rx));
    rz = Math.max(-worldBound + radius, Math.min(worldBound - radius, rz));
  }
  return { x: rx, z: rz, collided };
}

/** Returns the active district metadata containing (x, z), falling back to first district. */
export function findDistrictAt(
  x: number,
  z: number,
  districts: readonly DistrictMeta[],
): DistrictMeta {
  for (let i = 0; i < districts.length; i++) {
    const d = districts[i];
    if (x >= d.minX && x <= d.maxX && z >= d.minZ && z <= d.maxZ) {
      return d;
    }
  }
  return districts[0];
}

/** Returns the nearest interactable landmark within range, or null. */
export function findNearestLandmark(
  x: number,
  z: number,
  landmarks: readonly LandmarkDef[],
): { landmark: LandmarkDef; distance: number } | null {
  let best: LandmarkDef | null = null;
  let bestDistSq = Infinity;
  for (let i = 0; i < landmarks.length; i++) {
    const lm = landmarks[i];
    const dx = x - lm.x;
    const dz = z - lm.z;
    const distSq = dx * dx + dz * dz;
    if (distSq <= lm.radius * lm.radius && distSq < bestDistSq) {
      bestDistSq = distSq;
      best = lm;
    }
  }
  return best ? { landmark: best, distance: Math.sqrt(bestDistSq) } : null;
}

/** Converts world camera yaw to human compass heading (N, NE, E, SE, S, SW, W, NW). */
export function yawToCompassLabel(yawRadians: number): string {
  // Forward in Three.js when yaw = 0 looks toward -Z (North = 0°)
  const deg = (((-yawRadians * 180) / Math.PI) % 360 + 360) % 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(deg / 45) % 8];
}

/** Resolves "auto" graphics quality based on hardware profile & software GL guard. */
export function resolveQualityPreset(
  preset: QualityPreset,
  options: { isSoftwareGl: boolean; isTouchDevice: boolean; hardwareCores: number },
): ResolvedQuality {
  if (preset !== 'auto') return preset;
  if (options.isSoftwareGl) return 'low';
  if (options.isTouchDevice && options.hardwareCores <= 4) return 'low';
  // Keep auto conservative so 8-core phones & integrated laptops stay silky smooth
  return 'balanced';
}

/** Computes horizontal movement vector relative to camera yaw (right-handed Y-up). */
export function computeCameraRelativeMove(
  inputX: number,
  inputY: number,
  cameraYaw: number,
): { x: number; z: number; magnitude: number } {
  const rawMag = Math.hypot(inputX, inputY);
  if (rawMag < 1e-4) return { x: 0, z: 0, magnitude: 0 };
  const mag = Math.min(1, rawMag);
  const nx = inputX / rawMag;
  const ny = inputY / rawMag;
  // Screen-up (inputY < 0 or forward = +1 depending on convention):
  // Here inputY = +1 means forward (W / joystick up), inputX = +1 means right (D / joystick right).
  const sinY = Math.sin(cameraYaw);
  const cosY = Math.cos(cameraYaw);
  const forwardX = -sinY;
  const forwardZ = -cosY;
  const rightX = cosY;
  const rightZ = -sinY;
  return {
    x: (forwardX * ny + rightX * nx) * mag,
    z: (forwardZ * ny + rightZ * nx) * mag,
    magnitude: mag,
  };
}
