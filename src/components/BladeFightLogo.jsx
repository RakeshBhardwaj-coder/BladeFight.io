export default function BladeFightLogo({ size = 'lg', className = '' }) {
  const isSm = size === 'sm';

  return (
    <div className={`inline-flex items-center justify-center gap-2.5 select-none ${className}`}>
      <svg
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        className={`shrink-0 drop-shadow-[0_4px_0_#0A0E17] ${
          isSm
            ? 'w-9 h-9'
            : 'w-10 h-10 sm:w-11 sm:h-11 md:w-13 md:h-13 lg:w-14 lg:h-14 [@media(max-height:660px)]:w-9 [@media(max-height:660px)]:h-9'
        }`}
      >
        {/* Shield emblem base */}
        <path
          d="M32 6L54 14V31C54 45 43.5 54.5 32 59C20.5 54.5 10 45 10 31V14L32 6Z"
          fill="#1E2942"
          stroke="#101521"
          strokeWidth="4"
          strokeLinejoin="round"
        />
        <path
          d="M32 10.5L49.5 17V31C49.5 42.2 41.2 50 32 54C22.8 50 14.5 42.2 14.5 31V17L32 10.5Z"
          fill="#273859"
        />

        {/* Crossed cartoon swords */}
        <g stroke="#101521" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
          {/* Left-to-right blade */}
          <path d="M19 44L44 17L47 20L22 47Z" fill="#FFFDF7" />
          <path d="M17 39L25 47" stroke="#FFD426" strokeWidth="4.2" />
          {/* Right-to-left blade */}
          <path d="M45 44L20 17L17 20L42 47Z" fill="#FFD426" />
          <path d="M47 39L39 47" stroke="#FF8A1E" strokeWidth="4.2" />
        </g>

        {/* Center spark gem */}
        <circle cx="32" cy="31" r="5.5" fill="#FF8A1E" stroke="#101521" strokeWidth="2.8" />
        <circle cx="30.5" cy="29.5" r="1.8" fill="#FFFDF7" />
      </svg>

      <span
        className={`font-sans font-black tracking-tight leading-none ${
          isSm
            ? 'text-2xl'
            : 'text-3xl sm:text-4xl md:text-5xl lg:text-[3.25rem] [@media(max-height:660px)]:text-3xl'
        }`}
      >
        <span className="text-[#FFFDF7]">Blade</span>
        <span className="text-[#FF8A1E]">Fight</span>
        <span className="text-[#FFD426]">.io</span>
      </span>
    </div>
  );
}
