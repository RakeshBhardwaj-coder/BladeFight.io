import { useId } from 'react';
import { Plus } from 'lucide-react';

export function GoldCoinIcon({ className = 'w-5 h-5' }) {
  const uid = useId().replace(/:/g, '');
  const faceGrad = `cartoon-coin-face-${uid}`;

  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id={faceGrad} x1="8" y1="5" x2="28" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF59D" />
          <stop offset="42%" stopColor="#FFD426" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
      </defs>

      {/* Chunky 3D cartoon lower rim extrusion */}
      <circle cx="18" cy="20" r="14" fill="#B45309" stroke="#18120B" strokeWidth="2.6" />
      {/* Bright sunny cartoon gold coin body */}
      <circle cx="18" cy="16.5" r="14" fill={`url(#${faceGrad})`} stroke="#18120B" strokeWidth="2.6" />

      {/* Inner embossed ring */}
      <circle cx="18" cy="16.5" r="9.6" fill="#FBBF24" stroke="#B45309" strokeWidth="1.8" />

      {/* Bold cartoon vertical shine slot emblem */}
      <rect
        x="15.7"
        y="10.8"
        width="4.6"
        height="11.4"
        rx="2.3"
        fill="#FFFBEB"
        stroke="#B45309"
        strokeWidth="1.6"
      />

      {/* Crisp cartoon top-left glossy highlight */}
      <path
        d="M9.6 11.4C11.3 8.5 14.3 7 17.5 7"
        stroke="#FFFFFF"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <circle cx="12.2" cy="21.5" r="1.4" fill="#FFFBEB" opacity="0.85" />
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
