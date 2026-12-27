// Strength of each effect relative to the default look. Enemy warnings, aim lines and the loop
// preview are absent on purpose: they carry information, so they never get weaker.
const FULL = { shake: 1, distortion: 1, hurt: 1, light: 1, wave: 1, blastFill: 1, blastEdge: 1, sparks: 1, flicker: true };
const REDUCED = {
  shake: 0,
  distortion: 0,
  hurt: 0.2,
  light: 0.15,
  // The win shockwave crosses the whole screen, so it needs the most dimming.
  wave: 0.06,
  blastFill: 0.2,
  // Keeps the outline of a blast brighter than the loop preview, so that a detonation still reads.
  blastEdge: 0.5,
  sparks: 0.3,
  // Blinking hulls become steadily dim instead.
  flicker: false,
};

export const effectLevels = (reducedMotion) => (reducedMotion ? REDUCED : FULL);
