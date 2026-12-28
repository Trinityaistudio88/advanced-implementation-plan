import type { PulseState } from "@/domain/types";

/**
 * Motion recipe for each TRINITY PULSE state. The renderer eases between
 * recipes, so changing state never jumps.
 */
export interface PulseSpec {
  /** 0 = brand orange, 1 = neutral ash (offline). */
  ash: number;
  brightness: number;
  /** Speed of the surface drift. */
  speed: number;
  /** How far the outline deforms, as a fraction of the radius. */
  wobble: number;
  /** Breathing: cycles per second and depth. */
  breatheRate: number;
  breatheDepth: number;
  /** Fast, voice-like modulation. */
  voice: number;
  /** Concentric rings: positive travel outward, negative inward. */
  rings: number;
  ringSpeed: number;
  /** Orbiting particles. */
  particles: number;
  orbitSpeed: number;
  /** How far particles drift from the surface (0 = hugging it). */
  spread: number;
  /** Rotating arc: 0 none, otherwise its length as a fraction of the circle. */
  arc: number;
  arcSpeed: number;
  /** Dashed halo strength (approval / connection). */
  dashed: number;
  /** Irregular flicker (recovering). */
  flicker: number;
}

const base: PulseSpec = {
  ash: 0,
  brightness: 1,
  speed: 0.25,
  wobble: 0.035,
  breatheRate: 0.16,
  breatheDepth: 0.03,
  voice: 0,
  rings: 0,
  ringSpeed: 0,
  particles: 0.25,
  orbitSpeed: 0.12,
  spread: 0.25,
  arc: 0,
  arcSpeed: 0,
  dashed: 0,
  flicker: 0,
};

export const PULSE_SPECS: Record<PulseState, PulseSpec> = {
  idle: base,
  listening: {
    ...base,
    brightness: 1.1,
    wobble: 0.05,
    breatheRate: 0.5,
    breatheDepth: 0.045,
    rings: -3,
    ringSpeed: 0.35,
    particles: 0.35,
    spread: 0.5,
  },
  processing: {
    ...base,
    brightness: 1.15,
    speed: 0.8,
    wobble: 0.07,
    breatheRate: 0.9,
    breatheDepth: 0.02,
    rings: 2,
    ringSpeed: 0.9,
    particles: 0.5,
    orbitSpeed: 0.5,
  },
  generating: {
    ...base,
    brightness: 1.2,
    speed: 0.7,
    wobble: 0.05,
    breatheRate: 0.45,
    breatheDepth: 0.025,
    voice: 0.35,
    particles: 0.9,
    orbitSpeed: 0.9,
    spread: 0.35,
    rings: 1,
    ringSpeed: 0.7,
  },
  planning: {
    ...base,
    brightness: 1.05,
    speed: 0.3,
    wobble: 0.03,
    breatheRate: 0.2,
    breatheDepth: 0.02,
    particles: 0.6,
    orbitSpeed: 0.25,
    spread: 0.15,
    arc: 0.3,
    arcSpeed: 0.45,
    rings: 3,
    ringSpeed: 0.12,
  },
  researching: {
    ...base,
    brightness: 1.1,
    speed: 0.45,
    wobble: 0.045,
    particles: 1,
    orbitSpeed: 0.3,
    spread: 0.95,
    arc: 0.12,
    arcSpeed: 1.6,
    rings: 1,
    ringSpeed: 0.25,
  },
  speaking: {
    ...base,
    brightness: 1.2,
    speed: 0.6,
    wobble: 0.055,
    breatheRate: 0.3,
    breatheDepth: 0.02,
    voice: 1,
    rings: 2,
    ringSpeed: 0.55,
    particles: 0.3,
  },
  executing: {
    ...base,
    brightness: 1.25,
    speed: 1,
    wobble: 0.04,
    breatheRate: 0.6,
    breatheDepth: 0.015,
    particles: 0.9,
    orbitSpeed: 1.5,
    spread: 0.1,
    arc: 0.4,
    arcSpeed: 2.2,
  },
  awaiting_approval: {
    ...base,
    brightness: 0.95,
    speed: 0.12,
    wobble: 0.02,
    breatheRate: 0.4,
    breatheDepth: 0.05,
    particles: 0.1,
    dashed: 1,
  },
  completed: {
    ...base,
    brightness: 1.35,
    speed: 0.2,
    wobble: 0.015,
    breatheRate: 0.12,
    breatheDepth: 0.02,
    rings: 1,
    ringSpeed: 0.5,
    particles: 0.6,
    spread: 0.8,
    orbitSpeed: 0.08,
  },
  recovering: {
    ...base,
    brightness: 0.85,
    speed: 0.5,
    wobble: 0.085,
    breatheRate: 0.25,
    flicker: 1,
    particles: 0.5,
    spread: 0.6,
    arc: 0.6,
    arcSpeed: 0.35,
  },
  offline: {
    ...base,
    ash: 1,
    brightness: 0.45,
    speed: 0.04,
    wobble: 0.012,
    breatheRate: 0.06,
    breatheDepth: 0.01,
    particles: 0,
  },
  error: {
    ...base,
    ash: 0.35,
    brightness: 0.6,
    speed: 0.08,
    wobble: 0.01,
    breatheRate: 0.7,
    breatheDepth: 0.06,
    particles: 0,
    dashed: 1,
    flicker: 0.6,
  },
  disconnected: {
    ...base,
    ash: 0.55,
    brightness: 0.7,
    speed: 0.1,
    wobble: 0.02,
    breatheRate: 0.3,
    breatheDepth: 0.03,
    particles: 0.05,
    dashed: 0.7,
    arc: 0.08,
    arcSpeed: 0.25,
  },
};

export const PULSE_LABELS: Record<PulseState, string> = {
  idle: "Resting",
  listening: "Listening",
  processing: "Processing",
  generating: "Generating",
  planning: "Planning",
  researching: "Researching",
  speaking: "Speaking",
  executing: "Executing",
  awaiting_approval: "Awaiting your approval",
  completed: "Task completed",
  recovering: "Recovering",
  offline: "Offline",
  disconnected: "Disconnected",
  error: "Something went wrong",
};
