import { useEffect, useRef } from "react";
import { ORB, type RGB } from "@/design-system/tokens";
import type { PulseState } from "@/domain/types";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { useApp } from "@/store/store";
import { PULSE_LABELS, PULSE_SPECS, type PulseSpec } from "./states";

const TAU = Math.PI * 2;
const KEYS = Object.keys(PULSE_SPECS.idle) as (keyof PulseSpec)[];

const mix = (a: RGB, c: RGB, t: number) =>
  [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, a[2] + (c[2] - a[2]) * t] as const;
const rgba = (c: readonly [number, number, number], a: number) =>
  `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${Math.max(0, Math.min(1, a))})`;

/** Deterministic particle field, so no random numbers are needed at render time. */
const PARTICLES = Array.from({ length: 46 }, (_, i) => {
  const f = (n: number) => {
    const x = Math.sin(i * 127.1 + n * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  return {
    angle: f(1) * TAU,
    tilt: f(2) * 0.9 + 0.1,
    phase: f(3) * TAU,
    size: f(4) * 1.4 + 0.5,
    lane: f(5),
  };
});

function draw(
  ctx: CanvasRenderingContext2D,
  size: number,
  t: number,
  s: PulseSpec,
  phase: { drift: number; orbit: number; arc: number; ring: number },
  maxParticles: number,
) {
  const cx = size / 2;
  const cy = size / 2;
  const core = mix(ORB.core, ORB.ash, s.ash);
  const hot = mix(ORB.hot, ORB.ashHot, s.ash);
  const ember = mix(ORB.ember, ORB.ashEmber, s.ash);
  const flick =
    s.flicker > 0
      ? 1 - s.flicker * 0.35 * Math.max(0, Math.sin(t * 9.3) * Math.sin(t * 3.1 + 1))
      : 1;
  const bright = s.brightness * flick;
  const voice =
    s.voice * (0.5 + 0.5 * Math.sin(t * 9) * Math.sin(t * 5.3 + 0.7) + 0.25 * Math.sin(t * 17));
  const breathe = 1 + s.breatheDepth * Math.sin(t * TAU * s.breatheRate) + voice * 0.035;
  const R = size * 0.26 * breathe;

  ctx.clearRect(0, 0, size, size);

  // Ambient glow.
  const glow = ctx.createRadialGradient(cx, cy, R * 0.6, cx, cy, size * 0.5);
  glow.addColorStop(0, rgba(core, 0.34 * bright));
  glow.addColorStop(0.45, rgba(core, 0.1 * bright));
  glow.addColorStop(1, rgba(core, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);

  // Light pooled on the black floor beneath the orb.
  ctx.save();
  ctx.translate(cx, cy + R * 1.5);
  ctx.scale(1, 0.13);
  const pool = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 1.25);
  pool.addColorStop(0, rgba(hot, 0.5 * bright));
  pool.addColorStop(0.3, rgba(core, 0.3 * bright));
  pool.addColorStop(1, rgba(core, 0));
  ctx.fillStyle = pool;
  ctx.fillRect(-R * 1.3, -R * 1.3, R * 2.6, R * 2.6);
  ctx.restore();

  // Travelling rings.
  const ringCount = Math.round(Math.abs(s.rings));
  for (let i = 0; i < ringCount; i += 1) {
    let p = (phase.ring + i / ringCount) % 1;
    if (p < 0) p += 1;
    const travel = s.rings < 0 ? 1 - p : p;
    const rr = R * (1.05 + travel * 0.8);
    ctx.beginPath();
    ctx.arc(cx, cy, rr, 0, TAU);
    ctx.strokeStyle = rgba(core, 0.4 * (1 - travel) * bright);
    ctx.lineWidth = Math.max(1, size * 0.004);
    ctx.stroke();
  }

  // Dashed halo: something is waiting on the customer.
  if (s.dashed > 0.02) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(phase.drift * 0.25);
    ctx.setLineDash([size * 0.018, size * 0.03]);
    ctx.beginPath();
    ctx.arc(0, 0, R * 1.32, 0, TAU);
    ctx.strokeStyle = rgba(hot, 0.55 * s.dashed * (0.6 + 0.4 * Math.sin(t * TAU * s.breatheRate)));
    ctx.lineWidth = Math.max(1, size * 0.005);
    ctx.stroke();
    ctx.restore();
  }

  // Organic body: a circle deformed by slow layered waves.
  const body = (scale: number, offset: number, wobbleScale: number) => {
    ctx.beginPath();
    const steps = 72;
    for (let i = 0; i <= steps; i += 1) {
      const a = (i / steps) * TAU;
      const w =
        Math.sin(a * 3 + phase.drift * 1.3 + offset) * 0.5 +
        Math.sin(a * 5 - phase.drift * 0.9 + offset * 2) * 0.3 +
        Math.sin(a * 2 + phase.drift * 0.6) * 0.4 +
        voice * Math.sin(a * 7 + t * 6) * 0.5;
      const r = R * scale * (1 + s.wobble * wobbleScale * w);
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  };

  body(1, 0, 1);
  const fill = ctx.createRadialGradient(cx - R * 0.28, cy - R * 0.34, R * 0.05, cx, cy, R * 1.08);
  fill.addColorStop(0, rgba(hot, Math.min(1, 0.95 * bright)));
  fill.addColorStop(0.38, rgba(core, Math.min(1, 0.95 * bright)));
  fill.addColorStop(0.82, rgba(ember, 0.95));
  fill.addColorStop(1, rgba([10, 4, 0], 0.98));
  ctx.fillStyle = fill;
  ctx.fill();

  // Inner currents, clipped to the body.
  ctx.save();
  body(1, 0, 1);
  ctx.clip();
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 3; i += 1) {
    const a = phase.drift * (0.7 + i * 0.35) + i * 2.1;
    const ox = cx + Math.cos(a) * R * 0.38;
    const oy = cy + Math.sin(a * 1.3) * R * 0.38;
    const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, R * 0.75);
    g.addColorStop(0, rgba(hot, 0.2 * bright));
    g.addColorStop(1, rgba(core, 0));
    ctx.fillStyle = g;
    ctx.fillRect(cx - R * 1.2, cy - R * 1.2, R * 2.4, R * 2.4);
  }
  // Fine filaments of light drifting under the glass.
  ctx.lineWidth = Math.max(0.6, size * 0.0022);
  for (let i = 0; i < 7; i += 1) {
    const turn = phase.drift * (0.16 + i * 0.03) + i * 0.9;
    const bend = Math.sin(phase.drift * 0.5 + i * 1.7) * 0.5;
    ctx.beginPath();
    for (let k = 0; k <= 24; k += 1) {
      const u = k / 12 - 1;
      const px = u * R * 1.1;
      const py = (Math.sin(u * 2.4 + i + phase.drift * 0.7) * 0.3 + bend * (1 - u * u)) * R;
      const x = cx + px * Math.cos(turn) - py * Math.sin(turn);
      const y = cy + px * Math.sin(turn) + py * Math.cos(turn);
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = rgba(hot, (0.1 + 0.12 * Math.abs(bend)) * bright);
    ctx.stroke();
  }
  ctx.globalCompositeOperation = "source-over";
  // The edge of the sphere falls into shadow on the side away from the light.
  const limb = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.35, R * 0.7, cx, cy, R * 1.12);
  limb.addColorStop(0, "rgba(0,0,0,0)");
  limb.addColorStop(0.72, "rgba(12,3,0,0.34)");
  limb.addColorStop(1, "rgba(0,0,0,0.78)");
  ctx.fillStyle = limb;
  ctx.fillRect(cx - R * 1.2, cy - R * 1.2, R * 2.4, R * 2.4);
  // Bounce light returning from the floor.
  const bounce = ctx.createRadialGradient(cx, cy + R * 1.05, 0, cx, cy + R * 1.05, R * 0.75);
  bounce.addColorStop(0, rgba(core, 0.7 * bright));
  bounce.addColorStop(1, rgba(core, 0));
  ctx.fillStyle = bounce;
  ctx.fillRect(cx - R * 1.2, cy, R * 2.4, R * 1.2);
  // Glass highlight.
  const hl = ctx.createRadialGradient(
    cx - R * 0.35,
    cy - R * 0.5,
    0,
    cx - R * 0.35,
    cy - R * 0.5,
    R * 0.6,
  );
  hl.addColorStop(0, "rgba(255,255,255,0.22)");
  hl.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = hl;
  ctx.fillRect(cx - R * 1.2, cy - R * 1.2, R * 2.4, R * 2.4);
  ctx.restore();

  // Rim light.
  body(1, 0, 1);
  ctx.strokeStyle = rgba(hot, 0.22 * bright);
  ctx.lineWidth = Math.max(1, size * 0.003);
  ctx.stroke();

  // Outer glass shell: two soft glints that travel slowly around it.
  for (let i = 0; i < 2; i += 1) {
    const from = phase.drift * 0.12 + i * Math.PI - 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.13, from, from + 1.25);
    ctx.strokeStyle = rgba(hot, (i === 0 ? 0.42 : 0.2) * bright);
    ctx.lineWidth = Math.max(0.8, size * 0.0028);
    ctx.lineCap = "round";
    ctx.stroke();
  }
  ctx.lineCap = "butt";
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.13, 0, TAU);
  ctx.strokeStyle = rgba(hot, 0.08 * bright);
  ctx.stroke();

  // Rotating arc: directed work in progress.
  if (s.arc > 0.01) {
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.18, phase.arc, phase.arc + TAU * s.arc);
    ctx.strokeStyle = rgba(hot, 0.75 * bright);
    ctx.lineWidth = Math.max(1.5, size * 0.007);
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.lineCap = "butt";
  }

  // Particles.
  const count = Math.round(Math.min(1, s.particles) * maxParticles);
  for (let i = 0; i < count; i += 1) {
    const p = PARTICLES[i];
    if (!p) break;
    const a = p.angle + phase.orbit * (0.6 + p.lane * 0.8);
    const drift = 0.5 + 0.5 * Math.sin(t * 0.7 + p.phase);
    const dist = R * (1.12 + s.spread * (0.15 + p.lane * 0.75) * drift);
    const x = cx + Math.cos(a) * dist;
    const y = cy + Math.sin(a) * dist * (0.55 + p.tilt * 0.45);
    ctx.beginPath();
    ctx.arc(x, y, p.size * size * 0.0032, 0, TAU);
    ctx.fillStyle = rgba(hot, (0.35 + 0.5 * drift) * bright);
    ctx.fill();
  }
}

