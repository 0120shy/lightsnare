import { createLeaderboard } from './leaderboard.js';
import { BOSS_HP, MAX_HP, RUN_SECONDS, STEP_SECONDS, createRun, multiplier, step, winBonus } from './sim.js';
import { adoptFormerData, createSoundSetting, openStorage } from './settings.js';
import { play, setSoundEnabled, unlockAudio, updateMusic } from './sound.js';
import { createView } from './view.js';

// A click slightly before a dash ends still counts.
const DASH_BUFFER = 0.14;
const RESULT_DELAY = 1.1;
// With WIN_HOLD, the win effects get just under two seconds before the result covers them.
const WIN_RESULT_DELAY = 1.8;
const WIN_HOLD = 0.12;
const WIN_SLOW = 1.1;
// Keeps the last frantic clicks of a run from skipping the result.
const RESULT_LOCK = 0.7;
// Returns an abandoned booth screen to the title for the next player.
const IDLE_SECONDS = 30;
const LIVE_INTERVAL = 0.1;
const INITIALS = 3;
const TOP_ROWS = 7;
const HINTS = {
  dash: 'CLICK TO DASH THROUGH THEM',
  loop: 'DASH IN A TRIANGLE. CROSS YOUR OWN LIGHT TO BLOW UP EVERYTHING INSIDE',
  tank: 'PURPLE ARMOR RESISTS DASHES. TRAP IT IN A LOOP',
  boss: 'TRAP THE WARDEN IN A LOOP 3 TIMES',
};

const element = (id) => document.getElementById(id);
const canvas = element('game');
const soundButton = element('sound');
// Read at every use, so that a change of the system setting applies at once.
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const view = createView(canvas, reducedMotion);
const storage = openStorage(() => localStorage);
adoptFormerData(storage);
const leaderboard = createLeaderboard(storage);
const sound = createSoundSetting(storage);
const live = new BroadcastChannel('lightsnare.live');
// ?seed=<number> replays identical arrivals, for testing and for fair head-to-head play.
const fixedSeed = new URLSearchParams(location.search).get('seed');
const seed = () => (fixedSeed === null ? crypto.getRandomValues(new Uint32Array(1))[0] : Number(fixedSeed));
const pointer = { x: 0, z: -4 };

let screen = 'title';
let run = createRun(seed());
let initials = '';
let idleFor = 0;
let liveIn = 0;
let learned = {};
let dashFor = 0;
let debt = 0;
let hold = 0;
let slow = 0;
let overFor = 0;
let shownScore = 0;
let last = performance.now();

const resultDelay = () => (run.phase === 'won' ? WIN_RESULT_DELAY : RESULT_DELAY);

function setScreen(next) {
  screen = next;
  idleFor = 0;
  document.body.dataset.screen = next;
}

function start() {
  run = createRun(seed());
  learned = {};
  dashFor = debt = hold = slow = overFor = shownScore = 0;
  element('labels').replaceChildren();
  setScreen('play');
}

function label(text, x, z, kind) {
  const { left, top } = view.project(x, z);
  const node = document.createElement('div');
  node.className = `label ${kind}`;
  node.textContent = text;
  node.style.left = `${left * 100}%`;
  node.style.top = `${top * 100}%`;
  node.addEventListener('animationend', () => node.remove());
  element('labels').append(node);
}

function handle(event) {
  view.react(event);
  play(event, run.chain);
  if (event.type === 'loop' && event.kills) learned.loop = true;
  if (['loop', 'boss', 'won'].includes(event.type)) live.postMessage({ type: event.type, ace: event.ace, kills: event.kills });
  if (event.type === 'kill') {
    hold = Math.max(hold, 0.028);
    if (!event.looped) label(event.points, event.x, event.z, 'points');
  } else if (event.type === 'loop' && event.kills) {
    hold = 0.09;
    slow = 0.22 + Math.min(0.3, event.kills * 0.05);
    label(event.ace ? `ACE  ×${event.kills}` : `LOOP  ×${event.kills}`, event.x, event.z, event.ace ? 'ace' : 'loop');
  } else if (event.type === 'crack') {
    hold = 0.1;
    label(`${BOSS_HP - event.left}/${BOSS_HP}`, event.x, event.z, 'ace');
  } else if (event.type === 'hurt') {
    hold = 0.12;
    slow = 0.3;
  } else if (event.type === 'dead') slow = 1;
  else if (event.type === 'won') {
    hold = WIN_HOLD;
    slow = WIN_SLOW;
    // The winning loop has just added its own labels, which would overlap this one.
    element('labels').replaceChildren();
    label('WARDEN DOWN', 0, -4, 'win');
  }
  if (reducedMotion.matches) hold = slow = 0;
}

