import { type LandmarkDef } from '../game/config';

interface LandmarkModalProps {
  landmark: LandmarkDef;
  onClose: () => void;
}

export function LandmarkModal({ landmark, onClose }: LandmarkModalProps) {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(10, 16, 24, 0.56)' }}
      role="dialog"
      aria-modal="true"
      aria-label={landmark.name}
    >
      <div
        className="w-full max-w-md p-6 text-[#F4F1EA]"
        style={{
          backgroundColor: '#151F2E',
          border: `1px solid ${landmark.accentHex}`,
          borderRadius: '6px',
          boxShadow: '0 22px 52px rgba(0,0,0,0.52)',
        }}
      >
        <div className="text-xs tracking-widest uppercase" style={{ color: landmark.accentHex }}>
          {landmark.role}
        </div>
        <h2 className="mt-1 font-display text-3xl font-bold tracking-wide text-white">
          {landmark.name}
        </h2>
        <p className="mt-3 text-sm leading-relaxed text-[#D0D8E2]">
          {landmark.description}
        </p>
        <p className="mt-4 pt-3 border-t border-white/10 text-xs text-[#9EACC0]">
          {landmark.milestoneNote}
        </p>
        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-[#C9742A] hover:bg-[#D98338] text-white text-xs font-semibold uppercase tracking-wide cursor-pointer transition-colors"
            style={{ borderRadius: '4px' }}
          >
            Continue Exploring
          </button>
        </div>
      </div>
    </div>
  );
}
