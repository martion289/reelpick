import type { CSSProperties } from 'react';

interface FestiveOverlayProps {
  active: boolean;
  topClassName?: string;
}

interface SnowflakeSpec {
  leftPct: number;
  sizePx: number;
  opacity: number;
  durationSec: number;
  delaySec: number;
  driftPx: number;
}

const SNOWFLAKES: SnowflakeSpec[] = Array.from({ length: 32 }, (_, idx) => {
  const depth = idx % 3;
  const sizePx = depth === 0 ? 2.8 : depth === 1 ? 4.4 : 6.2;
  const opacity = depth === 0 ? 0.34 : depth === 1 ? 0.56 : 0.8;
  const durationSec = 7.5 + ((idx * 17) % 9);
  const delaySec = -((idx * 2.3) % durationSec);
  const driftPx = ((idx % 7) - 3) * 10;
  const leftPct = (idx * 3.1 + (idx % 5) * 1.4) % 98;
  return { leftPct, sizePx, opacity, durationSec, delaySec, driftPx };
});

const BULB_COLORS = ['#F43F5E', '#22C55E', '#60A5FA', '#FEF08A', '#F5F7FA'];
const BULB_DROPS = ['mt-0.5', 'mt-2', 'mt-3', 'mt-2', 'mt-0.5'];

const FAIRY_BULBS = Array.from({ length: 15 }, (_, idx) => ({
  color: BULB_COLORS[idx % BULB_COLORS.length],
  dropClass: BULB_DROPS[idx % BULB_DROPS.length],
  durationSec: 2.2 + ((idx * 0.37) % 1.4),
  delaySec: -((idx * 0.45) % 2.4)
}));

export function FestiveOverlay({ active, topClassName = 'top-[52px]' }: FestiveOverlayProps) {
  if (!active) return null;

  return (
    <>
      {/* Gentle GPU-composited Snowfall */}
      <div
        aria-hidden="true"
        className="fixed inset-0 z-20 overflow-hidden pointer-events-none select-none"
      >
        {SNOWFLAKES.map((flake, idx) => {
          const style: CSSProperties = {
            left: `${flake.leftPct.toFixed(1)}%`,
            width: `${flake.sizePx}px`,
            height: `${flake.sizePx}px`,
            opacity: flake.opacity,
            animationDuration: `${flake.durationSec}s`,
            animationDelay: `${flake.delaySec.toFixed(2)}s`,
            ['--snow-drift' as string]: `${flake.driftPx}px`
          };
          return <span key={idx} className="snow-flake" style={style} />;
        })}
      </div>

      {/* Top Twinkling Fairy Lights Strand */}
      <div
        aria-hidden="true"
        className={`fixed ${topClassName} inset-x-0 z-30 h-11 overflow-hidden pointer-events-none select-none`}
      >
        <svg
          viewBox="0 0 1200 36"
          preserveAspectRatio="none"
          className="w-full h-7 opacity-45"
        >
          <path
            d="M0 4 Q150 30 300 4 Q450 30 600 4 Q750 30 900 4 Q1050 30 1200 4"
            fill="none"
            stroke="rgba(245, 247, 250, 0.38)"
            strokeWidth="1.5"
          />
        </svg>

        <div className="absolute top-0 inset-x-0 flex items-start justify-around px-2">
          {FAIRY_BULBS.map((bulb, idx) => (
            <div
              key={idx}
              className={`flex flex-col items-center ${bulb.dropClass}`}
            >
              <span className="w-1.5 h-1 rounded-t-xs bg-[#262B36] border-b border-black/60" />
              <span
                className="festive-bulb w-2.5 h-3.5 rounded-b-full rounded-t-sm"
                style={{
                  backgroundColor: bulb.color,
                  boxShadow: `0 0 10px 2px ${bulb.color}99`,
                  animationDuration: `${bulb.durationSec.toFixed(2)}s`,
                  animationDelay: `${bulb.delaySec.toFixed(2)}s`
                }}
              />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