function advance(dt) {
  if (hold > 0) {
    hold -= dt;
    return;
  }
  slow = Math.max(0, slow - dt);
  debt += slow > 0 ? dt * 0.3 : dt;
  dashFor -= dt;
  while (debt >= STEP_SECONDS) {
    debt -= STEP_SECONDS;
    for (const event of step(run, { ...pointer, dash: dashFor > 0 }, STEP_SECONDS)) {
      if (event.type === 'dash') dashFor = 0;
      handle(event);
    }
  }
  if (run.phase === 'play') return;
  overFor += dt;
  if (overFor < resultDelay() || screen !== 'play') return;
  element('verdict').textContent = { won: 'ROOFTOP SAVED', timeup: 'OUT OF TIME', dead: 'SHOT DOWN' }[run.phase];
  element('final').textContent = run.score.toLocaleString('en-US');
  element('stats').textContent = `${run.kills} KILLS   ·   BEST CHAIN ${run.bestChain}   ·   ${run.loops} LOOPS`;
  document.body.dataset.ending = run.phase;
  if (run.phase === 'won') {
    const bonus = winBonus(run);
    element('bonus-health').textContent = `+${bonus.health.toLocaleString('en-US')}`;
    element('bonus-time').textContent = `+${bonus.time.toLocaleString('en-US')}`;
  }
  initials = '';
  showInitials();
  document.body.dataset.panel = run.score > 0 ? 'initials' : 'board';
  showBoard(-1);
  setScreen('over');
}

function showInitials() {
  element('initials').textContent = initials.padEnd(INITIALS, '_');
}

function todaysScores() {
  try {
    return leaderboard.today();
  } catch (error) {
    // Setting unreadable data aside fails when storage is full; the game goes on without a board.
    console.error('Scores not available', error);
    return [];
  }
}

function showBoard(rank) {
  const entries = todaysScores();
  const rows = entries.slice(0, TOP_ROWS).map((entry, i) => ({ ...entry, place: i }));
  // A player outside the top rows still sees their own place, in the last row.
  if (rank >= TOP_ROWS) rows[TOP_ROWS - 1] = { ...entries[rank], place: rank };
  element('top').replaceChildren(...rows.map(({ name, score, place }) => {
    const row = document.createElement('li');
    row.classList.toggle('mine', place === rank);
    for (const value of [place + 1, name, score.toLocaleString('en-US')]) {
      const cell = document.createElement('span');
      cell.textContent = value;
      row.append(cell);
    }
    return row;
  }));
}

function typeInitial(letter) {
  if (screen !== 'over' || document.body.dataset.panel !== 'initials') return;
  idleFor = 0;
  initials = letter === 'DELETE' ? initials.slice(0, -1) : initials + letter;
  showInitials();
  if (initials.length < INITIALS) return;
  let rank = -1;
  try {
    rank = leaderboard.add(initials, run.score);
  } catch (error) {
    // Blocked or full storage must not stop the booth; the run just stays off the board.
    console.error('Score not saved', error);
  }
  showBoard(rank);
  document.body.dataset.panel = 'board';
}

function currentHint() {
  if (run.phase !== 'play') return '';
  if (run.enemies.some((e) => e.type === 'boss')) return HINTS.boss;
  if (run.kills < 3) return HINTS.dash;
  if (!learned.loop) return HINTS.loop;
  const tank = run.enemies.some((e) => e.type === 'tank');
  if (tank) learned.tank ??= run.time;
  return tank && run.time - learned.tank < 5 ? HINTS.tank : '';
}

