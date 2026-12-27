import * as THREE from 'three';
import { type DynamicBoxCollider } from '../config';
import { type CityMaterials } from '../materials';
import {
  computeTrafficTargetSpeed,
  type TrafficAgentState,
  type TrafficObstacle,
} from '../rules';
import { buildVehicle, type VehicleType } from './assets';
import { TRAFFIC_LOOPS, type TrafficLoop } from './districts';

interface TrafficCar {
  group: THREE.Group;
  wheels: THREE.Mesh[];
  loop: TrafficLoop;
  segLengths: number[];
  totalLen: number;
  dist: number;
  cruiseSpeed: number;
  speed: number;
  distToCorner: number;
  collider: DynamicBoxCollider;
  agent: TrafficAgentState;
}

const CAR_PALETTE: Array<{ type: VehicleType; hex: number; speed: number }> = [
  { type: 'sedan', hex: 0x355873, speed: 10.5 },
  { type: 'suv', hex: 0xd9dce0, speed: 9.8 },
  { type: 'van', hex: 0xe6e1d6, speed: 8.6 },
  { type: 'sedan', hex: 0x9b3e36, speed: 11.0 },
  { type: 'suv', hex: 0x2f5448, speed: 9.5 },
  { type: 'van', hex: 0xc9742a, speed: 8.9 },
  { type: 'sedan', hex: 0x5d646b, speed: 10.2 },
];

export class TrafficSystem {
  readonly group = new THREE.Group();
  private cars: TrafficCar[] = [];
  private activeColliders: DynamicBoxCollider[] = [];
  private activeAgents: TrafficAgentState[] = [];
  private activeCount = 10;

  constructor(mats: CityMaterials, maxCars = 14) {
    this.group.name = 'traffic_system';

    // Count how many cars share each loop so initial spawn positions are strictly evenly spaced (zero overlap!)
    const loopCounts = new Array<number>(TRAFFIC_LOOPS.length).fill(0);
    const loopSeen = new Array<number>(TRAFFIC_LOOPS.length).fill(0);
    for (let i = 0; i < maxCars; i++) {
      loopCounts[i % TRAFFIC_LOOPS.length]++;
    }

    for (let i = 0; i < maxCars; i++) {
      const loopIdx = i % TRAFFIC_LOOPS.length;
      const loop = TRAFFIC_LOOPS[loopIdx];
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

      const slot = loopSeen[loopIdx]++;
      const slotsOnLoop = Math.max(1, loopCounts[loopIdx]);
      // Offset inner/outer loops slightly so cars don't spawn abreast inside corners
      const startDist = (((slot + loopIdx * 0.23) / slotsOnLoop) % 1) * totalLen;

      const collider: DynamicBoxCollider = {
        x: 0,
        z: 0,
        cos: 1,
        sin: 0,
        halfW,
        halfL,
        speed: spec.speed,
      };
      const agent: TrafficAgentState = {
        index: i,
        x: 0,
        z: 0,
        cos: 1,
        sin: 0,
        halfW,
        halfL,
        cruiseSpeed: spec.speed,
        speed: spec.speed,
        distToCorner: 99,
      };

      const car: TrafficCar = {
        group,
        wheels,
        loop,
        segLengths,
        totalLen,
        dist: startDist,
        cruiseSpeed: spec.speed,
        speed: spec.speed,
        distToCorner: 99,
        collider,
        agent,
      };
      this.placeCar(car);
      this.group.add(group);
      this.cars.push(car);
    }
    this.rebuildColliderList();
  }

  private rebuildColliderList(): void {
    this.activeColliders.length = 0;
    this.activeAgents.length = 0;
    for (let i = 0; i < this.activeCount; i++) {
      this.cars[i].agent.index = i;
      this.activeColliders.push(this.cars[i].collider);
      this.activeAgents.push(this.cars[i].agent);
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
        const cos = Math.cos(yaw);
        const sin = Math.sin(yaw);
        car.distToCorner = Math.max(0, len - rem);
        car.group.position.set(px, 0.02, pz);
        car.group.rotation.y = yaw;
        car.collider.x = px;
        car.collider.z = pz;
        car.collider.cos = cos;
        car.collider.sin = sin;
        car.collider.speed = car.speed;
        car.agent.x = px;
        car.agent.z = pz;
        car.agent.cos = cos;
        car.agent.sin = sin;
        car.agent.speed = car.speed;
        car.agent.distToCorner = car.distToCorner;
        return;
      }
      rem -= len;
    }
  }

  update(dt: number, obstacles: readonly TrafficObstacle[] = []): void {
    const accelRate = 5.8;
    const brakeRate = 15.5;

    // 1. Compute safe target speeds for every active vehicle before advancing positions
    for (let i = 0; i < this.activeCount; i++) {
      const car = this.cars[i];
      const targetSpeed = computeTrafficTargetSpeed(car.agent, this.activeAgents, obstacles);
      if (targetSpeed < car.speed) {
        car.speed = Math.max(targetSpeed, car.speed - brakeRate * dt);
      } else {
        car.speed = Math.min(targetSpeed, car.speed + accelRate * dt);
      }
      if (car.speed < 0.05 && targetSpeed === 0) car.speed = 0;
    }

    // 2. Advance vehicles smoothly and spin wheels proportionally to actual ground speed
    for (let i = 0; i < this.activeCount; i++) {
      const car = this.cars[i];
      const step = car.speed * dt;
      if (step > 0) {
        car.dist += step;
        const wheelRot = step / 0.36;
        for (let w = 0; w < car.wheels.length; w++) {
          car.wheels[w].rotation.x += wheelRot;
        }
      }
      this.placeCar(car);
    }
  }

  dispose(): void {
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.geometry.dispose();
    });
  }
}
