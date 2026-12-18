interface FuturisticLaserScannerProps {
  className?: string;
}

export function FuturisticLaserScanner({ className = '' }: FuturisticLaserScannerProps) {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 z-0 overflow-hidden select-none ${className}`}
    >
      {/* Marcadores laterales sutiles del detector del escáner */}
      <div className="absolute inset-y-0 left-2 sm:left-4 w-4 flex flex-col justify-between py-6 opacity-35 font-mono text-[9px] text-[#ff6600]">
        <span>+00</span>
        <span>+25</span>
        <span>+50</span>
        <span>+75</span>
        <span>+99</span>
      </div>
      <div className="absolute inset-y-0 right-2 sm:right-4 w-4 flex flex-col justify-between py-6 opacity-35 font-mono text-[9px] text-[#ff6600] text-right">
        <span>SCAN</span>
        <span>RADAR</span>
        <span>LAZER</span>
        <span>SYNC</span>
        <span>READY</span>
      </div>

      {/* Línea que baja como detector láser del escáner */}
      <div className="absolute left-0 right-0 animate-scanner-sweep z-10">
        {/* Halo / abanico difuso vertical detrás de la línea láser */}
        <div className="h-10 w-full bg-gradient-to-b from-transparent via-[#ff3b00]/10 to-[#ff003c]/25" />

        {/* Rayo central del láser de alta intensidad */}
        <div className="relative h-[2.5px] w-full bg-gradient-to-r from-transparent via-[#ff003c] via-[#ff5500] via-white via-[#ff7700] via-[#ffe600] to-transparent shadow-[0_0_14px_#ff003c,0_0_28px_#ff5500,0_0_42px_#ffe600]" />

        {/* Sensor central móvil del escáner láser con coordenadas */}
        <div className="absolute left-1/2 -top-3.5 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border border-[#ff5500]/60 bg-[#090204]/90 backdrop-blur-md shadow-[0_0_12px_rgba(255,85,0,0.6)]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#ffe600] animate-ping" />
          <span className="text-[9px] font-mono font-bold tracking-widest text-[#ffe600] uppercase">
            Escáner Láser
          </span>
          <span className="text-[9px] font-mono text-[#ff5500]">▼</span>
        </div>
      </div>

      {/* Área del detector al fondo donde al terminar de bajar el láser se crea MSNcorreo */}
      <div className="absolute bottom-2 sm:bottom-4 left-1/2 -translate-x-1/2 flex flex-col items-center justify-center z-10 w-full max-w-xl px-4">
        {/* Barra detectora donde impacta el rayo láser */}
        <div className="w-full max-w-md h-[1.5px] bg-gradient-to-r from-transparent via-[#ff003c] via-[#ff7700] via-[#ffe600] to-transparent animate-detector-hit" />

        {/* Nombre MSNcorreo creado por el detector con rojo neón, naranja y amarillo en juego de luces */}
        <div className="mt-1 flex flex-col items-center text-center animate-neon-lightshow">
          {/* Encabezado técnico del detector */}
          <div className="flex items-center gap-2 text-[10px] sm:text-xs font-mono font-semibold tracking-widest uppercase text-[#ffe600]/80">
            <span className="text-[#ff003c]">«</span>
            <span className="text-[#ff6600]">DETECTOR LÁSER MSN</span>
            <span className="text-[#ff003c]">»</span>
          </div>

          {/* Logotipo futurista MSNcorreo con juego de luces */}
          <div className="relative my-0.5 flex items-center justify-center">
            {/* Brillo de fondo con halo rojo/naranja/amarillo */}
            <div
              className="absolute inset-0 blur-lg bg-gradient-to-r from-[#ff003c]/35 via-[#ff5500]/45 to-[#ffe600]/40 -z-10 scale-125"
              aria-hidden="true"
            />

            <span className="font-extrabold tracking-[0.25em] sm:tracking-[0.35em] text-2xl sm:text-3xl md:text-4xl uppercase bg-gradient-to-r from-[#ff003c] via-[#ff5500] via-[#ff9900] to-[#ffe600] bg-clip-text text-transparent drop-shadow-[0_0_12px_rgba(255,0,60,0.8)] drop-shadow-[0_0_24px_rgba(255,100,0,0.7)] drop-shadow-[0_0_36px_rgba(255,230,0,0.55)] font-mono">
              MSNcorreo
            </span>
          </div>

          {/* Micro-leyenda de sistema */}
          <p className="text-[9px] sm:text-[10px] font-mono tracking-widest text-[#ffaa00]/70 uppercase">
            [ ESCANEO ACTIVO · RED NEÓN MSN DIGITAL ]
          </p>
        </div>
      </div>
    </div>
  );
}
