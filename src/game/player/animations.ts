import { type HumanoidRig } from './character';

export type AnimationMode = 'idle' | 'walk' | 'run' | 'interact' | 'work';

/**
 * Procedural skeletal animation controller synced to distance traveled so feet
 * never skate, including natural hip counter-rotation, shoulder roll, and
 * heel-strike / toe-off ankle articulation.
 */
export class CharacterAnimator {
  private gaitPhase = 0;
  private idleTime = 0;
  private interactTimer = 0;
  private lastStepSign = 1;

  triggerInteract(): void {
    this.interactTimer = 0.58;
  }

  /** Updates rig pose. Returns true on a footstep beat so foley audio stays synced. */
  update(
    rig: HumanoidRig,
    dt: number,
    speed: number,
    running: boolean,
    turnRate: number,
    modeOverride?: AnimationMode,
  ): boolean {
    this.idleTime += dt;
    if (this.interactTimer > 0) this.interactTimer = Math.max(0, this.interactTimer - dt);

    const moving = speed > 0.2;
    let mode: AnimationMode = modeOverride ?? 'idle';
    if (!modeOverride) {
      if (this.interactTimer > 0 && !moving) mode = 'interact';
      else if (moving && running && speed > 5.2) mode = 'run';
      else if (moving) mode = 'walk';
    }

    let stepTriggered = false;

    if (mode === 'walk' || mode === 'run') {
      const strideRate = mode === 'run' ? 1.52 : 1.98;
      this.gaitPhase += speed * strideRate * dt;
      const sinP = Math.sin(this.gaitPhase);
      const cosP = Math.cos(this.gaitPhase);
      const stepSign = sinP >= 0 ? 1 : -1;
      if (stepSign !== this.lastStepSign && speed > 1.0) {
        stepTriggered = true;
        this.lastStepSign = stepSign;
      }

      const swingAmp = Math.min(1, speed / (mode === 'run' ? 7.5 : 4.2));
      const legAmp = (mode === 'run' ? 0.74 : 0.48) * swingAmp;
      const armAmp = (mode === 'run' ? 0.72 : 0.4) * swingAmp;
      const bobAmp = (mode === 'run' ? 0.058 : 0.032) * swingAmp;

      // Grounded hips vertical bounce + pelvic yaw/tilt counter-rotation
      rig.hips.position.y = 0.94 + Math.abs(cosP) * bobAmp - bobAmp * 0.42;
      rig.hips.rotation.y = sinP * 0.08 * swingAmp;
      rig.hips.rotation.z = sinP * 0.028 * swingAmp;

      // Thighs, knees & heel-toe ankle articulation
      rig.leftHip.rotation.x = sinP * legAmp;
      rig.rightHip.rotation.x = -sinP * legAmp;
      rig.leftKnee.rotation.x = Math.max(0, -Math.cos(this.gaitPhase + 0.35)) * (mode === 'run' ? 0.98 : 0.56) * swingAmp;
      rig.rightKnee.rotation.x = Math.max(0, Math.cos(this.gaitPhase + 0.35)) * (mode === 'run' ? 0.98 : 0.56) * swingAmp;
      rig.leftAnkle.rotation.x = -sinP * 0.16 * swingAmp + Math.max(0, -cosP) * 0.12 * swingAmp;
      rig.rightAnkle.rotation.x = sinP * 0.16 * swingAmp + Math.max(0, cosP) * 0.12 * swingAmp;

      // Opposite arm swing + natural elbow flex
      rig.leftShoulder.rotation.x = -sinP * armAmp;
      rig.rightShoulder.rotation.x = sinP * armAmp;
      rig.leftShoulder.rotation.z = -0.075;
      rig.rightShoulder.rotation.z = 0.075;
      rig.leftElbow.rotation.x = -(mode === 'run' ? 0.92 : 0.28) - Math.max(0, sinP) * 0.24;
      rig.rightElbow.rotation.x = -(mode === 'run' ? 0.92 : 0.28) - Math.max(0, -sinP) * 0.24;

      // Forward torso lean, banking into turns, head anticipation
      rig.spine.rotation.x = mode === 'run' ? 0.17 : 0.055;
      rig.spine.rotation.z = Math.max(-0.14, Math.min(0.14, -turnRate * 0.04));
      rig.chest.rotation.y = -sinP * 0.1 * swingAmp;
      rig.head.rotation.x = mode === 'run' ? -0.11 : -0.025;
      rig.head.rotation.y = Math.max(-0.35, Math.min(0.35, turnRate * 0.1));
    } else if (mode === 'interact') {
      const p = 1 - this.interactTimer / 0.58;
      const reach = Math.sin(p * Math.PI);
      rig.hips.position.y = 0.94;
      rig.hips.rotation.z = 0;
      rig.spine.rotation.x = 0.12 * reach;
      rig.chest.rotation.y = -0.24 * reach;
      rig.rightShoulder.rotation.x = -1.18 * reach;
      rig.rightElbow.rotation.x = -0.35 * reach;
      rig.leftShoulder.rotation.x = -0.15 * reach;
      rig.leftHip.rotation.x = 0;
      rig.rightHip.rotation.x = 0;
      rig.leftKnee.rotation.x = 0;
      rig.rightKnee.rotation.x = 0;
      rig.leftAnkle.rotation.x = 0;
      rig.rightAnkle.rotation.x = 0;
    } else if (mode === 'work') {
      const w = Math.sin(this.idleTime * 6.0);
      rig.hips.position.y = 0.92;
      rig.spine.rotation.x = 0.24;
      rig.rightShoulder.rotation.x = -0.95 + w * 0.35;
      rig.rightElbow.rotation.x = -0.65 - w * 0.25;
      rig.leftShoulder.rotation.x = -0.75;
      rig.leftElbow.rotation.x = -0.5;
    } else {
      // Relaxed breathing & subtle natural weight shift
      const breath = Math.sin(this.idleTime * 1.85);
      const sway = Math.sin(this.idleTime * 0.7) * 0.014;
      const glance = Math.sin(this.idleTime * 0.52) * 0.11;
      rig.hips.position.y = 0.94 + breath * 0.007;
      rig.hips.rotation.y = sway * 1.6;
      rig.hips.rotation.z = sway;
      rig.spine.rotation.x = breath * 0.016;
      rig.spine.rotation.z = -sway * 0.6;
      rig.chest.rotation.y = -sway * 1.2;
      rig.head.rotation.x = breath * 0.014;
      rig.head.rotation.y = glance;
      rig.leftShoulder.rotation.x = 0.03 + breath * 0.015;
      rig.rightShoulder.rotation.x = 0.03 + breath * 0.015;
      rig.leftShoulder.rotation.z = -0.068;
      rig.rightShoulder.rotation.z = 0.068;
      rig.leftElbow.rotation.x = -0.18;
      rig.rightElbow.rotation.x = -0.18;
      rig.leftHip.rotation.x = 0;
      rig.rightHip.rotation.x = 0;
      rig.leftKnee.rotation.x = 0;
      rig.rightKnee.rotation.x = 0;
      rig.leftAnkle.rotation.x = 0;
      rig.rightAnkle.rotation.x = 0;
    }

    return stepTriggered;
  }
}
