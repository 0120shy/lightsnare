// All sound is synthesized, so the game ships no audio files and needs no audio license.
const SIXTEENTH = 60 / 132 / 4;
const LOOKAHEAD = 0.12;
const BASS = [0, 0, 12, 0, 0, 10, 0, 12, 0, 0, 12, 0, 3, 5, 10, 12];
const ROOTS = [33, 33, 29, 31];
const LEAD = [0, 7, 12, 15, 19, 15, 12, 7];
const midi = (note) => 440 * 2 ** ((note - 69) / 12);

let context;
let output;
let master;
let enabled = true;
let music;
let hiss;
let nextNote = 0;
let position = 0;
let playing = false;
let energy = 0;

/** Browsers allow sound only after a user gesture. */
export function unlockAudio() {
  if (context) return context.resume();
  context = new AudioContext();
  output = context.createDynamicsCompressor();
  master = context.createGain();
  master.gain.value = enabled ? 1 : 0;
  output.connect(master).connect(context.destination);
  music = context.createGain();
  music.gain.value = 0.5;
  music.connect(output);
  hiss = context.createBuffer(1, context.sampleRate, context.sampleRate);
  const data = hiss.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
}

/** Silences or restores everything, including notes that are already sounding. */
export function setSoundEnabled(next) {
  enabled = next;
  // The short fade avoids a click in the speakers.
  if (context) master.gain.setTargetAtTime(enabled ? 1 : 0, context.currentTime, 0.01);
}

function envelope(node, at, gain, length, destination, pan = 0) {
  const volume = context.createGain();
  volume.gain.setValueAtTime(gain, at);
  volume.gain.exponentialRampToValueAtTime(0.0001, at + length);
  const panner = context.createStereoPanner();
  panner.pan.value = Math.max(-0.8, Math.min(0.8, pan));
  node.connect(volume).connect(panner).connect(destination);
}

function tone({ type = 'sine', from, to = from, gain, length, at = context.currentTime, cutoff, destination = output, pan }) {
  const oscillator = context.createOscillator();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(from, at);
  oscillator.frequency.exponentialRampToValueAtTime(to, at + length);
  let node = oscillator;
  if (cutoff) {
    node = context.createBiquadFilter();
    node.type = 'lowpass';
    node.Q.value = 7;
    node.frequency.setValueAtTime(cutoff, at);
    node.frequency.exponentialRampToValueAtTime(cutoff * 0.3, at + length);
    oscillator.connect(node);
  }
  envelope(node, at, gain, length, destination, pan);
  oscillator.start(at);
  oscillator.stop(at + length);
}

function noise({ type = 'lowpass', from, to = from, gain, length, at = context.currentTime, destination = output, pan }) {
  const source = context.createBufferSource();
  source.buffer = hiss;
  const filter = context.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(from, at);
  filter.frequency.exponentialRampToValueAtTime(to, at + length);
  source.connect(filter);
  envelope(filter, at, gain, length, destination, pan);
  source.start(at, Math.random() * 0.4, length);
}

/** Schedules the music shortly ahead. `level` from 0 to 1 opens the filter and adds layers. */
export function updateMusic(active, level) {
  if (!context) return;
  if (active && !playing) {
    nextNote = context.currentTime + 0.05;
    position = 0;
  }
  playing = active;
  energy += (level - energy) * 0.05;
  if (!active) return;
  // A throttled tab must not play the missed notes all at once.
  if (nextNote < context.currentTime - 0.2) nextNote = context.currentTime;
  for (; nextNote < context.currentTime + LOOKAHEAD; nextNote += SIXTEENTH, position++) {
    const beat = position % 16;
    const root = ROOTS[Math.floor(position / 32) % ROOTS.length];
    const at = nextNote;
    const common = { at, destination: music };
    if (beat % 4 === 0) tone({ ...common, from: 150, to: 42, gain: 0.95, length: 0.2 });
    if (beat % 8 === 4) noise({ ...common, type: 'bandpass', from: 1900, gain: 0.5, length: 0.14 });
    if (beat % 4 === 2 || energy > 0.45) noise({ ...common, type: 'highpass', from: 8000, gain: beat % 4 === 2 ? 0.24 : 0.09, length: 0.04 });
    tone({ ...common, type: 'sawtooth', from: midi(root + BASS[beat]), gain: beat % 4 === 0 ? 0.14 : 0.3, length: 0.13, cutoff: 260 + energy * 2400 });
    if (energy > 0.25 && beat % 2 === 0) {
      tone({ ...common, type: 'square', from: midi(root + 36 + LEAD[(beat / 2 + Math.floor(position / 16)) % 8]), gain: 0.05 + 0.06 * energy, length: 0.16, cutoff: 900 + 3200 * energy, pan: Math.sin(position) * 0.6 });
    }
  }
}

export function play(event, chain) {
  if (!context) return;
  const pan = (event.x ?? 0) / 20;
  switch (event.type) {
    case 'dash': noise({ type: 'bandpass', from: 900, to: 4200, gain: 0.45, length: 0.13, pan }); break;
    case 'kill': {
      // The pitch climbs a minor pentatonic scale with the chain.
      const note = 60 + [0, 3, 5, 7, 10][chain % 5] + 12 * Math.min(2, Math.floor(chain / 5));
      tone({ type: 'triangle', from: midi(note), gain: 0.4, length: 0.2, pan });
      noise({ from: 6000, to: 500, gain: 0.5, length: 0.14, pan });
      tone({ from: 130, to: 45, gain: 0.5, length: 0.12 });
      break;
    }
    case 'loop':
      tone({ from: 120, to: 28, gain: event.kills ? 1 : 0.3, length: 0.6 });
      noise({ from: 5000, to: 120, gain: event.kills ? 0.8 : 0.2, length: 0.5 });
      if (event.ace) [0, 7, 12, 19].forEach((n, i) => tone({ type: 'sawtooth', from: midi(57 + n), gain: 0.2, length: 0.7, at: context.currentTime + i * 0.05, cutoff: 5000 }));
      break;
    case 'clank': tone({ type: 'square', from: 950, to: 610, gain: 0.16, length: 0.16, pan }); break;
    case 'cut': tone({ type: 'triangle', from: 2100, to: 2900, gain: 0.16, length: 0.06, pan }); break;
    case 'fire': tone({ type: 'sawtooth', from: 700, to: 160, gain: 0.14, length: 0.18, pan }); break;
    case 'hurt': tone({ type: 'sawtooth', from: 260, to: 40, gain: 0.5, length: 0.45 }); noise({ from: 2500, to: 200, gain: 0.6, length: 0.35 }); break;
    case 'dead': tone({ type: 'sawtooth', from: 330, to: 24, gain: 0.5, length: 1.5 }); break;
    case 'crack': tone({ type: 'square', from: 520, to: 60, gain: 0.3, length: 0.5 }); break;
    case 'boss': [0, 0.45, 0.9].forEach((d) => tone({ type: 'sawtooth', from: 150, to: 95, gain: 0.35, length: 0.4, at: context.currentTime + d, cutoff: 1400 })); break;
    case 'timeup': tone({ type: 'triangle', from: 440, to: 220, gain: 0.3, length: 0.7 }); break;
    case 'won': [0, 4, 7, 12].forEach((n, i) => tone({ type: 'triangle', from: midi(69 + n), gain: 0.3, length: 0.9, at: context.currentTime + i * 0.09 })); break;
  }
}
