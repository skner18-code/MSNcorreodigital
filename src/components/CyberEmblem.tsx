import { useId } from 'react';

interface MsnMatrixLogoIconProps {
  className?: string;
}

export function MsnMatrixLogoIcon({
  className = 'h-8 w-8',
}: MsnMatrixLogoIconProps) {
  const uid = useId().replace(/:/g, '');
  const strokeGradId = `matrix-mail-stroke-${uid}`;
  const beamGreenId = `teleport-beam-green-${uid}`;
  const beamBlueId = `teleport-beam-blue-${uid}`;

  return (
    <svg
      viewBox="0 0 64 56"
      className={`${className} drop-shadow-[0_0_10px_rgba(0,255,136,0.5)]`}
      role="img"
      aria-label="Icono neón Matrix de msncorreodigital sxcaner"
    >
      <defs>
        <linearGradient id={strokeGradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#00FF88" />
          <stop offset="55%" stopColor="#00D9FF" />
          <stop offset="100%" stopColor="#00FF88" />
        </linearGradient>
        <linearGradient id={beamGreenId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#00FF88" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#00FF88" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={beamBlueId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#00D9FF" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#00D9FF" stopOpacity="0" />
        </linearGradient>
      </defs>

      <ellipse
        cx="32"
        cy="5"
        rx="24"
        ry="2.4"
        fill="rgba(0, 255, 136, 0.14)"
        stroke="#00D9FF"
        strokeWidth="0.9"
        strokeOpacity="0.75"
      />

      <line x1="16" y1="5" x2="16" y2="26" stroke={`url(#${beamGreenId})`} strokeWidth="1.2" />
      <line x1="26" y1="4" x2="26" y2="26" stroke={`url(#${beamBlueId})`} strokeWidth="1.3" />
      <line x1="38" y1="4" x2="38" y2="26" stroke={`url(#${beamGreenId})`} strokeWidth="1.3" />
      <line x1="48" y1="5" x2="48" y2="26" stroke={`url(#${beamBlueId})`} strokeWidth="1.2" />

      <g
        fontFamily="IBM Plex Mono, monospace"
        fontSize="5.4"
        fontWeight="700"
        textAnchor="middle"
        className="animate-matrix-teleport"
      >
        <text x="16" y="13" fill="#00FF88">1</text>
        <text x="26" y="12" fill="#00D9FF">0</text>
        <text x="38" y="12" fill="#00FF88">@</text>
        <text x="48" y="13" fill="#00D9FF">1</text>
      </g>

      <rect
        x="8"
        y="25"
        width="48"
        height="27"
        rx="3.5"
        fill="rgba(3, 7, 18, 0.9)"
        stroke={`url(#${strokeGradId})`}
        strokeWidth="2.2"
      />

      <line x1="12" y1="32.5" x2="52" y2="32.5" stroke="#00FF88" strokeWidth="0.65" strokeOpacity="0.3" />
      <line x1="12" y1="45" x2="52" y2="45" stroke="#00D9FF" strokeWidth="0.65" strokeOpacity="0.3" />

      <path
        d="M10 26.5 L32 40.5 L54 26.5"
        fill="none"
        stroke={`url(#${strokeGradId})`}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M10 50 L24.5 37 M54 50 L39.5 37"
        fill="none"
        stroke="#00D9FF"
        strokeWidth="1.35"
        strokeOpacity="0.65"
        strokeLinecap="round"
      />

      <circle cx="32" cy="40.5" r="2.2" fill="#00FF88" />
    </svg>
  );
}

const HERO_LOGO_SRC =
  '/assets/aistudio/Meta_AI_msncorreodigital_sxcaner_cutout2_20261216_060203_3452655b.png';

export function CyberEmblem() {
  return (
    <div className="w-full max-w-[540px] mx-auto select-none">
      <div className="relative overflow-hidden rounded-lg border border-cyan-500/35 bg-gradient-to-br from-slate-950/95 via-[#03121e]/90 to-[#031915]/90 p-4 sm:p-5 shadow-[0_0_28px_rgba(0,217,255,0.14)]">
        <div
          aria-hidden="true"
          className="absolute inset-x-4 top-2.5 h-px bg-gradient-to-r from-transparent via-cyan-400/75 to-transparent"
        />
        <div
          aria-hidden="true"
          className="absolute inset-x-4 bottom-2.5 h-px bg-gradient-to-r from-transparent via-emerald-400/75 to-transparent"
        />

        <div className="relative z-10 flex items-center justify-center">
          <img
            src={HERO_LOGO_SRC}
            alt="msncorreodigital sxcaner"
            className="w-full max-w-[380px] h-auto object-contain mx-auto drop-shadow-[0_0_20px_rgba(0,217,255,0.22)]"
          />
        </div>
      </div>
    </div>
  );
}
