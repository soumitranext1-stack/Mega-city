import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PLAYER_CONFIG } from '../config';
import { type CityMaterials } from '../materials';
import { type AnimationMode } from './animations';

export interface GlbCharacterHandle {
  root: THREE.Group;
  update: (
    dt: number,
    speed: number,
    running: boolean,
    modeOverride?: AnimationMode,
  ) => { stepHit: boolean; hammerHit: boolean };
  triggerInteract: () => void;
  resetWorkCycle: () => void;
  dispose: () => void;
}

const DEFAULT_MODEL_PATH = `${import.meta.env.BASE_URL}assets/models/Xbot.glb`;

/**
 * Loads the motion-captured Mixamo-rigged humanoid character (Xbot.glb) with
 * smooth crossfaded idle/walk/run/agree clips, speed-matched stride rate, and
 * grounded footstep cues synced to the animation cycle.
 */
export function loadGlbCharacter(
  mats: CityMaterials,
  modelUrl = DEFAULT_MODEL_PATH,
): Promise<GlbCharacterHandle> {
  const loader = new GLTFLoader();

  return new Promise((resolve, reject) => {
    loader.load(
      modelUrl,
      (gltf) => {
        const root = new THREE.Group();
        const model = gltf.scene;

        // Soft radial contact shadow flush on ground so character stays grounded
        // even when dynamic directional shadows are disabled on software GL.
        const contactGeo = new THREE.PlaneGeometry(1.05, 1.05);
        const contact = new THREE.Mesh(contactGeo, mats.contactShadow);
        contact.rotation.x = -Math.PI * 0.5;
        contact.position.y = 0.014;
        root.add(contact);

        const localMaterials: THREE.Material[] = [];
        const localGeometries: THREE.BufferGeometry[] = [contactGeo];

        model.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.frustumCulled = false; // Prevent skinned mesh limbs popping out near camera
            obj.receiveShadow = true;

            const isSurface = obj.name.includes('Surface');
            obj.castShadow = isSurface; // Shadow from outer body shell only to save GPU fill

            const matName = Array.isArray(obj.material)
              ? obj.material[0]?.name ?? ''
              : obj.material?.name ?? '';

            // Apply cohesive Master Craftsman palette matching Mega City's lighting
            if (isSurface || matName.includes('HighLimbs')) {
              const shellMat = new THREE.MeshStandardMaterial({
                color: 0x1e5c6e, // Slate-teal artisan suit shell
                roughness: 0.42,
                metalness: 0.18,
              });
              obj.material = shellMat;
              localMaterials.push(shellMat);
            } else {
              const jointMat = new THREE.MeshStandardMaterial({
                color: 0x242a33, // Deep charcoal flexible joints
                roughness: 0.56,
                metalness: 0.24,
              });
              obj.material = jointMat;
              localMaterials.push(jointMat);
            }
          }
        });

        // Normalize height to PLAYER_CONFIG.height and ground feet flush at y = 0
        model.updateMatrixWorld(true);
        const bounds = new THREE.Box3().setFromObject(model);
        const height = Math.max(0.01, bounds.max.y - bounds.min.y);
        const scale = PLAYER_CONFIG.height / height;
        model.scale.multiplyScalar(scale);
        model.updateMatrixWorld(true);

        const scaledBounds = new THREE.Box3().setFromObject(model);
        model.position.y -= scaledBounds.min.y;
        root.add(model);

        // Normalize slight constant Z root offset on walk clip so starting/stopping
        // to walk doesn't visibly shift the body backward relative to idle/run.
        const idleClip = THREE.AnimationClip.findByName(gltf.animations, 'idle');
        const walkClip = THREE.AnimationClip.findByName(gltf.animations, 'walk');
        const runClip = THREE.AnimationClip.findByName(gltf.animations, 'run');
        const agreeClip = THREE.AnimationClip.findByName(gltf.animations, 'agree');

        if (idleClip && walkClip) {
          const idleHips = idleClip.tracks.find(
            (t) => t.name.includes('Hips') && t.name.endsWith('.position'),
          );
          const walkHips = walkClip.tracks.find(
            (t) => t.name.includes('Hips') && t.name.endsWith('.position'),
          );
          if (idleHips && walkHips && idleHips.values.length >= 3 && walkHips.values.length >= 3) {
            const idleZ = idleHips.values[2];
            let sumZ = 0;
            const samples = Math.floor(walkHips.values.length / 3);
            for (let i = 0; i < samples; i++) sumZ += walkHips.values[i * 3 + 2];
            const deltaZ = idleZ - sumZ / Math.max(1, samples);
            if (Math.abs(deltaZ) > 0.01) {
              for (let i = 0; i < samples; i++) {
                walkHips.values[i * 3 + 2] += deltaZ;
              }
            }
          }
        }

        const mixer = new THREE.AnimationMixer(model);
        const actions: Partial<Record<AnimationMode, THREE.AnimationAction>> = {};
        if (idleClip) actions.idle = mixer.clipAction(idleClip);
        if (walkClip) actions.walk = mixer.clipAction(walkClip);
        if (runClip) actions.run = mixer.clipAction(runClip);
        if (agreeClip) {
          const interactAction = mixer.clipAction(agreeClip);
          interactAction.setLoop(THREE.LoopRepeat, Infinity);
          actions.interact = interactAction;
          actions.work = mixer.clipAction(agreeClip.clone());
        }

        let activeMode: AnimationMode = 'idle';
        let activeAction: THREE.AnimationAction | null = actions.idle ?? actions.walk ?? null;
        if (activeAction) {
          activeAction.reset().play();
        }

        let interactTimer = 0;
        let workHammerTimer = 0;
        let lastHalfStep = -1;

        const fadeTo = (mode: AnimationMode, duration: number) => {
          const next = actions[mode] ?? actions.idle;
          if (!next || next === activeAction) return;
          activeMode = mode;
          next.reset();
          next.setEffectiveTimeScale(1);
          next.setEffectiveWeight(1);
          next.fadeIn(duration).play();
          activeAction?.fadeOut(duration);
          activeAction = next;
        };

        const handle: GlbCharacterHandle = {
          root,
          triggerInteract: () => {
            interactTimer = 1.05;
          },
          resetWorkCycle: () => {
            workHammerTimer = 0;
          },
          update: (dt, speed, running, modeOverride) => {
            if (interactTimer > 0) interactTimer = Math.max(0, interactTimer - dt);

            const moving = speed > 0.22;
            let targetMode: AnimationMode = modeOverride ?? 'idle';
            if (!modeOverride) {
              if (interactTimer > 0 && !moving && actions.interact) targetMode = 'interact';
              else if (moving && running && speed > 5.0 && actions.run) targetMode = 'run';
              else if (moving && actions.walk) targetMode = 'walk';
              else targetMode = 'idle';
            }

            if (targetMode !== activeMode) {
              const fadeDuration =
                targetMode === 'run' || activeMode === 'run' ? 0.16 : 0.22;
              fadeTo(targetMode, fadeDuration);
              if (targetMode !== 'walk' && targetMode !== 'run') {
                lastHalfStep = -1;
              }
            }

            let stepHit = false;
            let hammerHit = false;

            if (activeAction) {
              if (activeMode === 'walk') {
                // Match walk cycle cadence closely to world speed so feet don't skate
                const ratio = Math.max(0.55, Math.min(1.85, speed / 2.65));
                activeAction.setEffectiveTimeScale(ratio);
              } else if (activeMode === 'run') {
                const ratio = Math.max(0.72, Math.min(1.55, speed / 6.2));
                activeAction.setEffectiveTimeScale(ratio);
              } else if (activeMode === 'work') {
                activeAction.setEffectiveTimeScale(1.15);
              } else {
                activeAction.setEffectiveTimeScale(1.0);
              }
            }

            mixer.update(dt);

            if ((activeMode === 'walk' || activeMode === 'run') && activeAction) {
              const clip = activeAction.getClip();
              if (clip.duration > 0.05 && speed > 0.9) {
                const norm = (activeAction.time % clip.duration) / clip.duration;
                const halfStep = norm < 0.5 ? 0 : 1;
                if (halfStep !== lastHalfStep) {
                  if (lastHalfStep !== -1) stepHit = true;
                  lastHalfStep = halfStep;
                }
              }
            }

            if (activeMode === 'work') {
              workHammerTimer += dt;
              if (workHammerTimer >= 0.72) {
                workHammerTimer -= 0.72;
                hammerHit = true;
              }
            }

            return { stepHit, hammerHit };
          },
          dispose: () => {
            mixer.stopAllAction();
            mixer.uncacheRoot(model);
            model.traverse((obj) => {
              if (obj instanceof THREE.Mesh) {
                obj.geometry.dispose();
              }
            });
            for (const g of localGeometries) g.dispose();
            for (const m of localMaterials) m.dispose();
          },
        };

        resolve(handle);
      },
      undefined,
      (err) => {
        reject(err instanceof Error ? err : new Error(String(err)));
      },
    );
  });
}
