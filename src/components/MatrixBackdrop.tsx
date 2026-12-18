import { useEffect, useRef } from 'react';

const MATRIX_GLYPHS =
  '01アイウエオカキクケコサシスセソタチツテトMSN@DIGITAL✦✉';

function drawMiniButterfly(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  // Left upper & lower wings
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(-size * 0.9, -size * 0.8, -size * 0.75, -size * 0.1);
  ctx.quadraticCurveTo(-size * 0.65, size * 0.3, 0, size * 0.15);
  ctx.quadraticCurveTo(-size * 0.55, size * 0.75, -size * 0.15, size * 0.65);
  ctx.closePath();
  // Right upper & lower wings
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(size * 0.9, -size * 0.8, size * 0.75, -size * 0.1);
  ctx.quadraticCurveTo(size * 0.65, size * 0.3, 0, size * 0.15);
  ctx.quadraticCurveTo(size * 0.55, size * 0.75, size * 0.15, size * 0.65);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

export function MatrixBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;

    const fontSize = 15;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);
    let columns = Math.max(1, Math.floor(width / fontSize));
    let drops: number[] = Array.from({ length: columns }, () =>
      Math.floor(Math.random() * (height / fontSize)),
    );
    // Alternate neon green and neon blue columns
    let columnColors: boolean[] = Array.from(
      { length: columns },
      (_, idx) => idx % 2 === 0,
    );

    const handleResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
      columns = Math.max(1, Math.floor(width / fontSize));
      drops = Array.from({ length: columns }, (_, i) =>
        drops[i] !== undefined
          ? drops[i]
          : Math.floor(Math.random() * (height / fontSize)),
      );
      columnColors = Array.from({ length: columns }, (_, idx) => idx % 2 === 0);
    };

    window.addEventListener('resize', handleResize);

    // Paint initial dark canvas
    ctx.fillStyle = '#030712';
    ctx.fillRect(0, 0, width, height);

    const drawStep = () => {
      ctx.fillStyle = 'rgba(3, 7, 18, 0.14)';
      ctx.fillRect(0, 0, width, height);

      ctx.font = `500 ${fontSize}px "IBM Plex Mono", monospace`;

      for (let i = 0; i < columns; i += 1) {
        const isGreen = columnColors[i];
        const x = i * fontSize;
        const y = drops[i] * fontSize;

        // Every ~14th drop draws an MSN-inspired mini neon butterfly
        if ((i + drops[i]) % 17 === 0) {
          drawMiniButterfly(
            ctx,
            x + fontSize * 0.4,
            y - fontSize * 0.3,
            fontSize * 0.55,
            isGreen ? 'rgba(0, 255, 136, 0.72)' : 'rgba(0, 217, 255, 0.72)',
          );
        } else {
          const char =
            MATRIX_GLYPHS[Math.floor(Math.random() * MATRIX_GLYPHS.length)];
          ctx.fillStyle = isGreen
            ? 'rgba(0, 255, 136, 0.58)'
            : 'rgba(0, 217, 255, 0.58)';
          ctx.fillText(char, x, y);
        }

        if (y > height && Math.random() > 0.965) {
          drops[i] = 0;
        } else {
          drops[i] += 1;
        }
      }
    };

    if (prefersReducedMotion) {
      for (let step = 0; step < 18; step += 1) {
        drawStep();
      }
      return () => {
        window.removeEventListener('resize', handleResize);
      };
    }

    let animationId = 0;
    let lastTick = 0;
    const intervalMs = 52;

    const loop = (now: number) => {
      if (now - lastTick >= intervalMs) {
        lastTick = now;
        drawStep();
      }
      animationId = window.requestAnimationFrame(loop);
    };

    animationId = window.requestAnimationFrame(loop);

    return () => {
      window.cancelAnimationFrame(animationId);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 h-full w-full opacity-85"
    />
  );
}
