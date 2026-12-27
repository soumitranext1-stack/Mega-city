import * as THREE from 'three';
import { type DynamicBoxCollider } from '../config';
import { type CityMaterials } from '../materials';
import { buildVehicle, type VehicleType } from './assets';
import { TRAFFIC_LOOPS, type TrafficLoop } from './districts';

interface TrafficCar {
  group: THREE.Group;
  wheels: THREE.Mesh[];
  loop: TrafficLoop;
  segLengths: number[];
  totalLen: number;
  dist: number;
  speed: number;
  collider: DynamicBoxCollider;
}

const CAR_PALETTE: Array<{ type: VehicleType; hex: number; speed: number }> = [
  { type: 'sedan', hex: 0x355873, speed: 10.5 },
  { type: 'suv', hex: 0xd9dce0, speed: 9.8 },
  { type: 'van', hex: 0xe6e1d6, speed: 8.6 },
  { type: 'sedan', hex: 0x9b3e36, speed: 11.2 },
  { type: 'suv', hex: 0x2f5448, speed: 9.5 },
  { type: 'van', hex: 0xc9742a, speed: 8.9 },
  { type: 'sedan', hex: 0x5d646b, speed: 10.2 },
];

export class TrafficSystem {
  readonly group = new THREE.Group();
  private cars: TrafficCar[] = [];
  private activeColliders: DynamicBoxCollider[] = [];
  private activeCount = 10;

  constructor(mats: CityMaterials, maxCars = 14) {
    this.group.name = 'traffic_system';
    for (let i = 0; i < maxCars; i++) {
      const loop = TRAFFIC_LOOPS[i % TRAFFIC_LOOPS.length];
      const spec = CAR_PALETTE[i % CAR_PALETTE.length];
      const { group, wheels, halfW, halfL } = buildVehicle(mats, spec.type, spec.hex);

      const segLengths: number[] = [];
      let totalLen = 0;
      for (let s = 0; s < loop.points.length; s++) {
        const a = loop.points[s];
        const b = loop.points[(s + 1) % loop.points.length];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        segLengths.push(len);
        totalLen += len;
      }

      const car: TrafficCar = {
        group,
        wheels,
        loop,
        segLengths,
        totalLen,
        dist: (i / maxCars) * totalLen * 1.15,
        speed: spec.speed,
        collider: { x: 0, z: 0, cos: 1, sin: 0, halfW, halfL },
      };
      this.placeCar(car);
      this.group.add(group);
      this.cars.push(car);
    }
    this.rebuildColliderList();
  }

  private rebuildColliderList(): void {
    this.activeColliders.length = 0;
    for (let i = 0; i < this.activeCount; i++) {
      this.activeColliders.push(this.cars[i].collider);
    }
  }

  getColliders(): readonly DynamicBoxCollider[] {
    return this.activeColliders;
  }

  setActiveCount(count: number): void {
    this.activeCount = Math.max(0, Math.min(this.cars.length, count));
    for (let i = 0; i < this.cars.length; i++) {
      this.cars[i].group.visible = i < this.activeCount;
    }
    this.rebuildColliderList();
  }

  private placeCar(car: TrafficCar): void {
    let rem = ((car.dist % car.totalLen) + car.totalLen) % car.totalLen;
    const pts = car.loop.points;
    for (let s = 0; s < pts.length; s++) {
      const len = car.segLengths[s];
      if (rem <= len || s === pts.length - 1) {
        const t = len > 1e-4 ? rem / len : 0;
        const a = pts[s];
        const b = pts[(s + 1) % pts.length];
        const px = a.x + (b.x - a.x) * t;
        const pz = a.z + (b.z - a.z) * t;
        const yaw = Math.atan2(b.x - a.x, b.z - a.z);
        car.group.position.set(px, 0.02, pz);
        car.group.rotation.y = yaw;
        car.collider.x = px;
        car.collider.z = pz;
        car.collider.cos = Math.cos(yaw);
        car.collider.sin = Math.sin(yaw);
        return;
      }
      rem -= len;
    }
  }

  update(dt: number): void {
    for (let i = 0; i < this.activeCount; i++) {
      const car = this.cars[i];
      car.dist += car.speed * dt;
      this.placeCar(car);
      const wheelRot = (car.speed * dt) / 0.36;
      for (let w = 0; w < car.wheels.length; w++) {
        car.wheels[w].rotation.x += wheelRot;
      }
    }
  }

  dispose(): void {
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.geometry.dispose();
    });
  }
}
