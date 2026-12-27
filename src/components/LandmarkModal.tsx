import { type LandmarkDef } from '../game/config';
import {
  canCraftStool,
  canGatherOak,
  canSellStool,
  type CraftState,
  ECONOMY_CONFIG,
} from '../game/economy';

interface LandmarkModalProps {
  landmark: LandmarkDef;
  craftState: CraftState;
  onGatherOak: (sourceLabel: string) => void;
  onCraftStool: () => void;
  onSellStool: (buyerLabel: string) => void;
  onClose: () => void;
}

export function LandmarkModal({
  landmark,
  craftState,
  onGatherOak,
  onCraftStool,
  onSellStool,
  onClose,
}: LandmarkModalProps) {
  const gatherCheck = canGatherOak(craftState);
  const craftCheck = canCraftStool(craftState);
  const sellCheck = canSellStool(craftState);

  const isWorkshop = landmark.id === 'artisan_workshop';
  const isTimberDepot = landmark.id === 'timber_depot';
  const isRetail = landmark.id === 'harbor_arcade';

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
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-xs tracking-widest uppercase" style={{ color: landmark.accentHex }}>
              {landmark.role}
            </div>
            <h2 className="mt-1 font-display text-3xl font-bold tracking-wide text-white">
              {landmark.name}
            </h2>
          </div>
          <div className="text-right font-mono-num text-[11px] text-[#B7C2D0] shrink-0">
            <div>${craftState.capital.toLocaleString()}</div>
            <div>{craftState.oak} Oak · {craftState.stools} Stools</div>
          </div>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-[#D0D8E2]">
          {landmark.description}
        </p>

        {/* Contextual playable Master Craftsman actions */}
        {(isWorkshop || isTimberDepot || isRetail) && (
          <div className="mt-4 pt-3 border-t border-white/10 space-y-2">
            {(isWorkshop || isTimberDepot) && (
              <button
                type="button"
                disabled={!gatherCheck.ok}
                onClick={() =>
                  onGatherOak(isWorkshop ? 'Workshop lumber rack' : 'Northgate timber pickup')
                }
                className="w-full py-2 px-3 flex items-center justify-between text-xs font-semibold bg-white/8 hover:bg-white/14 disabled:opacity-40 disabled:cursor-not-allowed text-[#F4F1EA] cursor-pointer transition-colors"
                style={{ borderRadius: '4px' }}
              >
                <span>Gather +{ECONOMY_CONFIG.oakBundleQty} Oak Planks</span>
                <span className="font-mono-num text-[#CBA65C]">Free</span>
              </button>
            )}

            {isWorkshop && (
              <button
                type="button"
                disabled={!craftCheck.ok}
                onClick={() => {
                  onCraftStool();
                  onClose();
                }}
                className="w-full py-2.5 px-3 flex items-center justify-between text-xs font-semibold bg-[#C9742A] hover:bg-[#D98338] disabled:opacity-40 disabled:cursor-not-allowed text-white cursor-pointer transition-colors"
                style={{ borderRadius: '4px' }}
              >
                <span>Craft Oak Stool (Workbench · {ECONOMY_CONFIG.craftDurationSec}s)</span>
                <span className="font-mono-num">
                  {ECONOMY_CONFIG.craftOakCost} Oak · ${ECONOMY_CONFIG.craftHardwareCost}
                </span>
              </button>
            )}

            {isRetail && (
              <button
                type="button"
                disabled={!sellCheck.ok}
                onClick={() => onSellStool('Sold to Oak & Loom')}
                className="w-full py-2.5 px-3 flex items-center justify-between text-xs font-semibold bg-[#1F7A8C] hover:bg-[#2790A4] disabled:opacity-40 disabled:cursor-not-allowed text-white cursor-pointer transition-colors"
                style={{ borderRadius: '4px' }}
              >
                <span>Sell 1 Oak Stool to Oak & Loom</span>
                <span className="font-mono-num">+${ECONOMY_CONFIG.stoolSalePrice}</span>
              </button>
            )}

            {!craftCheck.ok && isWorkshop && (
              <div className="text-[11px] text-[#CBA65C]">{craftCheck.reason}</div>
            )}
            {!sellCheck.ok && isRetail && (
              <div className="text-[11px] text-[#CBA65C]">{sellCheck.reason}</div>
            )}
          </div>
        )}

        {/* Recent visible transaction ledger (guide rule: explain economy changes clearly) */}
        {craftState.ledger.length > 0 && (
          <div className="mt-4 pt-3 border-t border-white/10">
            <div className="text-[10px] uppercase tracking-[0.14em] text-[#9EACC0] mb-1.5">
              Recent Ledger
            </div>
            <div className="space-y-1 max-h-24 overflow-y-auto">
              {craftState.ledger.slice(0, 4).map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between text-[11px] text-[#D0D8E2]"
                >
                  <span className="truncate pr-2">{entry.label}</span>
                  <span className="font-mono-num shrink-0 text-[#B7C2D0]">
                    {[
                      entry.deltaCapital !== 0
                        ? `${entry.deltaCapital > 0 ? '+' : '-'}$${Math.abs(entry.deltaCapital)}`
                        : null,
                      entry.deltaOak !== 0
                        ? `${entry.deltaOak > 0 ? '+' : ''}${entry.deltaOak} Oak`
                        : null,
                      entry.deltaStools !== 0
                        ? `${entry.deltaStools > 0 ? '+' : ''}${entry.deltaStools} Stool`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-white/10 hover:bg-white/18 text-white text-xs font-semibold uppercase tracking-wide cursor-pointer transition-colors"
            style={{ borderRadius: '4px' }}
          >
            Continue Exploring
          </button>
        </div>
      </div>
    </div>
  );
}
