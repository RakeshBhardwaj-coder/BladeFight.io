import { useId } from 'react';
import { Plus } from 'lucide-react';

export function GoldCoinIcon({ className = 'w-5 h-5' }) {
  const uid = useId().replace(/:/g, '');
  const faceGrad = `cartoon-coin-face-${uid}`;
  const rimGrad = `cartoon-coin-rim-${uid}`;

  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id={faceGrad} x1="8" y1="4" x2="28" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF6A1" />
          <stop offset="45%" stopColor="#FFD426" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
        <linearGradient id={rimGrad} x1="18" y1="6" x2="18" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#D97706" />
          <stop offset="100%" stopColor="#92400E" />
        </linearGradient>
      </defs>

      {/* Simple 3D gold coin base rim */}
      <circle cx="18" cy="19.5" r="13.5" fill={`url(#${rimGrad})`} stroke="#14110B" strokeWidth="2.3" />
      {/* Simple gold coin face */}
      <circle cx="18" cy="16.5" r="13.5" fill={`url(#${faceGrad})`} stroke="#14110B" strokeWidth="2.3" />
      {/* Clean inner embossed circle */}
      <circle cx="18" cy="16.5" r="9.6" fill="#FBBF24" stroke="#B45309" strokeWidth="1.6" />
      {/* Classic simple vertical coin bar */}
      <rect
        x="15.8"
        y="10.8"
        width="4.4"
        height="11.4"
        rx="2.2"
        fill="#FFFBEB"
        stroke="#B45309"
        strokeWidth="1.4"
      />
      {/* Subtle top-left shine */}
      <path
        d="M9.8 11.4C11.6 8.7 14.4 7.2 17.5 7.2"
        stroke="#FFFFFF"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.9"
      />
    </svg>
  );
}

export function WatchAdIcon({ className = 'w-5 h-5' }) {
  const uid = useId().replace(/:/g, '');
  const bodyGrad = `watch-ad-body-${uid}`;

  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id={bodyGrad} x1="5" y1="8" x2="31" y2="31" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#334155" />
          <stop offset="100%" stopColor="#1E293B" />
        </linearGradient>
      </defs>

      {/* Film clapperboard / video ad frame (non-YouTube) */}
      <rect
        x="4"
        y="6.5"
        width="28"
        height="24"
        rx="6"
        fill={`url(#${bodyGrad})`}
        stroke="#101521"
        strokeWidth="2.4"
      />
      {/* Top filmstrip header bar */}
      <path
        d="M5.2 12.2H30.8V10.5C30.8 8.4 29.1 7.2 27 7.2H9C6.9 7.2 5.2 8.4 5.2 10.5V12.2Z"
        fill="#0EA5E9"
      />
      {/* Diagonal clapper stripes */}
      <path d="M10.5 7.4L8.2 12.2M16.5 7.4L14.2 12.2M22.5 7.4L20.2 12.2M28 7.6L26 12.2" stroke="#0F172A" strokeWidth="1.9" />
      <line x1="4.8" y1="12.5" x2="31.2" y2="12.5" stroke="#101521" strokeWidth="2" />

      {/* Crisp golden play triangle inside dark screen */}
      <path
        d="M15.2 16.2L23.4 20.8L15.2 25.4V16.2Z"
        fill="#FFD426"
        stroke="#101521"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function GoldCoinStackIcon({ className = 'w-11 h-11' }) {
  return (
    <div className={`relative flex items-center justify-center shrink-0 ${className}`} aria-hidden="true">
      <GoldCoinIcon className="w-[62%] h-[62%] absolute top-0 left-0 -rotate-12 drop-shadow-[0_2px_0_#0A0E17]" />
      <GoldCoinIcon className="w-[64%] h-[64%] absolute top-0.5 right-0 rotate-12 drop-shadow-[0_2px_0_#0A0E17]" />
      <GoldCoinIcon className="w-[74%] h-[74%] relative translate-y-1.5 drop-shadow-[0_3px_0_#0A0E17]" />
    </div>
  );
}

export function CoinTreasuryBadge({
  coins = 0,
  onClick,
  size = 'md',
  showPlus = false,
  title = 'Add Coins',
  className = '',
}) {
  const formatted = Number(coins || 0).toLocaleString();
  const isSm = size === 'sm';

  const baseClass = isSm
    ? 'h-9 pl-2 pr-2 gap-1.5 rounded-2xl text-xs'
    : 'h-10 sm:h-11 pl-2.5 pr-2 gap-2 rounded-2xl text-sm';

  const frameClass =
    `inline-flex items-center ${baseClass} bg-[#23304C] border-[3px] border-[#101521] ` +
    'shadow-[inset_0_2px_0_rgba(255,255,255,0.22),0_4px_0_#090D16] whitespace-nowrap shrink-0';

  const content = (
    <>
      <GoldCoinIcon className={isSm ? 'w-5 h-5' : 'w-6 h-6'} />
      <span className="font-display font-bold tabular-nums tracking-wide text-[#FFF9DB] comic-stroke-sm">
        {formatted}
      </span>
      {onClick && showPlus && (
        <span className="ml-0.5 w-6 h-6 rounded-xl bg-gradient-to-b from-[#4ADE80] to-[#16A34A] border-2 border-[#101521] text-white flex items-center justify-center shadow-[inset_0_2px_0_rgba(255,255,255,0.45),0_2px_0_#090D16] group-hover:brightness-110 transition">
          <Plus className="w-3.5 h-3.5 stroke-[3.5]" />
        </span>
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={title}
        aria-label={`Coins: ${formatted}. ${title}`}
        className={`group ${frameClass} hover:bg-[#2B3B5C] active:translate-y-[2px] active:shadow-[inset_0_2px_0_rgba(255,255,255,0.16),0_2px_0_#090D16] transition cursor-pointer ${className}`}
      >
        {content}
      </button>
    );
  }

  return (
    <div className={`${frameClass} ${className}`} aria-label={`Coins: ${formatted}`}>
      {content}
    </div>
  );
}
