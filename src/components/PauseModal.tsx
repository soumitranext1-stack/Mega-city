import { type QualityPreset, type ResolvedQuality } from '../game/config';
import { type TimeOfDay } from '../game/economy';

interface PauseModalProps {
  qualityPreset: QualityPreset;
  resolvedQuality: ResolvedQuality;
  timeOfDay: TimeOfDay;
  muted: boolean;
  showTouchControls: boolean;
  onResume: () => void;
  onChangeQuality: (preset: QualityPreset) => void;
  onCycleTime: () => void;
  onToggleMute: () => void;
  onToggleTouchControls: () => void;
  onResetPosition: () => void;
  onResetProgress: () => void;
  onReturnTitle: () => void;
}

const PRESETS: Array<{ id: QualityPreset; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'low', label: 'Low' },
  { id: 'balanced', label: 'Balanced' },
  { id: 'high', label: 'High' },
];

export function PauseModal({
  qualityPreset,
  resolvedQuality,
  timeOfDay,
  muted,
  showTouchControls,
  onResume,
  onChangeQuality,
  onCycleTime,
  onToggleMute,
  onToggleTouchControls,
  onResetPosition,
  onResetProgress,
  onReturnTitle,
}: PauseModalProps) {
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(10, 16, 24, 0.72)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Game paused"
    >
      <div
        className="w-full max-w-md p-6 text-[#F4F1EA]"
        style={{
          backgroundColor: '#151F2E',
          border: '1px solid rgba(203,166,92,0.35)',
          borderRadius: '6px',
          boxShadow: '0 24px 60px rgba(0,0,0,0.55)',
        }}
      >
        <div className="flex items-baseline justify-between border-b border-white/10 pb-3">
          <h2 className="font-display text-3xl font-bold tracking-wider uppercase">Paused</h2>
          <span className="text-xs text-[#B6C2CF] font-mono-num uppercase">
            Active: {resolvedQuality}
          </span>
        </div>

        <div className="mt-5 space-y-4">
          <div>
            <div className="text-xs uppercase tracking-widest text-[#9EACC0] mb-2">
              Graphics Quality
            </div>
            <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Select graphics preset">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onChangeQuality(p.id)}
                  className={`py-2 text-xs font-medium cursor-pointer transition-colors ${
                    qualityPreset === p.id
                      ? 'bg-[#C9742A] text-white'
                      : 'bg-white/6 text-[#C8D2DE] hover:bg-white/12'
                  }`}
                  style={{ borderRadius: '4px' }}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={onCycleTime}
              className="py-2.5 px-2 text-xs font-medium bg-white/8 hover:bg-white/14 text-[#FFD166] cursor-pointer transition-colors capitalize"
              style={{ borderRadius: '4px' }}
            >
              Light: {timeOfDay}
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              className="py-2.5 px-2 text-xs font-medium bg-white/8 hover:bg-white/14 text-[#F4F1EA] cursor-pointer transition-colors"
              style={{ borderRadius: '4px' }}
            >
              Audio: {muted ? 'Off' : 'On'}
            </button>
            <button
              type="button"
              onClick={onToggleTouchControls}
              className="py-2.5 px-2 text-xs font-medium bg-white/8 hover:bg-white/14 text-[#F4F1EA] cursor-pointer transition-colors"
              style={{ borderRadius: '4px' }}
            >
              Pad: {showTouchControls ? 'On' : 'Auto'}
            </button>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full py-2.5 bg-[#C9742A] hover:bg-[#D98338] text-white font-semibold text-sm tracking-wide uppercase cursor-pointer transition-colors"
            style={{ borderRadius: '4px' }}
          >
            Resume City
          </button>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={onResetPosition}
              className="py-2 text-xs font-medium text-[#D5DCE4] bg-white/6 hover:bg-white/12 cursor-pointer transition-colors"
              style={{ borderRadius: '4px' }}
            >
              Reset Plaza
            </button>
            <button
              type="button"
              onClick={onResetProgress}
              className="py-2 text-xs font-medium text-[#E0B184] bg-white/6 hover:bg-white/12 cursor-pointer transition-colors"
              style={{ borderRadius: '4px' }}
            >
              Reset Save
            </button>
            <button
              type="button"
              onClick={onReturnTitle}
              className="py-2 text-xs font-medium text-[#D5DCE4] bg-white/6 hover:bg-white/12 cursor-pointer transition-colors"
              style={{ borderRadius: '4px' }}
            >
              Title Screen
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
