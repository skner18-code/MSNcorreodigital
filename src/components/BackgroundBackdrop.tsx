import { useEffect, useRef } from 'react';
import { MatrixBackdrop } from './MatrixBackdrop';

export type BackgroundThemeId = 'matrix' | 'orbit' | 'circuits' | 'waves';

export interface BackgroundThemeOption {
  id: BackgroundThemeId;
  label: string;
  description: string;
  swatchColors: [string, string, string];
}

export const BACKGROUND_STORAGE_KEY = 'msndigital_backdrop_theme';

export const BACKGROUND_THEME_OPTIONS: readonly BackgroundThemeOption[] = [
  {
    id: 'matrix',
    label: 'Original Matrix',
    description: 'Lluvia de código verde y cian',
    swatchColors: ['#030712', '#00ff88', '#00d9ff'],
  },
  {
    id: 'orbit',
    label: 'Correo en órbita',
    description: 'Sobres, @ y luz flotando',
    swatchColors: ['#030c14', '#00e5ff', '#34d399'],
  },
  {
    id: 'circuits',
    label: 'Circuitos postales',
    description: 'Rutas cian y violeta con pulsos',
    swatchColors: ['#060516', '#06b6d4', '#a855f7'],
  },
  {
    id: 'waves',
    label: 'Olas turquesa',
    description: 'Ondas y rejilla en perspectiva',
    swatchColors: ['#020a14', '#14f1d9', '#3b82f6'],
  },
];

const VALID_THEME_IDS = new Set<string>(
  BACKGROUND_THEME_OPTIONS.map((opt) => opt.id),
);

export function loadSavedBackgroundTheme(): BackgroundThemeId {
  if (typeof window === 'undefined') return 'matrix';
  try {
    const stored = window.localStorage.getItem(BACKGROUND_STORAGE_KEY);
    if (stored && VALID_THEME_IDS.has(stored)) {
      return stored as BackgroundThemeId;
    }
  } catch {
    // Ignore storage access errors (private mode / sandbox restrictions)
  }
  return 'matrix';
}

export function saveBackgroundTheme(theme: BackgroundThemeId): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BACKGROUND_STORAGE_KEY, theme);
  } catch {
    // Ignore storage access errors
  }
}

function drawEnvelope(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  rotation: number,
  strokeColor: string,
  fillColor: string,
  alpha: number,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.globalAlpha = alpha;

  const hw = w * 0.5;
  const hh = h * 0.5;
  const r = Math.min(3, w * 0.12);

  // Soft outer body
  ctx.beginPath();
  ctx.moveTo(-hw + r, -hh);
  ctx.lineTo(hw - r, -hh);
  ctx.quadraticCurveTo(hw, -hh, hw, -hh + r);
  ctx.lineTo(hw, hh - r);
  ctx.quadraticCurveTo(hw, hh, hw - r, hh);
  ctx.lineTo(-hw + r, hh);
  ctx.quadraticCurveTo(-hw, hh, -hw, hh - r);
  ctx.lineTo(-hw, -hh + r);
  ctx.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  ctx.closePath();

  ctx.fillStyle = fillColor;
  ctx.fill();
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 1.25;
  ctx.stroke();

  // Envelope flap
  ctx.beginPath();
  ctx.moveTo(-hw + 1.5, -hh + 1.5);
  ctx.lineTo(0, hh * 0.16);
  ctx.lineTo(hw - 1.5, -hh + 1.5);
  ctx.stroke();

  // Bottom fold accents
  ctx.globalAlpha = alpha * 0.45;
  ctx.beginPath();
  ctx.moveTo(-hw + 1.5, hh - 1.5);
  ctx.lineTo(-hw * 0.25, -hh * 0.05);
  ctx.moveTo(hw - 1.5, hh - 1.5);
  ctx.lineTo(hw * 0.25, -hh * 0.05);
  ctx.stroke();

  ctx.restore();
}

function OrbitMailCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionQuery.matches;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    interface OrbitRing {
      cxRatio: number;
      cyRatio: number;
      rxRatio: number;
      ryRatio: number;
      tilt: number;
      color: string;
      dash: number[];
    }

    interface OrbitItem {
      ringIndex: number;
      angle: number;
      speed: number;
      kind: 'envelope' | 'at' | 'dot';
      size: number;
      isCyan: boolean;
      bobPhase: number;
      bobAmp: number;
    }

    interface StarParticle {
      x: number;
      y: number;
      vx: number;
      vy: number;
      r: number;
      alpha: number;
      phase: number;
      isCyan: boolean;
    }

    const rings: OrbitRing[] = [
      {
        cxRatio: 0.5,
        cyRatio: 0.52,
        rxRatio: 0.44,
        ryRatio: 0.22,
        tilt: -0.18,
        color: 'rgba(0, 229, 255, 0.12)',
        dash: [6, 10],
      },
      {
        cxRatio: 0.48,
        cyRatio: 0.48,
        rxRatio: 0.34,
        ryRatio: 0.16,
        tilt: 0.24,
        color: 'rgba(52, 211, 153, 0.12)',
        dash: [4, 12],
      },
      {
        cxRatio: 0.52,
        cyRatio: 0.54,
        rxRatio: 0.23,
        ryRatio: 0.12,
        tilt: -0.08,
        color: 'rgba(0, 229, 255, 0.15)',
        dash: [],
      },
      {
        cxRatio: 0.5,
        cyRatio: 0.5,
        rxRatio: 0.56,
        ryRatio: 0.31,
        tilt: 0.11,
        color: 'rgba(16, 185, 129, 0.08)',
        dash: [2, 14],
      },
    ];

    const orbitItems: OrbitItem[] = [
      // Envelopes
      { ringIndex: 0, angle: 0.3, speed: 0.11, kind: 'envelope', size: 22, isCyan: true, bobPhase: 0, bobAmp: 4 },
      { ringIndex: 0, angle: 2.4, speed: 0.11, kind: 'envelope', size: 18, isCyan: false, bobPhase: 1.4, bobAmp: 3 },
      { ringIndex: 0, angle: 4.5, speed: 0.11, kind: 'envelope', size: 20, isCyan: true, bobPhase: 2.8, bobAmp: 4 },
      { ringIndex: 1, angle: 1.0, speed: -0.14, kind: 'envelope', size: 19, isCyan: false, bobPhase: 0.6, bobAmp: 3.5 },
      { ringIndex: 1, angle: 4.1, speed: -0.14, kind: 'envelope', size: 17, isCyan: true, bobPhase: 2.1, bobAmp: 3 },
      { ringIndex: 2, angle: 2.0, speed: 0.18, kind: 'envelope', size: 16, isCyan: true, bobPhase: 1.1, bobAmp: 2.5 },
      { ringIndex: 3, angle: 0.9, speed: 0.075, kind: 'envelope', size: 24, isCyan: false, bobPhase: 3.2, bobAmp: 5 },
      { ringIndex: 3, angle: 3.7, speed: 0.075, kind: 'envelope', size: 21, isCyan: true, bobPhase: 4.4, bobAmp: 4.5 },
      // @ symbols
      { ringIndex: 0, angle: 1.4, speed: 0.11, kind: 'at', size: 17, isCyan: false, bobPhase: 0.9, bobAmp: 3 },
      { ringIndex: 0, angle: 3.6, speed: 0.11, kind: 'at', size: 15, isCyan: true, bobPhase: 2.3, bobAmp: 3 },
      { ringIndex: 1, angle: 2.5, speed: -0.14, kind: 'at', size: 18, isCyan: true, bobPhase: 1.7, bobAmp: 3.5 },
      { ringIndex: 1, angle: 5.4, speed: -0.14, kind: 'at', size: 15, isCyan: false, bobPhase: 3.9, bobAmp: 2.5 },
      { ringIndex: 2, angle: 5.0, speed: 0.18, kind: 'at', size: 14, isCyan: false, bobPhase: 0.3, bobAmp: 2 },
      { ringIndex: 3, angle: 2.2, speed: 0.075, kind: 'at', size: 20, isCyan: true, bobPhase: 2.6, bobAmp: 4 },
      { ringIndex: 3, angle: 5.2, speed: 0.075, kind: 'at', size: 18, isCyan: false, bobPhase: 5.1, bobAmp: 4 },
      // Orbiting light nodes
      ...Array.from({ length: 14 }, (_, idx) => ({
        ringIndex: idx % rings.length,
        angle: (idx * Math.PI * 2) / 14 + 0.4,
        speed: (idx % 2 === 0 ? 1 : -1) * (0.09 + (idx % 4) * 0.03),
        kind: 'dot' as const,
        size: 2.2 + (idx % 3) * 1.1,
        isCyan: idx % 2 === 0,
        bobPhase: idx * 0.7,
        bobAmp: 2,
      })),
    ];

    let stars: StarParticle[] = [];

    const seedStars = () => {
      const count = Math.min(75, Math.max(32, Math.floor((width * height) / 22000)));
      stars = Array.from({ length: count }, (_, i) => {
        const angle = (i * 137.508 * Math.PI) / 180;
        const speed = 4 + (i % 5) * 2.2;
        return {
          x: ((i * 197.3) % 1000) / 1000 * width,
          y: ((i * 353.7) % 1000) / 1000 * height,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed * 0.65 - 2,
          r: 1 + (i % 3) * 0.85,
          alpha: 0.22 + (i % 5) * 0.1,
          phase: i * 0.9,
          isCyan: i % 3 !== 0,
        };
      });
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seedStars();
    };

    const getRingPoint = (ring: OrbitRing, angle: number) => {
      const cx = width * ring.cxRatio;
      const cy = height * ring.cyRatio;
      const minDim = Math.min(width, height * 1.35);
      const rx = Math.max(150, Math.min(width * 0.65, minDim * ring.rxRatio * 1.25));
      const ry = Math.max(90, Math.min(height * 0.55, height * ring.ryRatio * 1.25));
      const lx = Math.cos(angle) * rx;
      const ly = Math.sin(angle) * ry;
      const cosT = Math.cos(ring.tilt);
      const sinT = Math.sin(ring.tilt);
      return {
        x: cx + lx * cosT - ly * sinT,
        y: cy + lx * sinT + ly * cosT,
        depth: (Math.sin(angle) + 1) * 0.5, // 0 back .. 1 front
        cx,
        cy,
        rx,
        ry,
      };
    };

    const renderFrame = (timeSec: number, dtSec: number) => {
      // Base deep space navy
      const bgGrad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.45,
        30,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.8,
      );
      bgGrad.addColorStop(0, '#061926');
      bgGrad.addColorStop(0.5, '#040d18');
      bgGrad.addColorStop(1, '#020611');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Soft ambient nebulae
      const cyanGlow = ctx.createRadialGradient(
        width * 0.26,
        height * 0.3,
        0,
        width * 0.26,
        height * 0.3,
        Math.max(width, height) * 0.38,
      );
      cyanGlow.addColorStop(0, 'rgba(0, 229, 255, 0.11)');
      cyanGlow.addColorStop(1, 'rgba(0, 229, 255, 0)');
      ctx.fillStyle = cyanGlow;
      ctx.fillRect(0, 0, width, height);

      const greenGlow = ctx.createRadialGradient(
        width * 0.76,
        height * 0.68,
        0,
        width * 0.76,
        height * 0.68,
        Math.max(width, height) * 0.4,
      );
      greenGlow.addColorStop(0, 'rgba(16, 255, 160, 0.09)');
      greenGlow.addColorStop(1, 'rgba(16, 255, 160, 0)');
      ctx.fillStyle = greenGlow;
      ctx.fillRect(0, 0, width, height);

      // Ambient drifting light particles
      for (const s of stars) {
        if (!reducedMotion && dtSec > 0) {
          s.x += s.vx * dtSec;
          s.y += s.vy * dtSec;
          if (s.x < -10) s.x = width + 10;
          if (s.x > width + 10) s.x = -10;
          if (s.y < -10) s.y = height + 10;
          if (s.y > height + 10) s.y = -10;
        }
        const twinkle = 0.6 + 0.4 * Math.sin(timeSec * 1.6 + s.phase);
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fillStyle = s.isCyan
          ? `rgba(0, 229, 255, ${(s.alpha * twinkle).toFixed(3)})`
          : `rgba(52, 211, 153, ${(s.alpha * twinkle).toFixed(3)})`;
        ctx.fill();
      }

      // Draw orbital paths
      for (const ring of rings) {
        const sample = getRingPoint(ring, 0);
        ctx.save();
        ctx.translate(sample.cx, sample.cy);
        ctx.rotate(ring.tilt);
        ctx.setLineDash(ring.dash);
        ctx.strokeStyle = ring.color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(0, 0, sample.rx, sample.ry, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Subtle central hub aura
      const coreGrad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.51,
        2,
        width * 0.5,
        height * 0.51,
        130,
      );
      coreGrad.addColorStop(0, 'rgba(0, 229, 255, 0.16)');
      coreGrad.addColorStop(0.45, 'rgba(16, 185, 129, 0.06)');
      coreGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(width * 0.5, height * 0.51, 130, 0, Math.PI * 2);
      ctx.fill();

      // Update & draw orbiting items sorted by depth
      const rendered = orbitItems.map((item) => {
        const currentAngle = item.angle + timeSec * item.speed;
        const ring = rings[item.ringIndex];
        const pt = getRingPoint(ring, currentAngle);
        const bob = Math.sin(timeSec * 1.4 + item.bobPhase) * item.bobAmp;
        return { item, currentAngle, ring, x: pt.x, y: pt.y + bob, depth: pt.depth };
      });
      rendered.sort((a, b) => a.depth - b.depth);

      for (const entry of rendered) {
        const { item, currentAngle, ring, x, y, depth } = entry;
        const scale = 0.72 + depth * 0.44;
        const alpha = 0.28 + depth * 0.56;

        // Short light trail arc behind moving envelopes and dots
        if (item.kind !== 'at') {
          const dir = item.speed >= 0 ? -1 : 1;
          const steps = item.kind === 'envelope' ? 8 : 5;
          ctx.beginPath();
          for (let s = 0; s <= steps; s += 1) {
            const trailPt = getRingPoint(ring, currentAngle + dir * s * 0.045);
            if (s === 0) ctx.moveTo(trailPt.x, trailPt.y);
            else ctx.lineTo(trailPt.x, trailPt.y);
          }
          ctx.strokeStyle = item.isCyan
            ? `rgba(0, 229, 255, ${(alpha * 0.35).toFixed(3)})`
            : `rgba(52, 211, 153, ${(alpha * 0.35).toFixed(3)})`;
          ctx.lineWidth = item.kind === 'envelope' ? 1.6 : 1.1;
          ctx.stroke();
        }

        if (item.kind === 'dot') {
          const glow = ctx.createRadialGradient(x, y, 0, x, y, item.size * 4 * scale);
          glow.addColorStop(
            0,
            item.isCyan
              ? `rgba(120, 245, 255, ${alpha.toFixed(3)})`
              : `rgba(110, 255, 195, ${alpha.toFixed(3)})`,
          );
          glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(x, y, item.size * 4 * scale, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = item.isCyan ? '#7ef9ff' : '#6effc3';
          ctx.globalAlpha = alpha;
          ctx.beginPath();
          ctx.arc(x, y, item.size * 0.75 * scale, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        } else if (item.kind === 'at') {
          const fontSize = Math.round(item.size * scale);
          ctx.save();
          ctx.font = `600 ${fontSize}px "IBM Plex Mono", monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.shadowColor = item.isCyan ? 'rgba(0, 229, 255, 0.75)' : 'rgba(52, 211, 153, 0.75)';
          ctx.shadowBlur = 10;
          ctx.fillStyle = item.isCyan
            ? `rgba(103, 232, 249, ${alpha.toFixed(3)})`
            : `rgba(110, 231, 183, ${alpha.toFixed(3)})`;
          ctx.fillText('@', x, y);
          ctx.restore();
        } else {
          const w = item.size * 1.35 * scale;
          const h = item.size * 0.9 * scale;
          const tilt = Math.sin(timeSec * 0.9 + item.bobPhase) * 0.14;
          ctx.save();
          ctx.shadowColor = item.isCyan ? 'rgba(0, 229, 255, 0.65)' : 'rgba(52, 211, 153, 0.65)';
          ctx.shadowBlur = 12;
          drawEnvelope(
            ctx,
            x,
            y,
            w,
            h,
            tilt,
            item.isCyan ? 'rgba(103, 232, 249, 0.92)' : 'rgba(110, 231, 183, 0.92)',
            item.isCyan ? 'rgba(6, 78, 107, 0.55)' : 'rgba(6, 78, 59, 0.55)',
            alpha,
          );
          ctx.restore();
        }
      }
    };

    resize();

    let rafId = 0;
    let cancelled = false;
    let lastNow = performance.now();
    let elapsedSec = 4.2;

    const startOrDrawStatic = () => {
      window.cancelAnimationFrame(rafId);
      if (reducedMotion) {
        renderFrame(elapsedSec, 0);
        return;
      }
      lastNow = performance.now();
      const loop = (now: number) => {
        if (cancelled) return;
        const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
        lastNow = now;
        elapsedSec += dt;
        renderFrame(elapsedSec, dt);
        rafId = window.requestAnimationFrame(loop);
      };
      rafId = window.requestAnimationFrame(loop);
    };

    const handleResize = () => {
      resize();
      if (reducedMotion) {
        renderFrame(elapsedSec, 0);
      }
    };

    const handleMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      startOrDrawStatic();
    };

    window.addEventListener('resize', handleResize);
    motionQuery.addEventListener('change', handleMotionChange);
    startOrDrawStatic();

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      motionQuery.removeEventListener('change', handleMotionChange);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 h-full w-full"
    />
  );
}

function PostalCircuitsCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionQuery.matches;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    interface Point {
      x: number;
      y: number;
    }

    interface TracePath {
      points: Point[];
      segLengths: number[];
      totalLength: number;
      isViolet: boolean;
      width: number;
    }

    interface CircuitNode {
      x: number;
      y: number;
      radius: number;
      isHub: boolean;
      isViolet: boolean;
      phase: number;
    }

    interface Pulse {
      pathIndex: number;
      progress: number;
      speed: number;
      tailLength: number;
      direction: 1 | -1;
      isViolet: boolean;
      isPacket: boolean;
    }

    let paths: TracePath[] = [];
    let nodes: CircuitNode[] = [];
    let pulses: Pulse[] = [];

    const buildCircuit = () => {
      paths = [];
      nodes = [];
      pulses = [];

      const step = Math.max(58, Math.min(86, Math.round(Math.min(width, height) / 11)));
      const cols = Math.ceil(width / step) + 2;
      const rows = Math.ceil(height / step) + 2;

      // Deterministic pseudo-random helper so resize stays visually balanced
      let seed = 4219;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return seed / 4294967296;
      };

      const addPath = (pts: Point[], isViolet: boolean, lineWidth = 1.2) => {
        if (pts.length < 2) return;
        const segLengths: number[] = [];
        let totalLength = 0;
        for (let i = 1; i < pts.length; i += 1) {
          const dx = pts[i].x - pts[i - 1].x;
          const dy = pts[i].y - pts[i - 1].y;
          const len = Math.hypot(dx, dy);
          segLengths.push(len);
          totalLength += len;
        }
        if (totalLength < step) return;
        paths.push({ points: pts, segLengths, totalLength, isViolet, width: lineWidth });

        const start = pts[0];
        const end = pts[pts.length - 1];
        nodes.push({
          x: start.x,
          y: start.y,
          radius: rand() > 0.62 ? 5.2 : 3.2,
          isHub: rand() > 0.68,
          isViolet,
          phase: rand() * Math.PI * 2,
        });
        nodes.push({
          x: end.x,
          y: end.y,
          radius: rand() > 0.62 ? 5.2 : 3.2,
          isHub: rand() > 0.68,
          isViolet,
          phase: rand() * Math.PI * 2,
        });
      };

      // Horizontal routed postal buses with 45-degree jogs
      const traceCount = Math.min(34, Math.max(18, Math.floor((cols + rows) * 1.15)));
      for (let i = 0; i < traceCount; i += 1) {
        const horizontal = i % 3 !== 0;
        const isViolet = i % 2 === 1;
        const pts: Point[] = [];

        if (horizontal) {
          let c = Math.floor(rand() * 2) - 1;
          let r = Math.max(1, Math.min(rows - 2, Math.floor(((i + 0.5) / traceCount) * rows) + Math.floor((rand() - 0.5) * 2)));
          pts.push({ x: c * step, y: r * step });

          while (c < cols) {
            const run = 2 + Math.floor(rand() * 4);
            c += run;
            pts.push({ x: c * step, y: r * step });

            if (c < cols - 1 && rand() > 0.35) {
              const dir = rand() > 0.5 ? 1 : -1;
              const nextR = Math.max(1, Math.min(rows - 2, r + dir));
              if (nextR !== r) {
                // 45-degree PCB bend
                c += 1;
                r = nextR;
                pts.push({ x: c * step, y: r * step });
                if (rand() > 0.55) {
                  nodes.push({
                    x: c * step,
                    y: r * step,
                    radius: 2.6,
                    isHub: false,
                    isViolet,
                    phase: rand() * Math.PI * 2,
                  });
                }
              }
            }
          }
        } else {
          let r = -1;
          let c = Math.max(1, Math.min(cols - 2, Math.floor(rand() * (cols - 2)) + 1));
          pts.push({ x: c * step, y: r * step });

          while (r < rows) {
            const run = 2 + Math.floor(rand() * 3);
            r += run;
            pts.push({ x: c * step, y: r * step });

            if (r < rows - 1 && rand() > 0.38) {
              const dir = rand() > 0.5 ? 1 : -1;
              const nextC = Math.max(1, Math.min(cols - 2, c + dir));
              if (nextC !== c) {
                r += 1;
                c = nextC;
                pts.push({ x: c * step, y: r * step });
              }
            }
          }
        }

        addPath(pts, isViolet, i % 5 === 0 ? 1.65 : 1.1);
      }

      // Luminous pulses representing digital deliveries traversing routes
      for (let i = 0; i < paths.length; i += 1) {
        const path = paths[i];
        const pulsesOnPath = i % 3 === 0 ? 2 : 1;
        for (let p = 0; p < pulsesOnPath; p += 1) {
          pulses.push({
            pathIndex: i,
            progress: (p * 0.5 + rand() * 0.5) % 1,
            speed: (0.065 + rand() * 0.085) * (900 / Math.max(500, path.totalLength)),
            tailLength: 0.07 + rand() * 0.08,
            direction: (i + p) % 2 === 0 ? 1 : -1,
            isViolet: path.isViolet,
            isPacket: p === 0 && i % 4 === 0,
          });
        }
      }
    };

    const samplePointOnPath = (path: TracePath, tRaw: number): Point => {
      const t = Math.max(0, Math.min(1, tRaw));
      let dist = t * path.totalLength;
      for (let i = 0; i < path.segLengths.length; i += 1) {
        const seg = path.segLengths[i];
        if (dist <= seg || i === path.segLengths.length - 1) {
          const ratio = seg > 0 ? dist / seg : 0;
          const a = path.points[i];
          const b = path.points[i + 1];
          return {
            x: a.x + (b.x - a.x) * ratio,
            y: a.y + (b.y - a.y) * ratio,
          };
        }
        dist -= seg;
      }
      return path.points[path.points.length - 1];
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      buildCircuit();
    };

    const renderFrame = (timeSec: number, dtSec: number) => {
      // Deep obsidian-indigo base
      const bgGrad = ctx.createLinearGradient(0, 0, width, height);
      bgGrad.addColorStop(0, '#040615');
      bgGrad.addColorStop(0.5, '#06071b');
      bgGrad.addColorStop(1, '#040a16');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Subtle violet & cyan corner glows
      const violetGlow = ctx.createRadialGradient(
        width * 0.78,
        height * 0.25,
        0,
        width * 0.78,
        height * 0.25,
        Math.max(width, height) * 0.42,
      );
      violetGlow.addColorStop(0, 'rgba(139, 92, 246, 0.14)');
      violetGlow.addColorStop(1, 'rgba(139, 92, 246, 0)');
      ctx.fillStyle = violetGlow;
      ctx.fillRect(0, 0, width, height);

      const cyanGlow = ctx.createRadialGradient(
        width * 0.22,
        height * 0.72,
        0,
        width * 0.22,
        height * 0.72,
        Math.max(width, height) * 0.42,
      );
      cyanGlow.addColorStop(0, 'rgba(6, 182, 212, 0.12)');
      cyanGlow.addColorStop(1, 'rgba(6, 182, 212, 0)');
      ctx.fillStyle = cyanGlow;
      ctx.fillRect(0, 0, width, height);

      // Base circuit traces
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const path of paths) {
        ctx.beginPath();
        ctx.moveTo(path.points[0].x, path.points[0].y);
        for (let i = 1; i < path.points.length; i += 1) {
          ctx.lineTo(path.points[i].x, path.points[i].y);
        }
        ctx.strokeStyle = path.isViolet
          ? 'rgba(167, 139, 250, 0.14)'
          : 'rgba(34, 211, 238, 0.14)';
        ctx.lineWidth = path.width;
        ctx.stroke();
      }

      // Nodes & postal hub pads
      for (const node of nodes) {
        const pulseGlow = 0.55 + 0.45 * Math.sin(timeSec * 1.8 + node.phase);
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius, 0, Math.PI * 2);
        ctx.fillStyle = '#050817';
        ctx.fill();
        ctx.strokeStyle = node.isViolet
          ? `rgba(192, 132, 252, ${(0.28 + 0.24 * pulseGlow).toFixed(3)})`
          : `rgba(56, 189, 248, ${(0.28 + 0.24 * pulseGlow).toFixed(3)})`;
        ctx.lineWidth = node.isHub ? 1.5 : 1;
        ctx.stroke();

        if (node.isHub) {
          ctx.beginPath();
          ctx.arc(node.x, node.y, node.radius * 0.38, 0, Math.PI * 2);
          ctx.fillStyle = node.isViolet
            ? `rgba(216, 180, 254, ${(0.45 + 0.35 * pulseGlow).toFixed(3)})`
            : `rgba(103, 232, 249, ${(0.45 + 0.35 * pulseGlow).toFixed(3)})`;
          ctx.fill();
        }
      }

      // Traveling luminous pulses
      for (const pulse of pulses) {
        const path = paths[pulse.pathIndex];
        if (!path) continue;
        if (!reducedMotion && dtSec > 0) {
          pulse.progress += pulse.speed * pulse.direction * dtSec;
          if (pulse.progress > 1) pulse.progress -= 1;
          if (pulse.progress < 0) pulse.progress += 1;
        }

        const segments = 10;
        for (let s = 0; s < segments; s += 1) {
          const frac0 = s / segments;
          const frac1 = (s + 1) / segments;
          const t0 = pulse.progress - pulse.direction * pulse.tailLength * frac0;
          const t1 = pulse.progress - pulse.direction * pulse.tailLength * frac1;
          if (t0 < 0 || t0 > 1 || t1 < 0 || t1 > 1) continue;

          const p0 = samplePointOnPath(path, t0);
          const p1 = samplePointOnPath(path, t1);
          const segAlpha = (1 - frac0) * 0.72;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.strokeStyle = pulse.isViolet
            ? `rgba(196, 131, 255, ${segAlpha.toFixed(3)})`
            : `rgba(34, 240, 255, ${segAlpha.toFixed(3)})`;
          ctx.lineWidth = (1 - frac0 * 0.55) * 2.4;
          ctx.stroke();
        }

        const head = samplePointOnPath(path, pulse.progress);
        const haloRadius = pulse.isPacket ? 16 : 11;
        const halo = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, haloRadius);
        halo.addColorStop(
          0,
          pulse.isViolet ? 'rgba(216, 180, 254, 0.85)' : 'rgba(125, 249, 255, 0.85)',
        );
        halo.addColorStop(
          0.4,
          pulse.isViolet ? 'rgba(139, 92, 246, 0.32)' : 'rgba(6, 182, 212, 0.32)',
        );
        halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(head.x, head.y, haloRadius, 0, Math.PI * 2);
        ctx.fill();

        if (pulse.isPacket) {
          drawEnvelope(
            ctx,
            head.x,
            head.y,
            13,
            9,
            0,
            pulse.isViolet ? '#e9d5ff' : '#a5f3fc',
            pulse.isViolet ? 'rgba(88, 28, 135, 0.78)' : 'rgba(8, 51, 68, 0.78)',
            0.9,
          );
        } else {
          ctx.beginPath();
          ctx.arc(head.x, head.y, 2.3, 0, Math.PI * 2);
          ctx.fillStyle = pulse.isViolet ? '#f3e8ff' : '#e0f2fe';
          ctx.fill();
        }
      }
    };

    resize();

    let rafId = 0;
    let cancelled = false;
    let lastNow = performance.now();
    let elapsedSec = 2.5;

    const startOrDrawStatic = () => {
      window.cancelAnimationFrame(rafId);
      if (reducedMotion) {
        renderFrame(elapsedSec, 0);
        return;
      }
      lastNow = performance.now();
      const loop = (now: number) => {
        if (cancelled) return;
        const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
        lastNow = now;
        elapsedSec += dt;
        renderFrame(elapsedSec, dt);
        rafId = window.requestAnimationFrame(loop);
      };
      rafId = window.requestAnimationFrame(loop);
    };

    const handleResize = () => {
      resize();
      if (reducedMotion) {
        renderFrame(elapsedSec, 0);
      }
    };

    const handleMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      startOrDrawStatic();
    };

    window.addEventListener('resize', handleResize);
    motionQuery.addEventListener('change', handleMotionChange);
    startOrDrawStatic();

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      motionQuery.removeEventListener('change', handleMotionChange);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 h-full w-full"
    />
  );
}

function TurquoiseWavesCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionQuery.matches;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    interface RisingParticle {
      x: number;
      y: number;
      vy: number;
      driftAmp: number;
      driftSpeed: number;
      phase: number;
      size: number;
      alpha: number;
      isBlue: boolean;
    }

    let particles: RisingParticle[] = [];

    const seedParticles = () => {
      const count = Math.min(68, Math.max(28, Math.floor((width * height) / 24000)));
      particles = Array.from({ length: count }, (_, i) => ({
        x: ((i * 211.7) % 1000) / 1000 * width,
        y: ((i * 389.3) % 1000) / 1000 * height,
        vy: 14 + (i % 6) * 5.5,
        driftAmp: 10 + (i % 4) * 6,
        driftSpeed: 0.6 + (i % 5) * 0.2,
        phase: i * 1.13,
        size: 1.2 + (i % 3) * 0.9,
        alpha: 0.25 + (i % 4) * 0.13,
        isBlue: i % 3 === 0,
      }));
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seedParticles();
    };

    const renderFrame = (timeSec: number, dtSec: number) => {
      const horizonY = height * 0.48;

      // Sky & deep ocean gradient
      const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
      bgGrad.addColorStop(0, '#020814');
      bgGrad.addColorStop(0.42, '#04182a');
      bgGrad.addColorStop(0.5, '#06263a');
      bgGrad.addColorStop(1, '#020a14');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Horizon turquoise glow band
      const horizonGlow = ctx.createRadialGradient(
        width * 0.5,
        horizonY,
        10,
        width * 0.5,
        horizonY,
        width * 0.62,
      );
      horizonGlow.addColorStop(0, 'rgba(20, 241, 217, 0.22)');
      horizonGlow.addColorStop(0.45, 'rgba(14, 165, 233, 0.11)');
      horizonGlow.addColorStop(1, 'rgba(2, 10, 20, 0)');
      ctx.fillStyle = horizonGlow;
      ctx.fillRect(0, 0, width, height);

      // Perspective neon wireframe grid below horizon
      const gridBottom = height + 4;
      const gridHeight = gridBottom - horizonY;
      const vanishX = width * 0.5;

      // Horizontal receding rows with smooth scroll
      const rowCount = 16;
      const scrollOffset = (timeSec * 0.35) % 1;
      for (let i = 0; i < rowCount; i += 1) {
        const linear = (i + scrollOffset) / rowCount;
        const depth = linear * linear * linear; // perspective foreshortening
        const y = horizonY + depth * gridHeight;
        const alpha = 0.05 + linear * 0.24;

        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.strokeStyle = `rgba(20, 241, 217, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 0.7 + linear * 0.7;
        ctx.stroke();
      }

      // Vertical converging perspective lines
      const colSpan = 20;
      const spread = width * 1.45;
      for (let c = -colSpan / 2; c <= colSpan / 2; c += 1) {
        const norm = c / (colSpan / 2);
        const topX = vanishX + norm * (width * 0.09);
        const botX = vanishX + norm * spread;
        const centerFade = 1 - Math.abs(norm) * 0.55;

        const lineGrad = ctx.createLinearGradient(topX, horizonY, botX, gridBottom);
        lineGrad.addColorStop(0, `rgba(20, 241, 217, ${(0.04 * centerFade).toFixed(3)})`);
        lineGrad.addColorStop(0.5, `rgba(14, 165, 233, ${(0.18 * centerFade).toFixed(3)})`);
        lineGrad.addColorStop(1, `rgba(59, 130, 246, ${(0.24 * centerFade).toFixed(3)})`);

        ctx.beginPath();
        ctx.moveTo(topX, horizonY);
        ctx.lineTo(botX, gridBottom);
        ctx.strokeStyle = lineGrad;
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Layered harmonic digital waves across horizon / mid-ground
      const waveConfigs = [
        { baseY: horizonY - 10, amp: 24, freq: 0.0052, speed: 0.9, color: 'rgba(59, 130, 246, 0.36)', fill: 'rgba(37, 99, 235, 0.06)', width: 1.4 },
        { baseY: horizonY + 8, amp: 30, freq: 0.0044, speed: -1.15, color: 'rgba(14, 165, 233, 0.52)', fill: 'rgba(14, 165, 233, 0.07)', width: 1.8 },
        { baseY: horizonY + 28, amp: 22, freq: 0.0068, speed: 1.45, color: 'rgba(20, 241, 217, 0.68)', fill: 'rgba(20, 241, 217, 0.06)', width: 2.1 },
        { baseY: horizonY + 56, amp: 16, freq: 0.0082, speed: -0.8, color: 'rgba(45, 212, 191, 0.38)', fill: 'rgba(20, 241, 217, 0.03)', width: 1.2 },
      ];

      const sampleStep = Math.max(10, Math.round(width / 110));
      for (let wIdx = 0; wIdx < waveConfigs.length; wIdx += 1) {
        const w = waveConfigs[wIdx];
        ctx.save();
        ctx.beginPath();
        for (let x = 0; x <= width + sampleStep; x += sampleStep) {
          const y =
            w.baseY +
            Math.sin(x * w.freq + timeSec * w.speed + wIdx * 1.4) * w.amp +
            Math.cos(x * w.freq * 1.9 - timeSec * w.speed * 0.65) * (w.amp * 0.35);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.shadowColor = w.color;
        ctx.shadowBlur = wIdx === 2 ? 14 : 8;
        ctx.strokeStyle = w.color;
        ctx.lineWidth = w.width;
        ctx.stroke();

        // Soft translucent ribbon below wave crest
        ctx.shadowBlur = 0;
        ctx.lineTo(width + sampleStep, height);
        ctx.lineTo(0, height);
        ctx.closePath();
        ctx.fillStyle = w.fill;
        ctx.fill();
        ctx.restore();
      }

      // Ascending luminous particles
      for (const p of particles) {
        if (!reducedMotion && dtSec > 0) {
          p.y -= p.vy * dtSec;
          if (p.y < -12) {
            p.y = height + 12;
          }
        }
        const x = p.x + Math.sin(timeSec * p.driftSpeed + p.phase) * p.driftAmp;
        const heightFade = Math.min(1, p.y / (height * 0.25)) * Math.min(1, (height - p.y + 40) / (height * 0.25));
        const twinkle = 0.65 + 0.35 * Math.sin(timeSec * 2.2 + p.phase);
        const alpha = Math.max(0, p.alpha * heightFade * twinkle);

        const glow = ctx.createRadialGradient(x, p.y, 0, x, p.y, p.size * 4.2);
        glow.addColorStop(
          0,
          p.isBlue
            ? `rgba(96, 165, 250, ${alpha.toFixed(3)})`
            : `rgba(45, 255, 232, ${alpha.toFixed(3)})`,
        );
        glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(x, p.y, p.size * 4.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.arc(x, p.y, p.size * 0.7, 0, Math.PI * 2);
        ctx.fillStyle = p.isBlue
          ? `rgba(191, 219, 254, ${Math.min(1, alpha * 1.4).toFixed(3)})`
          : `rgba(204, 251, 241, ${Math.min(1, alpha * 1.4).toFixed(3)})`;
        ctx.fill();
      }
    };

    resize();

    let rafId = 0;
    let cancelled = false;
    let lastNow = performance.now();
    let elapsedSec = 1.8;

    const startOrDrawStatic = () => {
      window.cancelAnimationFrame(rafId);
      if (reducedMotion) {
        renderFrame(elapsedSec, 0);
        return;
      }
      lastNow = performance.now();
      const loop = (now: number) => {
        if (cancelled) return;
        const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
        lastNow = now;
        elapsedSec += dt;
        renderFrame(elapsedSec, dt);
        rafId = window.requestAnimationFrame(loop);
      };
      rafId = window.requestAnimationFrame(loop);
    };

    const handleResize = () => {
      resize();
      if (reducedMotion) {
        renderFrame(elapsedSec, 0);
      }
    };

    const handleMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      startOrDrawStatic();
    };

    window.addEventListener('resize', handleResize);
    motionQuery.addEventListener('change', handleMotionChange);
    startOrDrawStatic();

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      motionQuery.removeEventListener('change', handleMotionChange);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 h-full w-full"
    />
  );
}

interface BackgroundBackdropProps {
  theme: BackgroundThemeId;
}

export function BackgroundBackdrop({ theme }: BackgroundBackdropProps) {
  if (theme === 'orbit') {
    return <OrbitMailCanvas key="orbit" />;
  }
  if (theme === 'circuits') {
    return <PostalCircuitsCanvas key="circuits" />;
  }
  if (theme === 'waves') {
    return <TurquoiseWavesCanvas key="waves" />;
  }
  return <MatrixBackdrop key="matrix" />;
}
