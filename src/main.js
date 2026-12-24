import { cues, unlockAudio } from './audio.js';
import { createLeaderboard } from './leaderboard.js';
import { advance, call, createSession } from './session.js';
import { createView, gateAt, letterAt } from './view.js';

// A paused tab must not fast-forward the round when it becomes visible again.
const MAX_FRAME_MS = 100;
// Returns an abandoned booth screen to the title for the next player.
const IDLE_TIMEOUT_MS = 20_000;
// Keeps a last-moment press from skipping the screen that just appeared.
const SCREEN_LOCK_MS = 800;
const INITIALS_LENGTH = 3;
const GATE_KEYS = {
  Digit1: 0, Digit2: 1, Digit3: 2, Numpad1: 0, Numpad2: 1, Numpad3: 2,
  ArrowLeft: 0, ArrowDown: 1, ArrowUp: 1, ArrowRight: 2,
};

const canvas = document.querySelector('#game');
const render = createView(canvas);
const leaderboard = createLeaderboard(localStorage);
// ?seed=<number> replays identical rounds, for testing and for fair head-to-head play.
const fixedSeed = new URLSearchParams(location.search).get('seed');

const state = { screen: 'title', session: null, initials: '', scores: leaderboard.today(), rank: -1 };
let idleMs = 0;
let lastFrame = performance.now();

function show(screen) {
  state.screen = screen;
  idleMs = 0;
  if (screen === 'title' || screen === 'board') state.scores = leaderboard.today();
}

function start() {
  const seed = fixedSeed === null ? crypto.getRandomValues(new Uint32Array(1))[0] : Number(fixedSeed);
  Object.assign(state, { session: createSession(seed), initials: '', rank: -1 });
  show('play');
}

function playResultCue() {
  cues[state.session.results.at(-1).held ? 'held' : 'breached']();
}

function typeInitial(letter) {
  idleMs = 0;
  if (letter === 'DELETE') state.initials = state.initials.slice(0, -1);
  else state.initials += letter;
  if (state.initials.length < INITIALS_LENGTH) return;
  try {
    state.rank = leaderboard.add(state.initials, state.session.score);
  } catch (error) {
    // Blocked or full storage must not stop the booth; the run just stays off the board.
    console.error('Score not saved', error);
  }
  show('board');
}

function press(gate) {
  if (state.screen === 'play') {
    if (gate >= 0 && call(state.session, gate)) playResultCue();
  } else if (state.screen === 'title') start();
  else if (idleMs < SCREEN_LOCK_MS) return;
  else if (state.screen === 'result') show(state.session.score > 0 ? 'initials' : 'board');
  else if (state.screen === 'board') start();
}

addEventListener('keydown', (event) => {
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
  if (state.screen === 'initials') {
    // event.code names the physical key, so a non-Latin input method cannot block typing.
    const letter = event.code === 'Backspace' ? 'DELETE' : /^Key([A-Z])$/.exec(event.code)?.[1];
    if (!letter) return;
    event.preventDefault();
    typeInitial(letter);
    return;
  }
  const gate = GATE_KEYS[event.code] ?? -1;
  if (gate < 0 && event.code !== 'Space' && event.code !== 'Enter') return;
  event.preventDefault();
  unlockAudio();
  press(gate);
});

canvas.addEventListener('pointerdown', (event) => {
  const scale = canvas.width / canvas.clientWidth;
  const x = event.offsetX * scale;
  const y = event.offsetY * scale;
  unlockAudio();
  if (state.screen !== 'initials') return press(gateAt(x, y));
  const letter = letterAt(x, y);
  if (letter) typeInitial(letter);
});

function advancePlay(ms) {
  for (const event of advance(state.session, ms)) {
    if (event.type === 'report') {
      if (event.report.jammed) cues.jammed();
      else cues.report(event.report.gate);
    } else if (event.phase === 'glimpse') cues.glimpse();
    else if (event.phase === 'reveal') playResultCue();
    else if (event.phase === 'done') show('result');
  }
}

function frame(now) {
  const ms = Math.min(now - lastFrame, MAX_FRAME_MS);
  lastFrame = now;
  if (state.screen === 'play') advancePlay(ms);
  else {
    idleMs += ms;
    if (idleMs > IDLE_TIMEOUT_MS) show('title');
  }
  render(state);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
