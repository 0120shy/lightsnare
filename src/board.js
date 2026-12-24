import { createLeaderboard } from './leaderboard.js';

const ROWS = 10;
// Storage events cover new scores; the timer only rolls the board over at midnight.
const REFRESH_MS = 30_000;

const leaderboard = createLeaderboard(localStorage);
const list = document.querySelector('#scores');
const clear = document.querySelector('#clear');

function render() {
  const entries = leaderboard.today().slice(0, ROWS);
  list.replaceChildren(
    ...Array.from({ length: ROWS }, (_, i) => {
      const row = document.createElement('li');
      for (const value of [i + 1, entries[i]?.name ?? '---', entries[i]?.score ?? '']) {
        const cell = document.createElement('span');
        cell.textContent = value;
        row.append(cell);
      }
      return row;
    }),
  );
}

clear.hidden = !new URLSearchParams(location.search).has('operator');
clear.addEventListener('click', () => {
  if (!confirm("Delete all of today's scores? This cannot be undone.")) return;
  leaderboard.clearToday();
  render();
});
addEventListener('storage', render);
setInterval(render, REFRESH_MS);
render();
