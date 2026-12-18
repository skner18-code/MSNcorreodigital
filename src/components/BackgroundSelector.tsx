import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Layers } from 'lucide-react';
import {
  BACKGROUND_THEME_OPTIONS,
  BackgroundThemeId,
} from './BackgroundBackdrop';

interface BackgroundSelectorProps {
  value: BackgroundThemeId;
  onChange: (next: BackgroundThemeId) => void;
  align?: 'left' | 'right';
  compact?: boolean;
}

const SWATCH_CLASS_MAP: Record<BackgroundThemeId, string> = {
  matrix:
    'bg-[radial-gradient(circle_at_28%_28%,#00ff88_0%,transparent_62%),radial-gradient(circle_at_75%_75%,#00d9ff_0%,transparent_65%),#030712]',
  orbit:
    'bg-[radial-gradient(circle_at_28%_28%,#00e5ff_0%,transparent_62%),radial-gradient(circle_at_75%_75%,#34d399_0%,transparent_65%),#030c14]',
  circuits:
    'bg-[radial-gradient(circle_at_28%_28%,#06b6d4_0%,transparent_62%),radial-gradient(circle_at_75%_75%,#a855f7_0%,transparent_65%),#060516]',
  waves:
    'bg-[radial-gradient(circle_at_28%_28%,#14f1d9_0%,transparent_62%),radial-gradient(circle_at_75%_75%,#3b82f6_0%,transparent_65%),#020a14]',
};

export function BackgroundSelector({
  value,
  onChange,
  align = 'right',
  compact = false,
}: BackgroundSelectorProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Seleccionar fondo animado"
        className={`inline-flex items-center gap-1.5 rounded-md border font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-xs'
        } ${
          open
            ? 'border-cyan-300 bg-slate-800 text-cyan-100 shadow-[0_0_12px_rgba(34,211,238,0.25)]'
            : 'border-cyan-500/45 bg-slate-900/90 text-cyan-200 hover:border-cyan-300 hover:bg-slate-800 hover:text-white'
        }`}
      >
        <Layers className="h-3.5 w-3.5 shrink-0 text-cyan-300" aria-hidden="true" />
        <span>Fondos</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-cyan-200' : 'text-cyan-300/80'
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Opciones de fondo animado"
          className={`absolute top-full mt-2 w-64 rounded-lg border border-cyan-500/35 bg-slate-950/98 backdrop-blur-md shadow-[0_18px_48px_rgba(0,0,0,0.75)] p-1.5 z-[100] ${
            align === 'left' ? 'left-0' : 'right-0'
          }`}
        >
          <p className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-400 border-b border-slate-800/90 mb-1">
            Fondo de pantalla
          </p>
          <div className="space-y-0.5">
            {BACKGROUND_THEME_OPTIONS.map((option) => {
              const isActive = option.id === value;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isActive}
                  onClick={() => {
                    onChange(option.id);
                    setOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-left border transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-cyan-400 ${
                    isActive
                      ? 'bg-slate-800/90 border-cyan-500/45 text-white'
                      : 'bg-transparent border-transparent text-slate-200 hover:bg-slate-900 hover:text-white'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`h-7 w-7 rounded border border-slate-700/80 shrink-0 ${SWATCH_CLASS_MAP[option.id]}`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-semibold leading-tight truncate">
                      {option.label}
                    </span>
                    <span className="block text-[11px] text-slate-400 leading-tight truncate mt-0.5">
                      {option.description}
                    </span>
                  </span>
                  {isActive && (
                    <Check
                      className="h-4 w-4 text-cyan-300 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
