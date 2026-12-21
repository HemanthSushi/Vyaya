import { useEffect, useMemo, useRef } from "react";

interface ParticlesProps {
  className?: string;
  quantity?: number;
  staticity?: number;
  ease?: number;
  size?: number;
  refresh?: boolean;
  color?: string;
  vx?: number;
  vy?: number;
}

interface Circle {
  x: number;
  y: number;
  translateX: number;
  translateY: number;
  size: number;
  alpha: number;
  targetAlpha: number;
  dx: number;
  dy: number;
  magnetism: number;
}

function hexToRgb(hex: string): [number, number, number] {
  let clean = hex.replace("#", "").trim();
  if (clean.length === 3) {
    clean = clean
      .split("")
      .map((c) => c + c)
      .join("");
  }
  const num = parseInt(clean, 16);
  if (Number.isNaN(num)) return [0, 0, 0];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function Particles({
  className = "",
  quantity = 80,
  staticity = 50,
  ease = 80,
  size = 0.35,
  refresh = false,
  color = "#000000",
  vx = 0,
  vy = 0,
}: ParticlesProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const circlesRef = useRef<Circle[]>([]);
  const mouseRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const sizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const rafRef = useRef<number | null>(null);
  const rgb = useMemo(() => hexToRgb(color), [color]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    const isTouchMobile = window.matchMedia(
      "(hover: none) and (pointer: coarse)"
    ).matches;
    const staticMode = prefersReducedMotion || isTouchMobile;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    ctxRef.current = canvas.getContext("2d");
    const rgbPrefix = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, `;

    const createCircle = (): Circle => {
      const { w, h } = sizeRef.current;
      return {
        x: Math.floor(Math.random() * w),
        y: Math.floor(Math.random() * h),
        translateX: 0,
        translateY: 0,
        size: Math.random() * 0.7 + size,
        alpha: 0,
        targetAlpha: Number((Math.random() * 0.4 + 0.15).toFixed(2)),
        dx: (Math.random() - 0.5) * 0.1,
        dy: (Math.random() - 0.5) * 0.1,
        magnetism: 0.1 + Math.random() * 3,
      };
    };

    const resizeCanvas = () => {
      sizeRef.current.w = container.offsetWidth;
      sizeRef.current.h = container.offsetHeight;
      canvas.width = sizeRef.current.w * dpr;
      canvas.height = sizeRef.current.h * dpr;
      canvas.style.width = `${sizeRef.current.w}px`;
      canvas.style.height = `${sizeRef.current.h}px`;
      ctxRef.current?.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const initParticles = () => {
      circlesRef.current = [];
      for (let i = 0; i < quantity; i++) {
        circlesRef.current.push(createCircle());
      }
    };

    const drawCircle = (circle: Circle, update = false) => {
      const ctx = ctxRef.current;
      if (!ctx) return;
      ctx.save();
      ctx.translate(circle.translateX, circle.translateY);
      ctx.beginPath();
      ctx.arc(circle.x, circle.y, circle.size, 0, 2 * Math.PI);
      ctx.fillStyle = `${rgbPrefix}${circle.alpha})`;
      ctx.fill();
      ctx.restore();
      if (!update) circlesRef.current.push(circle);
    };

    const remapValue = (
      value: number,
      start1: number,
      end1: number,
      start2: number,
      end2: number
    ): number => {
      const mapped =
        ((value - start1) * (end2 - start2)) / (end1 - start1) + start2;
      return mapped > 0 ? mapped : 0;
    };

    const animate = () => {
      if (document.hidden) {
        rafRef.current = null;
        return;
      }
      const ctx = ctxRef.current;
      const { w, h } = sizeRef.current;
      if (ctx) {
        ctx.clearRect(0, 0, w, h);
        for (let i = 0; i < circlesRef.current.length; i++) {
          const circle = circlesRef.current[i];
          const closestEdge = Math.min(
            circle.x + circle.translateX - circle.size,
            w - circle.x - circle.translateX - circle.size,
            circle.y + circle.translateY - circle.size,
            h - circle.y - circle.translateY - circle.size
          );
          const edgeFactor = remapValue(closestEdge, 0, 20, 0, 1);

          if (edgeFactor > 1) {
            circle.alpha = Math.min(circle.targetAlpha, circle.alpha + 0.02);
          } else {
            circle.alpha = circle.targetAlpha * edgeFactor;
          }

          circle.x += circle.dx + vx;
          circle.y += circle.dy + vy;
          circle.translateX +=
            (mouseRef.current.x / (staticity / circle.magnetism) -
              circle.translateX) /
            ease;
          circle.translateY +=
            (mouseRef.current.y / (staticity / circle.magnetism) -
              circle.translateY) /
            ease;

          if (
            circle.x < -circle.size ||
            circle.x > w + circle.size ||
            circle.y < -circle.size ||
            circle.y > h + circle.size
          ) {
            const replacement = createCircle();
            circlesRef.current[i] = replacement;
            drawCircle(replacement, true);
          } else {
            drawCircle(circle, true);
          }
        }
      }
      rafRef.current = window.requestAnimationFrame(animate);
    };

    const onVisibilityChange = () => {
      if (!document.hidden && !staticMode && rafRef.current === null) {
        rafRef.current = window.requestAnimationFrame(animate);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left - sizeRef.current.w / 2;
      const y = e.clientY - rect.top - sizeRef.current.h / 2;
      const inside =
        x < sizeRef.current.w / 2 &&
        x > -sizeRef.current.w / 2 &&
        y < sizeRef.current.h / 2 &&
        y > -sizeRef.current.h / 2;
      if (inside) {
        mouseRef.current = { x, y };
      }
    };

    const drawStatic = () => {
      circlesRef.current.forEach((circle) => {
        circle.alpha = circle.targetAlpha;
        drawCircle(circle, true);
      });
    };

    const handleResize = () => {
      resizeCanvas();
      initParticles();
      if (staticMode) {
        drawStatic();
      }
    };

    resizeCanvas();
    initParticles();
    if (staticMode) {
      drawStatic();
    } else {
      rafRef.current = window.requestAnimationFrame(animate);
      window.addEventListener("pointermove", onPointerMove, { passive: true });
      document.addEventListener("visibilitychange", onVisibilityChange);
    }

    window.addEventListener("resize", handleResize);

    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
      window.removeEventListener("resize", handleResize);
      if (!staticMode) {
        window.removeEventListener("pointermove", onPointerMove);
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
    };
  }, [ease, quantity, refresh, rgb, size, staticity, vx, vy]);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={`pointer-events-none ${className}`}
    >
      <canvas ref={canvasRef} className="size-full" />
    </div>
  );
}
