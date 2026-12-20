import React, { useEffect, useRef } from 'react';

interface Dot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  baseAlpha: number;
  phase: number;
  speed: number;
  color: string;
}

const DOT_PALETTE = ['#1d4ed8', '#2563eb', '#1e40af', '#3b82f6'];

/**
 * Animated deep-blue glowing square/dot particles drifting behind the smoky glass UI.
 * Respects `prefers-reduced-motion` by rendering a crisp static field.
 */
export function BlueDotField() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let rafId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const count = Math.min(110, Math.max(65, Math.floor((width * height) / 19000)));
    const dots: Dot[] = Array.from({ length: count }, (_, idx) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.34,
      vy: (Math.random() - 0.5) * 0.34 - 0.08,
      size: Math.random() < 0.25 ? 3.2 : Math.random() < 0.65 ? 2.2 : 1.5,
      baseAlpha: 0.28 + Math.random() * 0.58,
      phase: Math.random() * Math.PI * 2,
      speed: 0.012 + Math.random() * 0.02,
      color: DOT_PALETTE[idx % DOT_PALETTE.length],
    }));

    const drawFrame = () => {
      ctx.clearRect(0, 0, width, height);

      // Subtle architectural micro-dot matrix
      ctx.fillStyle = 'rgba(37, 99, 235, 0.06)';
      const step = 48;
      for (let gx = 24; gx < width; gx += step) {
        for (let gy = 24; gy < height; gy += step) {
          ctx.fillRect(gx, gy, 1.5, 1.5);
        }
      }

      // Faint deep-blue links between close floating dots
      const maxDist = 130;
      for (let i = 0; i < dots.length; i++) {
        const a = dots[i];
        for (let j = i + 1; j < dots.length; j++) {
          const b = dots[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < maxDist * maxDist) {
            const dist = Math.sqrt(distSq);
            const alpha = (1 - dist / maxDist) * 0.14;
            ctx.strokeStyle = `rgba(37, 99, 235, ${alpha.toFixed(3)})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }

      // Render glowing deep-blue particles
      for (const d of dots) {
        if (!reducedMotion) {
          d.x += d.vx;
          d.y += d.vy;
          d.phase += d.speed;
          if (d.x < -12) d.x = width + 12;
          if (d.x > width + 12) d.x = -12;
          if (d.y < -12) d.y = height + 12;
          if (d.y > height + 12) d.y = -12;
        }

        const pulse = reducedMotion ? 1 : 0.72 + 0.28 * Math.sin(d.phase);
        const alpha = Math.min(1, d.baseAlpha * pulse);

        // Soft blue halo
        ctx.save();
        ctx.globalAlpha = alpha * 0.35;
        ctx.fillStyle = '#2563eb';
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.size * 3.1, 0, Math.PI * 2);
        ctx.fill();

        // Crisp core dot
        ctx.globalAlpha = alpha;
        ctx.fillStyle = d.color;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    drawFrame();

    return () => {
      window.removeEventListener('resize', resize);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0"
    />
  );
}
