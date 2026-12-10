"use client";

import { useEffect, useRef } from "react";
import type { SeasonalThemeKey } from "@/lib/seasonal-themes";
import { ThemeParade } from "./theme-parade";

/**
 * ANIMACIONES de las fechas especiales: un solo <canvas> a pantalla completa,
 * encima de la página pero sin tapar el clic (pointer-events: none) y debajo
 * del encabezado.
 *
 * Se carga recién cuando hay un tema (next/dynamic en seasonal-theme.tsx) y
 * no se monta con "reducir movimiento" ni con las animaciones pausadas.
 *
 * Cuidado con el rendimiento (el inicio tiene que seguir rápido en el celular):
 *   - la mitad de partículas en el celular;
 *   - el navegador frena requestAnimationFrame con la pestaña oculta, y al
 *     volver el salto de tiempo se recorta (dt ≤ 50 ms);
 *   - formas simples (sin sombras del canvas, que son caras).
 */

type Kind =
  | "snow"
  | "petal"
  | "heart"
  | "confetti"
  | "ember"
  | "balloon"
  | "sparkle"
  | "egg"
  | "leaf"
  | "flower"
  | "streak";
type Dir = "down" | "up" | "still";

type Spec = {
  kind: Kind;
  /** Cantidad en PC (en el celular, la mitad). */
  count: number;
  colors: string[];
  /** Tamaño en px [mín, máx]. */
  size: [number, number];
  /** Velocidad en px por segundo [mín, máx]. */
  speed: [number, number];
  dir?: Dir;
};

type Config = { specs: Spec[]; fireworks?: boolean };

const DEFAULT_DIR: Record<Kind, Dir> = {
  snow: "down",
  petal: "down",
  heart: "down",
  confetti: "down",
  ember: "up",
  balloon: "up",
  sparkle: "still",
  egg: "down",
  leaf: "down",
  flower: "down",
  streak: "down",
};

const GOLD = ["#f5d37a", "#d4af37", "#fff3c4"];

