// The look per graphics level. The engine-owned effects (shadows and their
// map size, ambient occlusion, bloom, the grade, anti-aliasing) are the
// level's own (levelSettings(): the same table every StarHermit game reads).
// The game's art (materials, the pavement texture, round-geometry LOD,
// particles, motes, detail, atmosphere) is the browser build's four presets
// and budgets (src/gfx.js TABLE / BUDGETS) keyed by the level's quality tier,
// with the drifting motes and the spark pool scaled within the tier by the
// level's particle budget against the tier's anchor level (quantum,
// molecular, terrestrial, galactic), at most twice the tier's. The runtime
// owns Auto and Custom, including adaptive rendering, per-effect limits,
// frame pacing and the level's effect budget. The renderer asks for effects
// at the level's budget and the runtime applies the player's Custom caps.
import { levelSettings, type GraphicsLevel, type LevelSettings, type QualityTier } from "starhermit:engine";
import { renderer, type AntialiasMode } from "starhermit:scene";

export interface Budget {
  /** Ground, obstacles and props: Lambert (Low) or standard; clear-coated physical where "physical". */
  material: "lambert" | "standard" | "physical";
  /** Pavement texture size in px, within the level's largest texture. */
  ground: number;
  /** Round-geometry LOD multiplier. */
  segments: number;
  motes: number;
  /** Multiplies the particle pool. */
  sparks: number;
}
export interface Look {
  preset: QualityTier;
  /** The level's key-light shadow map size, 0 when the level draws no shadows. */
  shadows: number;
  /** The level's ambient occlusion (null: off). */
  ao: { resolution: number; samples: number; denoiseSamples: number } | null;
  /** The level's bloom resolution (null: off). */
  bloom: number | null;
  grade: boolean;
  antialias: AntialiasMode;
  /** Event bursts and boost trails: off, low (400) or high (1200) particles. */
  particles: "off" | "low" | "high";
  /** Ground relief, hedges, fountain detail, prop finish, the image-based lighting. */
  detailed: boolean;
  /** Drifting motes, the void swirl, the water shimmer. */
  atmosphere: boolean;
  budget: Budget;
}

type Art = Pick<Look, "particles" | "detailed" | "atmosphere">;
const ART: Record<QualityTier, Art> = {
  low: { particles: "off", detailed: false, atmosphere: false },
  balanced: { particles: "low", detailed: true, atmosphere: true },
  high: { particles: "high", detailed: true, atmosphere: true },
  ultra: { particles: "high", detailed: true, atmosphere: true },
};
const BUDGETS: Record<QualityTier, Budget> = {
  low: { material: "lambert", ground: 256, segments: 0.5, motes: 60, sparks: 0.5 },
  balanced: { material: "standard", ground: 1024, segments: 0.75, motes: 120, sparks: 0.75 },
  high: { material: "physical", ground: 1024, segments: 1, motes: 180, sparks: 1 },
  ultra: { material: "physical", ground: 2048, segments: 1.5, motes: 300, sparks: 1.5 },
};
export const MAX_MOTES = 600;
export const PARTICLE_BUDGET = { off: 0, low: 400, high: 1200 };
/** The level whose settings are each tier's preset. */
const ANCHOR: Record<QualityTier, GraphicsLevel> = { low: "quantum", balanced: "molecular", high: "terrestrial", ultra: "galactic" };

/** The look for a graphics level (the frame's by default). */
export function lookFor(s: LevelSettings = levelSettings()): Look {
  const preset = s.quality;
  const b = { ...BUDGETS[preset] };
  // Motes and sparks grow with the level's particle budget above the tier's anchor, at most 2×.
  const k = Math.min(2, s.particles / levelSettings(ANCHOR[preset]).particles);
  // File images fit themselves (host API 1.62). This pavement is a CanvasTexture,
  // which the fitter leaves whole, so hold it to the level and to the device.
  const deviceSide = renderer.capabilities?.maxTextureSize;
  b.ground = Math.min(b.ground, s.maxTextureSize, deviceSide && deviceSide > 0 ? deviceSide : 4096);
  b.motes = Math.min(MAX_MOTES, Math.round(b.motes * k));
  b.sparks = Math.round(b.sparks * k * 100) / 100;
  return {
    preset, ...ART[preset],
    shadows: s.shadows ? s.shadowMapSize : 0,
    ao: s.ao && { resolution: s.ao.resolution, samples: s.ao.samples, denoiseSamples: s.ao.denoiseSamples },
    bloom: s.bloom ? s.bloom.resolution : null,
    grade: s.grade,
    antialias: s.antialias,
    budget: b,
  };
}
/** Particle pool size for the look (0 when particles are off). */
export function particleBudget(look: Look): number {
  return Math.round(PARTICLE_BUDGET[look.particles] * look.budget.sparks);
}