export interface TrinityPulseProps {
  /** Defaults to the assistant's live state from the store. */
  state?: PulseState;
  className?: string;
  /** Hide the text label when the surrounding screen already announces the state. */
  showLabel?: boolean;
}

/**
 * TRINITY PULSE — the living orange intelligence orb.
 * Procedural canvas motion, eased between fourteen states. Pauses off-screen,
 * lowers its workload on modest devices and becomes a still image when the
 * customer prefers reduced motion.
 */
export function TrinityPulse({ state, className, showLabel = false }: TrinityPulseProps) {
  const liveState = useApp((s) => s.pulse);
  const motionPref = useApp((s) => s.preferences.motion);
  const current = state ?? liveState;
  const { t } = useI18n();
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const targetRef = useRef<PulseSpec>(PULSE_SPECS[current]);
  targetRef.current = PULSE_SPECS[current];
  const redrawStillRef = useRef<() => void>(() => {});

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!wrap || !canvas || !ctx) return;

    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const reduced = () => motionPref === "reduced" || (motionPref === "system" && media.matches);
    const lowPower = (navigator.hardwareConcurrency ?? 8) <= 4;
    const frameGap = lowPower ? 1000 / 30 : 1000 / 60;
    const maxParticles = lowPower ? 18 : PARTICLES.length;
    const dpr = Math.min(window.devicePixelRatio || 1, lowPower ? 1.5 : 2);

    let size = 0;
    const resize = () => {
      size = Math.max(40, Math.round(wrap.clientWidth));
      canvas.width = Math.round(size * dpr);
      canvas.height = Math.round(size * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const spec: PulseSpec = { ...targetRef.current };
    const phase = { drift: 0, orbit: 0, arc: 0, ring: 0 };
    let visible = true;
    let raf = 0;
    let last = 0;
    let lastDraw = 0;

    const still = () => {
      Object.assign(spec, targetRef.current);
      draw(
        ctx,
        size,
        2.4,
        { ...spec, voice: 0, flicker: 0 },
        { drift: 1.2, orbit: 0.8, arc: -1, ring: 0.35 },
        maxParticles,
      );
    };

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (!visible || document.hidden) {
        last = now;
        return;
      }
      if (now - lastDraw < frameGap - 1) return;
      const dt = Math.min(0.05, (now - (last || now)) / 1000);
      last = now;
      lastDraw = now;
      const target = targetRef.current;
      const ease = 1 - Math.exp(-dt * 4.5);
      for (const k of KEYS) spec[k] += (target[k] - spec[k]) * ease;
      phase.drift += dt * spec.speed * 2.2;
      phase.orbit += dt * spec.orbitSpeed * 2;
      phase.arc += dt * spec.arcSpeed * 2.4;
      phase.ring += dt * spec.ringSpeed;
      draw(ctx, size, now / 1000, spec, phase, maxParticles);
    };

    const start = () => {
      cancelAnimationFrame(raf);
      if (reduced()) still();
      else raf = requestAnimationFrame(tick);
    };

    const ro = new ResizeObserver(() => {
      resize();
      if (reduced()) still();
    });
    ro.observe(wrap);
    const io = new IntersectionObserver((entries) => {
      visible = entries.some((e) => e.isIntersecting);
    });
    io.observe(wrap);
    media.addEventListener("change", start);
    redrawStillRef.current = () => {
      if (reduced()) still();
    };
    start();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      media.removeEventListener("change", start);
    };
  }, [motionPref]);

  // With reduced motion there is no animation loop, so redraw the still image when the state changes.
  useEffect(() => {
    redrawStillRef.current();
  }, [current]);

  const label = t(PULSE_LABELS[current]);
  return (
    <div className={cn("flex flex-col items-center", className)}>
      <div
        ref={wrapRef}
        role="img"
        aria-label={`TRINITY PULSE — ${label}`}
        data-pulse-state={current}
        className="aspect-square w-full"
      >
        <canvas ref={canvasRef} aria-hidden className="size-full" />
      </div>
      {showLabel ? (
        <p role="status" aria-live="polite" className="eyebrow -mt-2 text-foreground/80">
          {label}
        </p>
      ) : null}
    </div>
  );
}