const CONFIG: Record<SeasonalThemeKey, Config> = {
  navidad: {
    specs: [{ kind: "snow", count: 100, colors: ["#ffffff"], size: [3, 10], speed: [25, 70] }],
  },
  "ano-nuevo": {
    fireworks: true,
    specs: [
      { kind: "sparkle", count: 28, colors: GOLD, size: [3, 8], speed: [0, 0] },
      { kind: "confetti", count: 18, colors: [...GOLD, "#e5e7eb"], size: [5, 9], speed: [30, 60] },
    ],
  },
  "black-friday": {
    specs: [
      { kind: "sparkle", count: 36, colors: GOLD, size: [3, 9], speed: [0, 0] },
      { kind: "confetti", count: 26, colors: GOLD, size: [5, 10], speed: [25, 50] },
    ],
  },
  cyber: {
    specs: [
      { kind: "streak", count: 40, colors: ["#22d3ee", "#e879f9", "#818cf8"], size: [2, 4], speed: [220, 420] },
      { kind: "sparkle", count: 18, colors: ["#22d3ee", "#e879f9"], size: [3, 7], speed: [0, 0] },
    ],
  },
  "hot-sale": {
    specs: [{ kind: "ember", count: 60, colors: ["#f97316", "#ef4444", "#facc15", "#fb923c"], size: [2, 5], speed: [40, 110] }],
  },
  "san-valentin": {
    specs: [
      { kind: "heart", count: 24, colors: ["#f43f5e", "#e11d48", "#fb7185", "#fda4af"], size: [8, 18], speed: [25, 55], dir: "up" },
    ],
  },
  "dia-de-la-madre": {
    specs: [
      { kind: "petal", count: 28, colors: ["#fb7185", "#f9a8d4", "#fda4af", "#f472b6"], size: [6, 11], speed: [25, 55] },
      { kind: "heart", count: 8, colors: ["#e11d48", "#f43f5e"], size: [7, 12], speed: [20, 40] },
    ],
  },
  primavera: {
    specs: [
      { kind: "petal", count: 22, colors: ["#f9a8d4", "#fbcfe8", "#f472b6"], size: [6, 10], speed: [25, 55] },
      { kind: "flower", count: 10, colors: ["#f9a8d4", "#c4b5fd", "#fde68a", "#ffffff"], size: [8, 12], speed: [25, 45] },
      { kind: "leaf", count: 8, colors: ["#86efac", "#4ade80"], size: [8, 12], speed: [30, 55] },
    ],
  },
  "dia-del-padre": {
    specs: [
      { kind: "confetti", count: 40, colors: ["#1e3a8a", "#3b82f6", "#93c5fd", "#d4af37"], size: [5, 9], speed: [40, 80] },
      { kind: "sparkle", count: 12, colors: ["#d4af37", "#3b82f6"], size: [4, 8], speed: [0, 0] },
    ],
  },
  "fiestas-patrias": {
    specs: [
      { kind: "confetti", count: 60, colors: ["#74acdf", "#ffffff", "#74acdf", "#f6b40e"], size: [5, 10], speed: [40, 85] },
    ],
  },
  "dia-del-amigo": {
    specs: [
      { kind: "confetti", count: 60, colors: ["#14b8a6", "#facc15", "#8b5cf6", "#f97316", "#ec4899"], size: [5, 10], speed: [40, 85] },
    ],
  },
  "dia-del-nino": {
    specs: [
      { kind: "balloon", count: 12, colors: ["#ef4444", "#facc15", "#22c55e", "#3b82f6", "#a855f7", "#f97316"], size: [16, 26], speed: [30, 60] },
      { kind: "confetti", count: 30, colors: ["#ef4444", "#facc15", "#22c55e", "#3b82f6", "#a855f7"], size: [5, 9], speed: [40, 80] },
    ],
  },
  pascuas: {
    specs: [
      { kind: "egg", count: 16, colors: ["#fde68a", "#f9a8d4", "#93c5fd", "#86efac", "#c4b5fd"], size: [9, 14], speed: [35, 70] },
      { kind: "confetti", count: 20, colors: ["#fde68a", "#f9a8d4", "#93c5fd", "#86efac"], size: [4, 8], speed: [30, 60] },
    ],
  },
  aniversario: {
    specs: [
      { kind: "confetti", count: 60, colors: ["#c92728", "#ffffff", "#2b2b2b", "#fca5a5"], size: [5, 10], speed: [40, 85] },
      { kind: "heart", count: 6, colors: ["#c92728"], size: [8, 12], speed: [25, 45] },
    ],
  },
};

type Particle = {
  spec: Spec;
  dir: Dir;
  x: number;
  y: number;
  size: number;
  speed: number;
  color: string;
  rot: number;
  spin: number;
  phase: number;
  sway: number;
  /** Tiempo de vida (destellos: ciclo de prender y apagar). */
  t: number;
  life: number;
  /** Variante de dibujo (copo redondo o con forma, etc.). */
  variant: number;
};

type Spark = { x: number; y: number; px: number; py: number; vx: number; vy: number; life: number; max: number; color: string };
type Rocket = { x: number; y: number; vy: number; targetY: number; color: string; trail: { x: number; y: number }[] };

const FIREWORK_COLORS = ["#eab308", "#ef4444", "#3b82f6", "#8b5cf6", "#10b981", "#ec4899", "#f97316"];

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];

