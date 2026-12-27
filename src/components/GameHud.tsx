import { useEffect, useRef } from 'react';
import { Pause, Volume2, VolumeX, Compass, Hand } from 'lucide-react';
import { type HudSnapshot } from '../game/engine';
import { DISTRICTS, LANDMARKS, ROAD_LINES } from '../game/world/districts';

interface GameHudProps {
  hud: HudSnapshot;
  showTouchControls: boolean;
  onPause: () => void;
  onToggleMute: () => void;
  onInteract: () => void;
  onVirtualMove: (x: number, y: number) => void;
  onVirtualRun: (run: boolean) => void;
  onTouchLook: (dx: number, dy: number) => void;
}

/** Crisp Canvas2D minimap rendered from live district roads, landmarks, and player heading. */
function MiniMap({ hud }: { hud: HudSnapshot }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    const size = 96;
    const scale = size / 220;
    const cx = size * 0.5;
    const cz = size * 0.5;

    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#192433';
    ctx.fillRect(0, 0, size, size);

    // Subtle district blocks
    for (const d of DISTRICTS) {
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      ctx.fillRect(
        cx + d.minX * scale,
        cz + d.minZ * scale,
        (d.maxX - d.minX) * scale,
        (d.maxZ - d.minZ) * scale,
      );
    }

    // Road arteries
    ctx.strokeStyle = '#536275';
    ctx.lineWidth = 5;
    for (const r of ROAD_LINES) {
      ctx.beginPath();
      ctx.moveTo(cx + r * scale, 0);
      ctx.lineTo(cx + r * scale, size);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, cz + r * scale);
      ctx.lineTo(size, cz + r * scale);
      ctx.stroke();
    }

    // Central park green square
    ctx.fillStyle = 'rgba(92,138,74,0.45)';
    ctx.fillRect(cx - 22 * scale, cz - 22 * scale, 44 * scale, 44 * scale);

    // Landmark pins
    for (const lm of LANDMARKS) {
      ctx.fillStyle = lm.accentHex;
      ctx.beginPath();
      ctx.arc(cx + lm.x * scale, cz + lm.z * scale, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player chevron
    const px = cx + hud.playerX * scale;
    const pz = cz + hud.playerZ * scale;
    ctx.save();
    ctx.translate(px, pz);
    ctx.rotate(-hud.playerYaw + Math.PI);
    ctx.fillStyle = '#F6F3ED';
    ctx.beginPath();
    ctx.moveTo(0, -5);
    ctx.lineTo(4, 4);
    ctx.lineTo(0, 2);
    ctx.lineTo(-4, 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }, [hud.playerX, hud.playerZ, hud.playerYaw]);

  return (
    <canvas
      ref={canvasRef}
      width={96}
      height={96}
      className="w-20 h-20 sm:w-24 sm:h-24 shrink-0"
      style={{
        borderRadius: '4px',
        border: '1px solid rgba(255,255,255,0.18)',
      }}
      aria-hidden="true"
    />
  );
}

