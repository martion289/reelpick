import { useEffect, useState } from 'react';
import type { KnockoutCoinFlip } from '@reelpick/shared';
import { ArrowRight, Check, Dices } from 'lucide-react';
import { resolveCardArtworkUrl } from './SwipeDeckStage.js';

interface CoinFlipOverlayProps {
  flip: KnockoutCoinFlip | null;
  roomCode?: string;
  onComplete: () => void;
}

export function CoinFlipOverlay({ flip, roomCode, onComplete }: CoinFlipOverlayProps) {
  const [landed, setLanded] = useState(false);

  useEffect(() => {
    if (!flip) {
      setLanded(false);
      return;
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    setLanded(reducedMotion);

    const landTimer = reducedMotion
      ? null
      : window.setTimeout(() => {
          setLanded(true);
        }, 1600);

    const doneTimer = window.setTimeout(
      () => {
        onComplete();
      },
      reducedMotion ? 1400 : 2850
    );

    return () => {
      if (landTimer !== null) window.clearTimeout(landTimer);
      window.clearTimeout(doneTimer);
    };
  }, [flip?.id, onComplete]);

  if (!flip) return null;

  const leftThumb = resolveCardArtworkUrl(flip.leftThumb, roomCode, 200, 300);
  const rightThumb = resolveCardArtworkUrl(flip.rightThumb, roomCode, 200, 300);
  const isLeftWin = flip.winnerSide === 'left';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="50/50 Coin Flip"
      className="fixed inset-0 z-50 bg-black/82 backdrop-blur-md flex items-center justify-center p-5"
    >
      <div className="w-full max-w-sm rounded-2xl bg-[#101216] border border-white/15 p-6 flex flex-col items-center text-center space-y-5 shadow-2xl">
        <div className="space-y-1">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#181B22] border border-white/12 text-[11px] font-semibold uppercase tracking-wider text-[#F5F7FA]">
            <Dices className="w-3.5 h-3.5" />
            <span>50 / 50 Coin Flip</span>
          </span>
          {flip.triggeredBy && (
            <p className="text-[11px] text-[#98A0B0]">Flipped by {flip.triggeredBy}</p>
          )}
        </div>

        {/* 3D Animated Coin */}
        <div className="pt-8 pb-2 flex flex-col items-center justify-center">
          <div className="coin-scene">
            <div key={flip.id} className="coin-arc">
              <div
                className={`coin-body ${isLeftWin ? 'coin-flip-a' : 'coin-flip-b'}`}
              >
                {/* Face A (Alabaster Platinum) */}
                <div
                  className={`coin-face flex flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#FFFFFF] via-[#E6EAF0] to-[#B7C0CE] text-[#07080A] border-4 shadow-inner ${
                    landed && isLeftWin ? 'border-[#22C55E]' : 'border-white'
                  }`}
                >
                  {leftThumb && (
                    <img
                      src={leftThumb}
                      alt={flip.leftTitle}
                      className="absolute inset-1.5 w-[calc(100%-0.75rem)] h-[calc(100%-0.75rem)] rounded-full object-cover opacity-30 pointer-events-none"
                    />
                  )}
                  <div className="relative z-10 flex flex-col items-center px-3">
                    <span className="font-display text-4xl font-black leading-none tracking-tight">
                      A
                    </span>
                    <span className="mt-1 text-[10px] font-bold uppercase tracking-wider line-clamp-1 max-w-[100px]">
                      {flip.leftTitle}
                    </span>
                  </div>
                </div>

                {/* Face B (Brushed Obsidian) */}
                <div
                  className={`coin-face coin-face-back flex flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#232834] via-[#101216] to-[#07080A] text-[#F5F7FA] border-4 shadow-inner ${
                    landed && !isLeftWin ? 'border-[#22C55E]' : 'border-white/45'
                  }`}
                >
                  {rightThumb && (
                    <img
                      src={rightThumb}
                      alt={flip.rightTitle}
                      className="absolute inset-1.5 w-[calc(100%-0.75rem)] h-[calc(100%-0.75rem)] rounded-full object-cover opacity-35 pointer-events-none"
                    />
                  )}
                  <div className="relative z-10 flex flex-col items-center px-3">
                    <span className="font-display text-4xl font-black leading-none tracking-tight">
                      B
                    </span>
                    <span className="mt-1 text-[10px] font-bold uppercase tracking-wider line-clamp-1 max-w-[100px]">
                      {flip.rightTitle}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="coin-shadow mt-3 w-24 h-2.5 rounded-full bg-black/70 blur-[2px]" />
        </div>

        {/* Contender Pills */}
        <div className="w-full grid grid-cols-2 gap-2">
          <div
            className={`px-3 py-2 rounded-xl border text-left transition ${
              landed && isLeftWin
                ? 'bg-[#22C55E]/15 border-[#22C55E] text-[#F5F7FA]'
                : landed
                  ? 'bg-[#07080A] border-white/8 text-[#5C6475] opacity-60'
                  : 'bg-[#07080A] border-white/12 text-[#C6CCD8]'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] font-mono uppercase text-[#98A0B0]">Option A</span>
              {landed && isLeftWin && <Check className="w-3.5 h-3.5 text-[#22C55E]" />}
            </div>
            <p className="text-xs font-semibold truncate mt-0.5">{flip.leftTitle}</p>
          </div>

          <div
            className={`px-3 py-2 rounded-xl border text-left transition ${
              landed && !isLeftWin
                ? 'bg-[#22C55E]/15 border-[#22C55E] text-[#F5F7FA]'
                : landed
                  ? 'bg-[#07080A] border-white/8 text-[#5C6475] opacity-60'
                  : 'bg-[#07080A] border-white/12 text-[#C6CCD8]'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] font-mono uppercase text-[#98A0B0]">Option B</span>
              {landed && !isLeftWin && <Check className="w-3.5 h-3.5 text-[#22C55E]" />}
            </div>
            <p className="text-xs font-semibold truncate mt-0.5">{flip.rightTitle}</p>
          </div>
        </div>

        {/* Status / Winner Reveal */}
        <div className="w-full min-h-[56px] flex flex-col items-center justify-center gap-2">
          {landed ? (
            <>
              <p className="font-display text-base font-bold text-[#22C55E]">
                {flip.winnerTitle} wins the flip!
              </p>
              <button
                type="button"
                onClick={onComplete}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F5F7FA] text-[#07080A] text-xs font-bold hover:bg-white transition"
              >
                <span>Continue</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </>
          ) : (
            <p className="text-xs font-medium text-[#98A0B0] animate-pulse">Flipping coin…</p>
          )}
        </div>
      </div>
    </div>
  );
}