export function ThemeMotion({
  themeKey,
  intensity = 1,
  parade = true,
}: {
  themeKey: SeasonalThemeKey;
  /** 1 = inicio; menos = más suave (catálogo: 0,4); más = festejo de la compra. */
  intensity?: number;
  /** El desfile de la fecha (Papá Noel, la avioneta con cartel…; theme-parade.tsx). */
  parade?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const config = CONFIG[themeKey];

    let w = 0;
    let h = 0;
    let particles: Particle[] = [];
    const sparks: Spark[] = [];
    const rockets: Rocket[] = [];
    let nextRocket = 0.5;

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const oldW = w;
      w = window.innerWidth;
      h = window.innerHeight;
      canvas!.width = Math.round(w * dpr);
      canvas!.height = Math.round(h * dpr);
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (oldW && oldW !== w) for (const p of particles) p.x *= w / oldW;
    }

    function spawn(spec: Spec, initial: boolean): Particle {
      const dir = spec.dir ?? DEFAULT_DIR[spec.kind];
      const size = rand(...spec.size);
      return {
        spec,
        dir,
        x: rand(0, w),
        y: initial || dir === "still" ? rand(0, h) : dir === "up" ? h + size * 3 : -size * 3,
        size,
        speed: rand(...spec.speed),
        color: pick(spec.colors),
        rot: rand(0, Math.PI * 2),
        spin: rand(-1.6, 1.6),
        phase: rand(0, Math.PI * 2),
        sway: rand(8, 34),
        t: initial && dir === "still" ? rand(0, 3) : 0,
        life: rand(1.8, 3.6),
        variant: Math.random(),
      };
    }

    function populate() {
      const factor = (w < 640 ? 0.5 : w < 1024 ? 0.75 : 1) * intensity;
      particles = config.specs.flatMap((spec) =>
        Array.from({ length: Math.round(spec.count * factor) }, () => spawn(spec, true)),
      );
    }

    resize();
    populate();

    let last = performance.now();
    let time = 0;
    let frame = 0;

    function tick(now: number) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      time += dt;
      ctx!.clearRect(0, 0, w, h);

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.t += dt;
        p.rot += p.spin * dt;
        if (p.dir === "still") {
          if (p.t > p.life) particles[i] = Object.assign(spawn(p.spec, false), { y: rand(0, h) });
        } else {
          const drift = Math.cos(time * 0.9 + p.phase) * p.sway * dt;
          p.x += p.spec.kind === "streak" ? 0 : drift;
          p.y += (p.dir === "up" ? -1 : 1) * p.speed * dt;
          if (p.x < -40) p.x = w + 40;
          else if (p.x > w + 40) p.x = -40;
          const out = p.dir === "up" ? p.y < -p.size * 6 : p.y > h + p.size * 6;
          if (out) particles[i] = spawn(p.spec, false);
        }
        draw(ctx!, particles[i], time);
      }

      if (config.fireworks) {
        nextRocket -= dt;
        if (nextRocket <= 0) {
          nextRocket = (w < 640 ? rand(1.2, 2.4) : rand(0.6, 1.5)) / Math.max(0.2, intensity);
          rockets.push({
            x: rand(w * 0.1, w * 0.9),
            y: h + 10,
            vy: -rand(h * 0.75, h * 1.05),
            targetY: rand(h * 0.12, h * 0.45),
            color: pick(FIREWORK_COLORS),
            trail: [],
          });
        }
        updateFireworks(ctx!, rockets, sparks, dt);
      }

      frame = requestAnimationFrame(tick);
    }

    frame = requestAnimationFrame(tick);
    const onResize = () => {
      const oldW = w;
      resize();
      // Cambio grande de ancho (girar el celular): se vuelve a repartir.
      if (Math.abs(oldW - w) > 200) populate();
    };
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", onResize);
    };
  }, [themeKey, intensity]);

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-hidden
        className="pointer-events-none fixed inset-0 z-[25] h-full w-full"
      />
      {parade && <ThemeParade themeKey={themeKey} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// Fuegos artificiales (Año Nuevo)
// ---------------------------------------------------------------------------

function updateFireworks(ctx: CanvasRenderingContext2D, rockets: Rocket[], sparks: Spark[], dt: number) {
  // Sin mezcla "lighter": sobre el banner claro los colores se lavaban.
  ctx.save();

  for (let i = rockets.length - 1; i >= 0; i--) {
    const r = rockets[i];
    r.trail.push({ x: r.x, y: r.y });
    if (r.trail.length > 10) r.trail.shift();
    r.y += r.vy * dt;
    r.x += Math.sin(r.y * 0.02) * 0.3;
    // Estela del cohete.
    ctx.lineCap = "round";
    for (let j = 1; j < r.trail.length; j++) {
      ctx.strokeStyle = `rgba(245, 190, 90, ${(j / r.trail.length) * 0.8})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(r.trail[j - 1].x, r.trail[j - 1].y);
      ctx.lineTo(r.trail[j].x, r.trail[j].y);
      ctx.stroke();
    }
    if (r.y <= r.targetY) {
      // Explota: chispas en círculo (máximo 700 en pantalla).
      const n = sparks.length > 500 ? 30 : Math.round(rand(50, 80));
      const power = rand(150, 260);
      for (let k = 0; k < n; k++) {
        const angle = (k / n) * Math.PI * 2 + rand(-0.05, 0.05);
        const speed = power * rand(0.55, 1);
        const max = rand(1.1, 1.9);
        sparks.push({
          x: r.x,
          y: r.y,
          px: r.x,
          py: r.y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: max,
          max,
          color: Math.random() < 0.2 ? "#f5d37a" : r.color,
        });
      }
      rockets.splice(i, 1);
    }
  }

  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    s.life -= dt;
    if (s.life <= 0) {
      sparks.splice(i, 1);
      continue;
    }
    const drag = Math.pow(0.97, dt * 60);
    s.px = s.x;
    s.py = s.y;
    s.vx *= drag;
    s.vy = s.vy * drag + 70 * dt;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    const a = Math.min(1, s.life / s.max + 0.1);
    ctx.globalAlpha = a;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(s.px - s.vx * 0.04, s.py - s.vy * 0.04);
    ctx.lineTo(s.x, s.y);
    ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Dibujo de cada partícula
// ---------------------------------------------------------------------------

function draw(ctx: CanvasRenderingContext2D, p: Particle, time: number) {
  ctx.save();
  ctx.translate(p.x, p.y);
  const s = p.size;

  switch (p.spec.kind) {
    case "snow": {
      // Copos visibles también sobre blanco: relleno blanco con un borde celeste suave.
      if (p.variant < 0.7 || s < 4.5) {
        ctx.globalAlpha = 0.95;
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = "rgba(120, 160, 200, 0.55)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(0, 0, s / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.rotate(p.rot);
        ctx.lineCap = "round";
        for (const [color, width] of [
          ["rgba(110, 150, 195, 0.55)", 3],
          ["#ffffff", 1.4],
        ] as const) {
          ctx.strokeStyle = color;
          ctx.lineWidth = width;
          ctx.beginPath();
          for (let k = 0; k < 6; k++) {
            const a = (k * Math.PI) / 3;
            const cx = Math.cos(a);
            const sy = Math.sin(a);
            ctx.moveTo(0, 0);
            ctx.lineTo(cx * s, sy * s);
            // Ramitas de cada brazo.
            const bx = cx * s * 0.55;
            const by = sy * s * 0.55;
            ctx.moveTo(bx, by);
            ctx.lineTo(bx + Math.cos(a + 0.7) * s * 0.3, by + Math.sin(a + 0.7) * s * 0.3);
            ctx.moveTo(bx, by);
            ctx.lineTo(bx + Math.cos(a - 0.7) * s * 0.3, by + Math.sin(a - 0.7) * s * 0.3);
          }
          ctx.stroke();
        }
      }
      break;
    }
    case "petal": {
      ctx.rotate(p.rot);
      ctx.scale(1, 0.45 + Math.abs(Math.cos(time * 2 + p.phase)) * 0.55);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.quadraticCurveTo(s * 0.9, -s * 0.2, 0, s);
      ctx.quadraticCurveTo(-s * 0.9, -s * 0.2, 0, -s);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.6)";
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.7);
      ctx.lineTo(0, s * 0.7);
      ctx.stroke();
      break;
    }
    case "heart": {
      ctx.rotate(Math.sin(time * 1.5 + p.phase) * 0.3);
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = p.color;
      heartPath(ctx, s);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.45)";
      ctx.beginPath();
      ctx.ellipse(-s * 0.25, -s * 0.15, s * 0.12, s * 0.2, -0.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "confetti": {
      ctx.rotate(p.rot);
      ctx.scale(1, Math.cos(time * 4 + p.phase));
      ctx.fillStyle = p.color;
      if (p.color === "#ffffff") {
        ctx.strokeStyle = "rgba(0,0,0,0.15)";
        ctx.lineWidth = 0.8;
        ctx.strokeRect(-s / 2, -s / 4, s, s / 2);
      }
      ctx.fillRect(-s / 2, -s / 4, s, s / 2);
      break;
    }
    case "ember": {
      const flicker = 0.55 + Math.sin(time * 9 + p.phase * 3) * 0.3;
      ctx.globalAlpha = Math.max(0.1, flicker * 0.35);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(0, 0, s * 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = Math.max(0.2, flicker);
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fff7cc";
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.35, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "balloon": {
      ctx.rotate(Math.sin(time * 1.2 + p.phase) * 0.12);
      // Hilo.
      ctx.strokeStyle = "rgba(80,80,80,0.6)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, s * 1.15);
      ctx.bezierCurveTo(s * 0.4, s * 1.8, -s * 0.4, s * 2.3, s * 0.1, s * 3);
      ctx.stroke();
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 0.85, s * 1.05, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-s * 0.15, s * 1.12);
      ctx.lineTo(s * 0.15, s * 1.12);
      ctx.lineTo(0, s * 0.98);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.5)";
      ctx.beginPath();
      ctx.ellipse(-s * 0.32, -s * 0.4, s * 0.16, s * 0.3, -0.4, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "sparkle": {
      const a = Math.sin((Math.PI * p.t) / p.life);
      if (a <= 0) break;
      ctx.rotate(p.rot * 0.3);
      ctx.globalAlpha = a * 0.3;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.9 * a, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = a;
      const r = s * a;
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.6);
      ctx.quadraticCurveTo(r * 0.15, -r * 0.15, r * 1.6, 0);
      ctx.quadraticCurveTo(r * 0.15, r * 0.15, 0, r * 1.6);
      ctx.quadraticCurveTo(-r * 0.15, r * 0.15, -r * 1.6, 0);
      ctx.quadraticCurveTo(-r * 0.15, -r * 0.15, 0, -r * 1.6);
      ctx.fill();
      break;
    }
    case "egg": {
      ctx.rotate(Math.sin(time * 1.3 + p.phase) * 0.6);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.bezierCurveTo(s * 0.75, -s, s * 0.85, s * 0.75, 0, s * 0.8);
      ctx.bezierCurveTo(-s * 0.85, s * 0.75, -s * 0.75, -s, 0, -s);
      ctx.fill();
      // Guarda en zigzag y puntitos.
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      const zy = -s * 0.1;
      ctx.moveTo(-s * 0.68, zy);
      for (let k = 0; k < 6; k++) ctx.lineTo(-s * 0.68 + (k + 1) * s * 0.227, zy + (k % 2 === 0 ? -s * 0.18 : 0));
      ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      for (const dx of [-0.3, 0, 0.3]) {
        ctx.beginPath();
        ctx.arc(dx * s, s * 0.35, s * 0.08, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "leaf": {
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.quadraticCurveTo(s * 0.7, 0, 0, s);
      ctx.quadraticCurveTo(-s * 0.7, 0, 0, -s);
      ctx.fill();
      ctx.strokeStyle = "rgba(22,101,52,0.5)";
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.8);
      ctx.lineTo(0, s);
      ctx.stroke();
      break;
    }
    case "flower": {
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      const r = s * 0.42;
      for (let k = 0; k < 5; k++) {
        const a = (k * Math.PI * 2) / 5;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r, Math.sin(a) * r, r * 0.95, 0, Math.PI * 2);
        ctx.fill();
      }
      if (p.color === "#ffffff") {
        ctx.strokeStyle = "rgba(0,0,0,0.12)";
        ctx.lineWidth = 0.6;
        ctx.stroke();
      }
      ctx.fillStyle = "#facc15";
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.6, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "streak": {
      // "Lluvia" de neón: una línea que se desvanece hacia arriba.
      const len = s * 10;
      const g = ctx.createLinearGradient(0, -len, 0, 0);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(1, p.color);
      ctx.strokeStyle = g;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = s * 0.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(0, -len);
      ctx.lineTo(0, 0);
      ctx.stroke();
      break;
    }
  }
  ctx.restore();
}

function heartPath(ctx: CanvasRenderingContext2D, s: number) {
  const r = s / 2;
  ctx.beginPath();
  ctx.moveTo(0, r * 0.9);
  ctx.bezierCurveTo(-r * 1.4, -r * 0.1, -r * 0.8, -r * 1.2, 0, -r * 0.45);
  ctx.bezierCurveTo(r * 0.8, -r * 1.2, r * 1.4, -r * 0.1, 0, r * 0.9);
  ctx.closePath();
}
