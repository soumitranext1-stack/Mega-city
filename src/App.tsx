/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { LandmarkModal } from './components/LandmarkModal';
import { PauseModal } from './components/PauseModal';
import { RotateOverlay } from './components/RotateOverlay';
import { TitleOverlay } from './components/TitleOverlay';
import { type LandmarkDef, type QualityPreset } from './game/config';
import { createInitialCraftState } from './game/economy';
import { type HudSnapshot, MegaCityEngine } from './game/engine';

const INITIAL_HUD: HudSnapshot = {
  phase: 'title',
  districtName: 'Central Park & Civic Plaza',
  districtShort: 'Civic Plaza',
  districtAccent: '#C5A25D',
  compass: 'N',
  playerX: 0,
  playerZ: 27,
  playerYaw: Math.PI,
  speed: 0,
  running: false,
  nearbyLandmark: null,
  activeChunks: 9,
  resolvedQuality: 'balanced',
  qualityPreset: 'auto',
  muted: false,
  isSoftwareGl: false,
  webglLost: false,
  craftState: createInitialCraftState(),
  isCrafting: false,
  craftingProductId: 'stool',
  craftProgress: 0,
  timeOfDay: 'morning',
  toastMessage: null,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<MegaCityEngine | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [activeLandmark, setActiveLandmark] = useState<LandmarkDef | null>(null);
  const [forceTouch, setForceTouch] = useState(false);
  const [isTouchViewport, setIsTouchViewport] = useState(false);
  const [isPortraitMobile, setIsPortraitMobile] = useState(false);

  // Detect touch capability and portrait orientation (landscape-first enforcement)
  useEffect(() => {
    const checkViewport = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const coarse = window.matchMedia('(pointer: coarse)').matches;
      setIsTouchViewport(coarse);
      setIsPortraitMobile(h > w && w <= 900);
    };
    checkViewport();
    window.addEventListener('resize', checkViewport);
    return () => window.removeEventListener('resize', checkViewport);
  }, []);

  // Mount Three.js engine exactly once
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const params = new URLSearchParams(window.location.search);
    const autostart = params.get('autostart') === '1';

    const engine = new MegaCityEngine(mount, {
      autostart,
      onHudUpdate: (snap) => setHud(snap),
      onInteractLandmark: (lm) => {
        setActiveLandmark(lm);
        document.body.dataset.lastInteraction = lm.id;
      },
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Global keyboard shortcuts (Enter/Space on Title, Esc/P for Pause, M for Mute, T for Lighting)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const engine = engineRef.current;
      if (!engine) return;
      if (hud.phase === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        engine.setPhase('playing');
        return;
      }
      if (activeLandmark && (e.code === 'Escape' || e.code === 'Enter')) {
        e.preventDefault();
        setActiveLandmark(null);
        return;
      }
      if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
        if (hud.phase === 'playing') engine.setPhase('paused');
        else if (hud.phase === 'paused') engine.setPhase('playing');
      }
      if (e.code === 'KeyM' && !e.repeat) {
        engine.setMuted(!hud.muted);
      }
      if (e.code === 'KeyT' && !e.repeat && hud.phase === 'playing') {
        engine.cycleTimeOfDay();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hud.phase, hud.muted, activeLandmark]);

  const showTouchControls = forceTouch || isTouchViewport;

  const handleChangeQuality = (preset: QualityPreset) => {
    engineRef.current?.applyQualityPreset(preset);
  };

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#101824]">
      {/* Isolated WebGL canvas mount outside React HUD reconciliation */}
      <div ref={mountRef} className="w-full h-full" />

      {hud.webglLost && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-6 text-center text-[#F4F1EA]"
          style={{ backgroundColor: '#101824' }}
          role="alert"
        >
          <div className="max-w-sm">
            <h2 className="font-display text-3xl font-bold uppercase tracking-wider">
              Graphics Context Paused
            </h2>
            <p className="mt-2 text-sm text-[#B8C4D2]">
              Your browser temporarily reclaimed WebGL memory. Reload the page if the city does not restore automatically.
            </p>
          </div>
        </div>
      )}

      {hud.phase === 'title' && (
        <TitleOverlay
          qualityPreset={hud.qualityPreset}
          onStart={() => engineRef.current?.setPhase('playing')}
          onChangeQuality={handleChangeQuality}
        />
      )}

      {hud.phase === 'playing' && (
        <GameHud
          hud={hud}
          showTouchControls={showTouchControls}
          onPause={() => engineRef.current?.setPhase('paused')}
          onToggleMute={() => engineRef.current?.setMuted(!hud.muted)}
          onCycleTime={() => engineRef.current?.cycleTimeOfDay()}
          onInteract={() => engineRef.current?.triggerInteract()}
          onJump={() => engineRef.current?.triggerJump()}
          onVirtualMove={(x, y) => engineRef.current?.setVirtualMove(x, y)}
          onVirtualRun={(run) => engineRef.current?.setVirtualRun(run)}
          onTouchLook={(dx, dy) => engineRef.current?.applyTouchLookDelta(dx, dy)}
        />
      )}

      {hud.phase === 'playing' && activeLandmark && (
        <LandmarkModal
          landmark={activeLandmark}
          craftState={hud.craftState}
          onGatherOak={(src) => engineRef.current?.gatherOakAction(src)}
          onGatherSteel={(src) => engineRef.current?.gatherSteelAction(src)}
          onCraftProduct={(pid) => engineRef.current?.startCraftProductAction(pid)}
          onSellProduct={(pid, buyer) => engineRef.current?.sellProductAction(pid, buyer)}
          onFulfillContract={(lmId) => engineRef.current?.fulfillContractAction(lmId)}
          onPurchaseUpgrade={(uid) => engineRef.current?.purchaseUpgradeAction(uid)}
          onClose={() => setActiveLandmark(null)}
        />
      )}

      {hud.phase === 'paused' && (
        <PauseModal
          qualityPreset={hud.qualityPreset}
          resolvedQuality={hud.resolvedQuality}
          timeOfDay={hud.timeOfDay}
          muted={hud.muted}
          showTouchControls={forceTouch}
          onResume={() => engineRef.current?.setPhase('playing')}
          onChangeQuality={handleChangeQuality}
          onCycleTime={() => engineRef.current?.cycleTimeOfDay()}
          onToggleMute={() => engineRef.current?.setMuted(!hud.muted)}
          onToggleTouchControls={() => setForceTouch((v) => !v)}
          onResetPosition={() => {
            engineRef.current?.resetPlayerPosition();
            engineRef.current?.setPhase('playing');
          }}
          onResetProgress={() => {
            engineRef.current?.resetProgress();
            engineRef.current?.setPhase('playing');
          }}
          onReturnTitle={() => {
            setActiveLandmark(null);
            engineRef.current?.resetPlayerPosition();
            engineRef.current?.setPhase('title');
          }}
        />
      )}

      {isPortraitMobile && <RotateOverlay />}
    </div>
  );
}
