interface MsnNeonEnvelopeLogoProps {
  size?: 'sm' | 'lg';
  isOpen?: boolean;
  className?: string;
}

export function MsnNeonEnvelopeLogo({
  size = 'lg',
  isOpen = false,
  className = '',
}: MsnNeonEnvelopeLogoProps) {
  if (size === 'sm') {
    return (
      <div
        className={`relative flex h-10 w-12 shrink-0 items-center justify-center rounded-md border border-cyan-400/60 bg-[#041428]/90 shadow-[0_0_12px_rgba(7,255,255,0.28)] ${className}`}
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 64 46"
          className="h-8 w-10 overflow-visible"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <rect
            x="3"
            y="5"
            width="58"
            height="36"
            rx="4"
            stroke="#07ffff"
            strokeWidth="2.4"
            fill="#031022"
          />
          <path
            d="M4 7 L32 24 L60 7"
            stroke="#00c8ff"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M4 39 L22 25 M60 39 L42 25"
            stroke="#00a8e8"
            strokeOpacity="0.7"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <text
            x="32"
            y="29"
            textAnchor="middle"
            fill="#07ffff"
            fontSize="12"
            fontWeight="800"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            letterSpacing="1.5"
          >
            MSN
          </text>
        </svg>
      </div>
    );
  }

  return (
    <div
      className={`relative inline-flex flex-col items-center justify-center ${className}`}
      aria-hidden="true"
    >
      {/* Tarjeta de correo azul neón con el sobre y las letras MSN en el centro */}
      <div className="relative rounded-xl border border-cyan-400/65 bg-gradient-to-b from-[#041830]/95 via-[#030f22]/95 to-[#020814]/95 p-6 shadow-[0_0_32px_rgba(7,255,255,0.22)]">
        <svg
          viewBox="0 0 220 156"
          className="h-32 w-48 sm:h-36 sm:w-52 overflow-visible drop-shadow-[0_0_14px_rgba(7,255,255,0.65)]"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <linearGradient id="msnNeonBlueStroke" x1="0" y1="0" x2="220" y2="156" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#07ffff" />
              <stop offset="55%" stopColor="#00b4ff" />
              <stop offset="100%" stopColor="#00e5ff" />
            </linearGradient>
            <linearGradient id="msnCardSurface" x1="16" y1="22" x2="204" y2="138" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#062242" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#020c1b" stopOpacity="0.95" />
            </linearGradient>
          </defs>

          {/* Pestaña de carpeta cerrada superior */}
          <path
            d="M22 26 L22 16 C22 12.7 24.7 10 28 10 L82 10 C86 10 89 12 91.5 15 L98 24"
            stroke="#00c8ff"
            strokeWidth="2.4"
            strokeLinecap="round"
            fill="#041933"
          />

          {/* Cuerpo de la tarjeta / sobre */}
          <rect
            x="14"
            y="24"
            width="192"
            height="118"
            rx="10"
            fill="url(#msnCardSurface)"
            stroke="url(#msnNeonBlueStroke)"
            strokeWidth="3.2"
          />

          {/* Solapa superior del sobre */}
          <path
            d={isOpen ? 'M18 28 L110 8 L202 28' : 'M18 28 L110 84 L202 28'}
            stroke="#07ffff"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Pliegues inferiores del sobre */}
          <path
            d="M18 138 L82 86 M202 138 L138 86"
            stroke="#00b4ff"
            strokeOpacity="0.72"
            strokeWidth="2.2"
            strokeLinecap="round"
          />

          {/* Placa central del sobre con las letras MSN */}
          <rect
            x="68"
            y="62"
            width="84"
            height="34"
            rx="6"
            fill="#031227"
            stroke="#07ffff"
            strokeWidth="2.2"
          />
          <text
            x="110"
            y="86"
            textAnchor="middle"
            fill="#07ffff"
            fontSize="24"
            fontWeight="900"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            letterSpacing="4"
          >
            MSN
          </text>
        </svg>
      </div>
    </div>
  );
}