export function GameHud({
  hud,
  showTouchControls,
  onPause,
  onToggleMute,
  onInteract,
  onVirtualMove,
  onVirtualRun,
  onTouchLook,
}: GameHudProps) {
  // Left Virtual Joystick State (ref-based for zero re-renders)
  const joyBaseRef = useRef<HTMLDivElement | null>(null);
  const joyKnobRef = useRef<HTMLDivElement | null>(null);
  const joyPointerId = useRef<number | null>(null);

  // Right Touch Look Pad State
  const lookPointerId = useRef<number | null>(null);
  const lookLast = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const updateJoystick = (clientX: number, clientY: number) => {
    const base = joyBaseRef.current;
    const knob = joyKnobRef.current;
    if (!base || !knob) return;
    const rect = base.getBoundingClientRect();
    const maxR = rect.width * 0.36;
    let dx = clientX - (rect.left + rect.width * 0.5);
    let dy = clientY - (rect.top + rect.height * 0.5);
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    knob.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    onVirtualMove(dx / maxR, -dy / maxR);
  };

  const resetJoystick = () => {
    joyPointerId.current = null;
    if (joyKnobRef.current) {
      joyKnobRef.current.style.transform = 'translate3d(0px, 0px, 0)';
    }
    onVirtualMove(0, 0);
  };

  return (
    <div className="fixed inset-0 z-10 pointer-events-none safe-inset flex flex-col justify-between">
      {/* Top Perimeter Row (Minimap + District Left · Utilities Right) */}
      <div className="flex items-start justify-between gap-4">
        <div
          className="flex items-center gap-3 p-2 pr-3.5"
          style={{
            backgroundColor: 'rgba(16, 24, 36, 0.78)',
            border: '1px solid rgba(255,255,255,0.14)',
            borderRadius: '5px',
          }}
        >
          <MiniMap hud={hud} />
          <div className="min-w-[110px]">
            <div
              className="text-[10px] font-semibold uppercase tracking-[0.16em]"
              style={{ color: hud.districtAccent }}
            >
              District
            </div>
            <div className="font-display text-xl leading-tight font-bold tracking-wide text-[#F6F3ED] whitespace-nowrap">
              {hud.districtShort}
            </div>
            <div className="mt-1 flex items-center gap-2 text-[11px] text-[#B7C2D0] font-mono-num">
              <Compass className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>{hud.compass}</span>
              <span aria-hidden="true">·</span>
              <span>
                {hud.playerX}, {hud.playerZ}
              </span>
            </div>
          </div>
        </div>

        {/* Right Compact Utility Cluster */}
        <div className="flex items-center gap-2 pointer-events-auto">
          <div
            className="px-3.5 py-2 text-right hidden sm:flex items-center gap-4"
            style={{
              backgroundColor: 'rgba(16, 24, 36, 0.78)',
              border: '1px solid rgba(255,255,255,0.14)',
              borderRadius: '5px',
            }}
          >
            <div>
              <div className="text-[10px] uppercase tracking-[0.14em] text-[#B7C2D0]">
                Oak
              </div>
              <div className="font-mono-num text-sm font-medium text-[#F6F3ED]" data-testid="hud-oak">
                {hud.craftState.oak}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-[0.14em] text-[#B7C2D0]">
                Stools
              </div>
              <div className="font-mono-num text-sm font-medium text-[#F6F3ED]" data-testid="hud-stools">
                {hud.craftState.stools}
              </div>
            </div>
            <div className="pl-3 border-l border-white/12">
              <div className="text-[10px] uppercase tracking-[0.16em] text-[#CBA65C]">
                Capital
              </div>
              <div className="font-mono-num text-sm font-medium text-[#F6F3ED]" data-testid="hud-capital">
                ${hud.craftState.capital.toLocaleString()}
              </div>
            </div>
          </div>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
            className="w-10 h-10 flex items-center justify-center text-[#F4F1EA] hover:bg-white/15 cursor-pointer transition-colors"
            style={{
              backgroundColor: 'rgba(16, 24, 36, 0.78)',
              border: '1px solid rgba(255,255,255,0.16)',
              borderRadius: '5px',
            }}
          >
            {hud.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            aria-label="Pause game"
            className="w-10 h-10 flex items-center justify-center text-[#F4F1EA] hover:bg-white/15 cursor-pointer transition-colors"
            style={{
              backgroundColor: 'rgba(16, 24, 36, 0.78)',
              border: '1px solid rgba(255,255,255,0.16)',
              borderRadius: '5px',
            }}
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Center-bottom context-sensitive Landmark Interaction Prompt, Craft Bar & Feedback Toast */}
      <div className="flex flex-col items-center gap-2.5 pb-1">
        {hud.toastMessage && (
          <div
            className="px-4 py-1.5 text-xs font-medium text-[#F6F3ED]"
            style={{
              backgroundColor: 'rgba(16, 24, 36, 0.9)',
              border: '1px solid rgba(203,166,92,0.55)',
              borderRadius: '4px',
            }}
            role="status"
            data-testid="hud-toast"
          >
            {hud.toastMessage}
          </div>
        )}

        {hud.isCrafting && (
          <div
            className="w-64 p-2.5"
            style={{
              backgroundColor: 'rgba(16, 24, 36, 0.9)',
              border: '1px solid #C9742A',
              borderRadius: '5px',
            }}
            data-testid="craft-progress"
          >
            <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.14em] text-[#F6F3ED] mb-1.5">
              <span>Crafting Oak Stool</span>
              <span className="font-mono-num">{Math.round(hud.craftProgress * 100)}%</span>
            </div>
            <div className="w-full h-1.5 bg-white/15 overflow-hidden" style={{ borderRadius: '2px' }}>
              <div
                className="h-full bg-[#C9742A]"
                style={{ width: `${Math.round(hud.craftProgress * 100)}%` }}
              />
            </div>
            <div className="mt-1 text-[10px] text-[#B7C2D0] text-center">
              Move to cancel (keeps materials)
            </div>
          </div>
        )}

        {hud.nearbyLandmark && !hud.isCrafting && (
          <button
            type="button"
            onClick={onInteract}
            className="pointer-events-auto flex items-center gap-3 px-4 py-2.5 text-left cursor-pointer transition-colors hover:brightness-110"
            style={{
              backgroundColor: 'rgba(16, 24, 36, 0.88)',
              border: `1px solid ${hud.nearbyLandmark.accentHex}`,
              borderRadius: '5px',
            }}
          >
            <span
              className="w-7 h-7 flex items-center justify-center font-mono-num text-xs font-bold text-[#141E2B]"
              style={{ backgroundColor: hud.nearbyLandmark.accentHex, borderRadius: '3px' }}
            >
              E
            </span>
            <div>
              <div className="text-[10px] uppercase tracking-[0.14em] text-[#B7C2D0]">
                {hud.nearbyLandmark.role}
              </div>
              <div className="text-sm font-semibold text-[#F6F3ED] whitespace-nowrap">
                {hud.nearbyLandmark.name}
              </div>
            </div>
          </button>
        )}

        {!showTouchControls && (
          <div
            className="text-[11px] font-medium text-[#F6F3ED] tracking-wide px-4 py-1"
            style={{
              background:
                'linear-gradient(90deg, rgba(16,24,36,0) 0%, rgba(16,24,36,0.58) 18%, rgba(16,24,36,0.58) 82%, rgba(16,24,36,0) 100%)',
              textShadow: '0 1px 2px rgba(0,0,0,0.65)',
            }}
          >
            WASD Move · Shift Run · Drag Look · Scroll Zoom · E Inspect · Esc Pause
          </div>
        )}
      </div>

      {/* Landscape Mobile Controls (Left Virtual Joystick · Right Look Pad & Action Buttons) */}
      {showTouchControls && (
        <>
          {/* Left Virtual Joystick */}
          <div
            ref={joyBaseRef}
            className="fixed bottom-6 left-6 z-20 w-28 h-28 flex items-center justify-center pointer-events-auto touch-none"
            style={{
              backgroundColor: 'rgba(16,24,36,0.52)',
              border: '1.5px solid rgba(255,255,255,0.28)',
              borderRadius: '9999px',
            }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              joyPointerId.current = e.pointerId;
              updateJoystick(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (joyPointerId.current === e.pointerId) {
                updateJoystick(e.clientX, e.clientY);
              }
            }}
            onPointerUp={(e) => {
              if (joyPointerId.current === e.pointerId) resetJoystick();
            }}
            onPointerCancel={resetJoystick}
            aria-label="Movement joystick"
          >
            <div
              ref={joyKnobRef}
              className="w-11 h-11"
              style={{
                backgroundColor: 'rgba(244,241,234,0.82)',
                borderRadius: '9999px',
                boxShadow: '0 4px 12px rgba(0,0,0,0.35)',
              }}
            />
          </div>

          {/* Right Look Pad */}
          <div
            className="fixed bottom-6 right-4 z-10 w-44 h-36 pointer-events-auto touch-none"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              lookPointerId.current = e.pointerId;
              lookLast.current = { x: e.clientX, y: e.clientY };
            }}
            onPointerMove={(e) => {
              if (lookPointerId.current !== e.pointerId) return;
              const dx = e.clientX - lookLast.current.x;
              const dy = e.clientY - lookLast.current.y;
              lookLast.current = { x: e.clientX, y: e.clientY };
              onTouchLook(dx, dy);
            }}
            onPointerUp={() => {
              lookPointerId.current = null;
            }}
            onPointerCancel={() => {
              lookPointerId.current = null;
            }}
            aria-label="Camera look area"
          />

          {/* Right Action Cluster (Run Hold + Context Interact) */}
          <div className="fixed bottom-8 right-6 z-20 flex items-end gap-3 pointer-events-auto">
            <button
              type="button"
              onPointerDown={() => onVirtualRun(true)}
              onPointerUp={() => onVirtualRun(false)}
              onPointerLeave={() => onVirtualRun(false)}
              className="w-12 h-12 flex items-center justify-center text-[11px] font-semibold uppercase text-[#F4F1EA] touch-none"
              style={{
                backgroundColor: 'rgba(16,24,36,0.72)',
                border: '1px solid rgba(255,255,255,0.28)',
                borderRadius: '9999px',
              }}
            >
              Run
            </button>
            <button
              type="button"
              onClick={onInteract}
              disabled={!hud.nearbyLandmark}
              aria-label={hud.nearbyLandmark ? `Interact with ${hud.nearbyLandmark.name}` : 'Interact'}
              className="w-14 h-14 flex items-center justify-center text-white disabled:opacity-35 transition-opacity"
              style={{
                backgroundColor: hud.nearbyLandmark ? '#C9742A' : 'rgba(16,24,36,0.68)',
                border: '1.5px solid rgba(255,255,255,0.34)',
                borderRadius: '9999px',
              }}
            >
              <Hand className="w-6 h-6" />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