function updateHud(dt) {
  shownScore += (run.score - shownScore) * Math.min(1, dt * 14);
  element('score').textContent = Math.round(shownScore).toLocaleString('en-US');
  element('time').textContent = Math.max(0, Math.ceil(RUN_SECONDS - run.time));
  element('mult').textContent = `×${multiplier(run)}`;
  element('chain').textContent = run.chain > 1 ? `${run.chain} CHAIN` : '';
  element('fuse').style.transform = `scaleX(${run.chain ? Math.max(0, run.chainLeft / 2.6) : 0})`;
  const hint = screen === 'play' ? currentHint() : '';
  if (element('hint').textContent !== hint) element('hint').textContent = hint;
  element('hp').textContent = '◆'.repeat(run.player.hp) + '◇'.repeat(MAX_HP - run.player.hp);
}

addEventListener('pointermove', (event) => {
  idleFor = 0;
  // A finger that slips on the button must not steer the ship toward it.
  if (soundButton.contains(event.target)) return;
  Object.assign(pointer, view.pick(event));
});
addEventListener('pointerdown', (event) => {
  unlockAudio();
  if (event.target.closest('#keys, #sound')) return;
  Object.assign(pointer, view.pick(event));
  if (screen === 'play') dashFor = DASH_BUFFER;
  else if (screen === 'title' || overFor > resultDelay() + RESULT_LOCK) start();
});
addEventListener('keydown', (event) => {
  if (soundButton.contains(event.target)) return;
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
  // event.code names the physical key, so a non-Latin input method cannot block typing.
  const letter = event.code === 'Backspace' ? 'DELETE' : /^Key([A-Z])$/.exec(event.code)?.[1];
  if (letter) typeInitial(letter);
});
addEventListener('contextmenu', (event) => event.preventDefault());
// A lost graphics device cannot be drawn to again; scores are in storage, so a reload is safe.
canvas.addEventListener('webglcontextlost', () => location.reload());

element('keys').append(...[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'DELETE'].map((letter) => {
  const key = document.createElement('button');
  key.type = 'button';
  key.textContent = letter === 'DELETE' ? '⌫' : letter;
  key.setAttribute('aria-label', letter);
  key.addEventListener('click', () => typeInitial(letter));
  return key;
}));

function showSound() {
  setSoundEnabled(sound.isOn());
  soundButton.setAttribute('aria-pressed', sound.isOn());
}
soundButton.addEventListener('click', (event) => {
  idleFor = 0;
  unlockAudio();
  sound.toggle();
  showSound();
  // Focus left behind by a mouse or finger would swallow the initials typed next. Keyboard clicks
  // have detail 0 and keep it.
  if (event.detail > 0) soundButton.blur();
});
// A held Enter key would click over and over.
soundButton.addEventListener('keydown', (event) => { if (event.repeat) event.preventDefault(); });
showSound();

function shareLive(dt) {
  liveIn -= dt;
  if (liveIn > 0) return;
  liveIn = LIVE_INTERVAL;
  const boss = run.enemies.find((e) => e.type === 'boss');
  live.postMessage({
    type: 'state', playing: screen === 'play', score: run.score, chain: run.chain, multiplier: multiplier(run),
    time: Math.max(0, Math.ceil(RUN_SECONDS - run.time)), hp: run.player.hp, boss: boss ? BOSS_HP - boss.hp : null,
  });
}

function showTitle() {
  run = createRun(seed());
  const [top] = todaysScores();
  element('title-best').textContent = top ? `TODAY'S BEST   ${top.name}   ${top.score.toLocaleString('en-US')}` : '';
  setScreen('title');
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  idleFor += dt;
  if (screen !== 'title') advance(dt);
  if (screen === 'over' && idleFor > IDLE_SECONDS) showTitle();
  view.render(run, { dt: hold > 0 ? dt * 0.15 : slow > 0 ? dt * 0.4 : dt, pointer, title: screen === 'title' });
  updateHud(dt);
  shareLive(dt);
  updateMusic(screen === 'play' && run.phase === 'play', Math.min(1, (multiplier(run) - 1) / 6 + run.time / 200));
  requestAnimationFrame(frame);
}

showTitle();
requestAnimationFrame(frame);
