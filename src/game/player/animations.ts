import { type HumanoidRig } from './character';

export type AnimationMode = 'idle' | 'walk' | 'run' | 'interact' | 'work';

/**
 * Procedural skeletal animation controller synced to distance traveled so feet
 * stay grounded without skating. Adds start/stop momentum lean (forwardAccel),
 * rhythmic carpenter's mallet strike contact cue in 'work' mode, and crisp
 * recovery into idle when interrupted.
 */
export class CharacterAnimator {
  private gaitPhase = 0;
  private idleTime = 0;
  private interactTimer = 0;
  private workPhase = 0;
  private lastStepSign = 1;
  private lastHammerSign = 1;

  triggerInteract(): void {
    this.interactTimer = 0.58;
  }

  resetWorkCycle(): void {
    this.workPhase = 0;
    this.lastHammerSign = 1;
  }

  /**
   * Updates rig pose. Returns event cues so footstep foley and mallet taps
   * stay locked to visible contact frames.
   */
  update(
    rig: HumanoidRig,
    dt: number,
    speed: number,
    running: boolean,
    turnRate: number,
    modeOverride?: AnimationMode,
    forwardAccel = 0,
  ): { stepHit: boolean; hammerHit: boolean } {
    this.idleTime += dt;
    if (this.interactTimer > 0) this.interactTimer = Math.max(0, this.interactTimer - dt);

    const moving = speed > 0.2;
    let mode: AnimationMode = modeOverride ?? 'idle';
    if (!modeOverride) {
      if (this.interactTimer > 0 && !moving) mode = 'interact';
      else if (moving && running && speed > 5.2) mode = 'run';
      else if (moving) mode = 'walk';
    }

    let stepHit = false;
    let hammerHit = false;
    const accelLean = Math.max(-0.14, Math.min(0.18, forwardAccel * 0.012));

    if (mode === 'walk' || mode === 'run') {
      const strideRate = mode === 'run' ? 1.52 : 1.98;
      this.gaitPhase += speed * strideRate * dt;
      const sinP = Math.sin(this.gaitPhase);
      const cosP = Math.cos(this.gaitPhase);
      const stepSign = sinP >= 0 ? 1 : -1;
      if (stepSign !== this.lastStepSign && speed > 1.0) {
        stepHit = true;
        this.lastStepSign = stepSign;
      }

      const swingAmp = Math.min(1, speed / (mode === 'run' ? 7.5 : 4.2));
      const legAmp = (mode === 'run' ? 0.74 : 0.48) * swingAmp;
      const armAmp = (mode === 'run' ? 0.72 : 0.4) * swingAmp;
      const bobAmp = (mode === 'run' ? 0.058 : 0.032) * swingAmp;

      // Grounded hips bounce + knee compensation so planted foot stays flush on stone
      rig.hips.position.y = 0.94 + Math.abs(cosP) * bobAmp - bobAmp * 0.42;
      rig.hips.rotation.y = sinP * 0.08 * swingAmp;
      rig.hips.rotation.z = sinP * 0.028 * swingAmp;

      rig.leftHip.rotation.x = sinP * legAmp;
      rig.rightHip.rotation.x = -sinP * legAmp;
      rig.leftKnee.rotation.x = Math.max(0, -Math.cos(this.gaitPhase + 0.35)) * (mode === 'run' ? 0.98 : 0.56) * swingAmp;
      rig.rightKnee.rotation.x = Math.max(0, Math.cos(this.gaitPhase + 0.35)) * (mode === 'run' ? 0.98 : 0.56) * swingAmp;
      rig.leftAnkle.rotation.x = -sinP * 0.16 * swingAmp + Math.max(0, -cosP) * 0.12 * swingAmp;
      rig.rightAnkle.rotation.x = sinP * 0.16 * swingAmp + Math.max(0, cosP) * 0.12 * swingAmp;

      rig.leftShoulder.rotation.x = -sinP * armAmp;
      rig.rightShoulder.rotation.x = sinP * armAmp;
      rig.leftShoulder.rotation.z = -0.075;
      rig.rightShoulder.rotation.z = 0.075;
      rig.leftElbow.rotation.x = -(mode === 'run' ? 0.92 : 0.28) - Math.max(0, sinP) * 0.24;
      rig.rightElbow.rotation.x = -(mode === 'run' ? 0.92 : 0.28) - Math.max(0, -sinP) * 0.24;

      // Forward momentum lean into starts, brace back on sharp deceleration
      rig.spine.rotation.x = (mode === 'run' ? 0.16 : 0.055) + accelLean;
      rig.spine.rotation.z = Math.max(-0.14, Math.min(0.14, -turnRate * 0.04));
      rig.chest.rotation.y = -sinP * 0.1 * swingAmp;
      rig.head.rotation.x = (mode === 'run' ? -0.1 : -0.025) - accelLean * 0.45;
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
      // Crisp carpenter's mallet strike: quick down-swing, firm wood tap, deliberate lift
      this.workPhase += dt * 7.8;
      const strikeRaw = Math.sin(this.workPhase);
      const strikeSign = strikeRaw < -0.55 ? -1 : 1;
      if (strikeSign === -1 && this.lastHammerSign !== -1) {
        hammerHit = true;
      }
      this.lastHammerSign = strikeSign;

      const strikeCurve = strikeRaw < 0 ? strikeRaw * 0.85 : strikeRaw * 0.45;
      rig.hips.position.y = 0.91 + Math.max(0, strikeRaw) * 0.015;
      rig.hips.rotation.y = -0.12;
      rig.hips.rotation.z = 0;
      rig.spine.rotation.x = 0.28 + Math.max(0, -strikeRaw) * 0.08;
      rig.spine.rotation.z = 0;
      rig.chest.rotation.y = 0.18 + strikeCurve * 0.12;
      rig.head.rotation.x = 0.24;
      rig.head.rotation.y = 0;
      rig.rightShoulder.rotation.x = -0.95 + strikeCurve * 0.65;
      rig.rightShoulder.rotation.z = 0.1;
      rig.rightElbow.rotation.x = -0.78 - strikeCurve * 0.35;
      rig.leftShoulder.rotation.x = -0.82;
      rig.leftShoulder.rotation.z = -0.08;
      rig.leftElbow.rotation.x = -0.52;
      rig.leftHip.rotation.x = -0.12;
      rig.rightHip.rotation.x = 0.14;
      rig.leftKnee.rotation.x = 0.18;
      rig.rightKnee.rotation.x = 0.12;
      rig.leftAnkle.rotation.x = -0.06;
      rig.rightAnkle.rotation.x = -0.18;
    } else {
      // Relaxed breathing & subtle settle brace when coming to a stop
      const breath = Math.sin(this.idleTime * 1.85);
      const sway = Math.sin(this.idleTime * 0.7) * 0.014;
      const glance = Math.sin(this.idleTime * 0.52) * 0.11;
      rig.hips.position.y = 0.94 + breath * 0.007;
      rig.hips.rotation.y = sway * 1.6;
      rig.hips.rotation.z = sway;
      rig.spine.rotation.x = breath * 0.016 + accelLean * 0.65;
      rig.spine.rotation.z = -sway * 0.6;
      rig.chest.rotation.y = -sway * 1.2;
      rig.head.rotation.x = breath * 0.014 - accelLean * 0.25;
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

    return { stepHit, hammerHit };
  }
}
