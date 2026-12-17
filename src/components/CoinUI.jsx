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

export function CoinTreasuryBadge({
  coins = 0,
  onClick,
  size = 'md',
  showPlus = false,
  title = 'Power Boosts',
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
