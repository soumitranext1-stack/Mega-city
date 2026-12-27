import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeActiveChunks,
  computeCameraRelativeMove,
  findDistrictAt,
  findNearestLandmark,
  resolveCircleCollisions,
  resolveCircleOBBs,
  resolveQualityPreset,
  shortestAngleDelta,
  worldToChunk,
  yawToCompassLabel,
} from './rules';

test('worldToChunk maps positive and negative world coordinates accurately', () => {
  assert.deepEqual(worldToChunk(0, 0, 40), { cx: 0, cz: 0 });
  assert.deepEqual(worldToChunk(39.9, -0.1, 40), { cx: 0, cz: -1 });
  assert.deepEqual(worldToChunk(-40, 80, 40), { cx: -1, cz: 2 });
});

test('computeActiveChunks returns only chunks within Chebyshev radius', () => {
  const keys = ['-1,-1', '0,0', '1,0', '2,0', '0,3'];
  const active = computeActiveChunks(10, 10, 40, 1, keys);
  assert.equal(active.has('-1,-1'), true);
  assert.equal(active.has('0,0'), true);
  assert.equal(active.has('1,0'), true);
  assert.equal(active.has('2,0'), false);
  assert.equal(active.has('0,3'), false);
});

test('resolveCircleCollisions pushes player smoothly off AABB and clamps to world bound', () => {
  const colliders = [{ minX: 0, maxX: 10, minZ: 0, maxZ: 10 }];
  const hit = resolveCircleCollisions(-0.2, 5, 0.5, colliders, 100);
  assert.equal(hit.collided, true);
  assert.ok(Math.abs(hit.x - -0.5) < 1e-4);
  assert.equal(hit.z, 5);

  const clamped = resolveCircleCollisions(120, -150, 0.5, [], 100);
  assert.equal(clamped.collided, true);
  assert.equal(clamped.x, 99.5);
  assert.equal(clamped.z, -99.5);
});

test('resolveCircleOBBs pushes player out of rotated and moving vehicles', () => {
  const yaw = Math.PI * 0.5;
  const car = {
    x: 10,
    z: 0,
    cos: Math.cos(yaw),
    sin: Math.sin(yaw),
    halfW: 1.0,
    halfL: 2.4,
  };
  // Car rotated 90 deg spans ~X:[7.6, 12.4], Z:[-1.0, 1.0]
  const sideHit = resolveCircleOBBs(10, 1.1, 0.42, [car], 100);
  assert.equal(sideHit.collided, true);
  assert.ok(sideHit.z >= 1.41);

  const insideHit = resolveCircleOBBs(10, 0.3, 0.42, [car], 100);
  assert.equal(insideHit.collided, true);
  assert.ok(Math.abs(insideHit.z) >= 1.4);

  const miss = resolveCircleOBBs(10, 5, 0.42, [car], 100);
  assert.equal(miss.collided, false);
  assert.equal(miss.z, 5);
});

test('shortestAngleDelta wraps across PI boundary correctly', () => {
  const delta = shortestAngleDelta(Math.PI - 0.1, -Math.PI + 0.1);
  assert.ok(Math.abs(delta - 0.2) < 1e-6);
});

test('findDistrictAt and findNearestLandmark locate matching entries', () => {
  const districts = [
    {
      id: 'plaza',
      name: 'Central Plaza',
      shortLabel: 'Plaza',
      accentHex: '#C5A25D',
      description: 'Center',
      minX: -20,
      maxX: 20,
      minZ: -20,
      maxZ: 20,
    },
    {
      id: 'workshop',
      name: 'Artisan Quarter',
      shortLabel: 'Artisan',
      accentHex: '#D4822A',
      description: 'Workshops',
      minX: -80,
      maxX: -20,
      minZ: 20,
      maxZ: 80,
    },
  ];
  assert.equal(findDistrictAt(0, 0, districts).id, 'plaza');
  assert.equal(findDistrictAt(-40, 40, districts).id, 'workshop');

  const landmarks = [
    {
      id: 'bench',
      name: 'Joinery Bench',
      districtId: 'workshop',
      role: 'Workshop',
      description: 'Bench',
      x: -40,
      z: 40,
      radius: 6,
      accentHex: '#D4822A',
      milestoneNote: 'M3',
    },
  ];
  assert.equal(findNearestLandmark(-42, 41, landmarks)?.landmark.id, 'bench');
  assert.equal(findNearestLandmark(0, 0, landmarks), null);
});

test('computeCameraRelativeMove moves forward along camera direction', () => {
  const north = computeCameraRelativeMove(0, 1, 0);
  assert.ok(Math.abs(north.x) < 1e-6);
  assert.ok(Math.abs(north.z - -1) < 1e-6);

  const east = computeCameraRelativeMove(1, 0, 0);
  assert.ok(Math.abs(east.x - 1) < 1e-6);
  assert.ok(Math.abs(east.z) < 1e-6);
});

test('resolveQualityPreset and yawToCompassLabel behave as expected', () => {
  assert.equal(
    resolveQualityPreset('auto', { isSoftwareGl: true, isTouchDevice: false, hardwareCores: 16 }),
    'low',
  );
  assert.equal(
    resolveQualityPreset('auto', { isSoftwareGl: false, isTouchDevice: true, hardwareCores: 8 }),
    'balanced',
  );
  assert.equal(
    resolveQualityPreset('high', { isSoftwareGl: true, isTouchDevice: true, hardwareCores: 2 }),
    'high',
  );
  assert.equal(yawToCompassLabel(0), 'N');
  assert.equal(yawToCompassLabel(-Math.PI / 2), 'E');
  assert.equal(yawToCompassLabel(Math.PI), 'S');
});
