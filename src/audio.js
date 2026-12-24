// Synthesized cues keep the game free of audio files and their licenses.
let context;

/** Browsers allow audio only after a user gesture, so call this from an input handler. */
export function unlockAudio() {
  context ??= new AudioContext();
  if (context.state === 'suspended') context.resume();
}

function tone(frequency, delay, duration, type = 'sine', volume = 0.12) {
  if (!context) return;
  const start = context.currentTime + delay;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = type;
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(start);
  oscillator.stop(start + duration);
}

export const cues = {
  glimpse: () => tone(880, 0, 0.35),
  report: (gate) => tone([420, 520, 620][gate], 0, 0.09, 'square', 0.05),
  jammed: () => tone(95, 0, 0.2, 'sawtooth', 0.09),
  held: () => [523, 659, 784].forEach((f, i) => tone(f, i * 0.08, 0.25, 'triangle')),
  breached: () => [220, 165].forEach((f, i) => tone(f, i * 0.14, 0.35, 'sawtooth', 0.08)),
};
