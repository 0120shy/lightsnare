import { createLeaderboard } from './leaderboard.js';
import { adoptFormerData } from './settings.js';
import { BOSS_HP } from './sim.js';

const ROWS = 8;
// Storage events cover new scores; the timer only rolls the board over at midnight.
const REFRESH_MS = 30_000;
const SHOUT_MS = 1600;
// The win is the climax of a run, so the crowd gets longer to read it.
const WIN_SHOUT_MS = 4000;

adoptFormerData(localStorage);
const leaderboard = createLeaderboard(localStorage);
const element = (id) => document.getElementById(id);
const number = (value) => value.toLocaleString('en-US');
let shoutTimer;

function render() {
  const entries = leaderboard.today().slice(0, ROWS);
  element('scores').replaceChildren(
    ...Array.from({ length: ROWS }, (_, i) => {
      const row = document.createElement('li');
      for (const value of [i + 1, entries[i]?.name ?? '---', entries[i] ? number(entries[i].score) : '']) {
        const cell = document.createElement('span');
        cell.textContent = value;
        row.append(cell);
      }
      return row;
    }),
  );
}

/** Names the next score to beat, which gives the crowd something to cheer for. */
function chase(score) {
  const above = leaderboard.today().filter((entry) => entry.score >= score).at(-1);
  return above ? `${number(above.score - score + 1)} TO PASS ${above.name}` : 'NEW TOP SCORE';
}

function shout(text, style = 'on', duration = SHOUT_MS) {
  element('shout').textContent = text;
  document.body.dataset.shout = style;
  clearTimeout(shoutTimer);
  shoutTimer = setTimeout(() => delete document.body.dataset.shout, duration);
}

new BroadcastChannel('lightsnare.live').addEventListener('message', ({ data }) => {
  if (data.type === 'boss') return shout('WARDEN INBOUND');
  if (data.type === 'won') return shout('WARDEN DEFEATED', 'won', WIN_SHOUT_MS);
  if (data.type === 'loop') {
    if (data.ace) shout(`ACE ×${data.kills}`);
    return;
  }
  document.body.dataset.live = data.playing ? 'on' : 'off';
  if (!data.playing) return;
  element('live-score').textContent = number(data.score);
  element('live-time').textContent = `${data.time}s`;
  element('live-chain').textContent = `×${data.multiplier}   ${data.chain} CHAIN`;
  element('live-chase').textContent = data.boss === null ? chase(data.score) : `WARDEN ${data.boss}/${BOSS_HP}`;
});

const clear = element('clear');
clear.hidden = !new URLSearchParams(location.search).has('operator');
clear.addEventListener('click', () => {
  if (!confirm("Delete all of today's scores? This cannot be undone.")) return;
  leaderboard.clearToday();
  render();
});
addEventListener('storage', render);
setInterval(render, REFRESH_MS);
render();
