import { GATES } from './round.js';
import { callerType, currentRound, phaseDuration } from './session.js';

const WIDTH = 1280;
const HEIGHT = 720;
const LANES = [240, 640, 1040];
const LANE_WIDTH = 340;
const LANE_TOP = 130;
const GATE_Y = 590;
const BUBBLE_MS = 1500;
const BOARD_ROWS = 8;
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const KEY_COLUMNS = 9;
const KEY_SIZE = 104;
const COLORS = {
  text: '#f2f6ff', dim: '#93a4cf', lane: '#141d40', gate: '#3d6bff', raider: '#ff8a3d',
  good: '#3ee6a8', bad: '#ff4f6d', jam: '#d45cff', bubble: '#f2f6ff', ink: '#0a1026',
};

/** Gate at canvas coordinates, or -1. The full lane is the touch target. */
export const gateAt = (x, y) =>
  y < LANE_TOP ? -1 : LANES.findIndex((lane) => Math.abs(x - lane) <= LANE_WIDTH / 2);

const keyCenter = (i) => ({
  x: WIDTH / 2 + ((i % KEY_COLUMNS) - (KEY_COLUMNS - 1) / 2) * KEY_SIZE,
  y: 380 + Math.floor(i / KEY_COLUMNS) * KEY_SIZE,
});

/** On-screen keyboard key at canvas coordinates: a letter, 'DELETE' or undefined. */
export const letterAt = (x, y) =>
  [...LETTERS, 'DELETE'].find((_, i) => {
    const key = keyCenter(i);
    return Math.abs(x - key.x) < KEY_SIZE / 2 && Math.abs(y - key.y) < KEY_SIZE / 2;
  });

export function createView(canvas) {
  const g = canvas.getContext('2d');

  function text(value, x, y, size, color = COLORS.text, align = 'center') {
    g.font = `800 ${size}px system-ui, sans-serif`;
    g.fillStyle = color;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.fillText(value, x, y);
  }

  function box(x, y, w, h, fill, radius = 18) {
    g.fillStyle = fill;
    g.beginPath();
    g.roundRect(x, y, w, h, radius);
    g.fill();
  }

  function raiders(counts, y) {
    counts.forEach((count, gate) => {
      for (let i = 0; i < count; i++) {
        const row = Math.floor(i / 4);
        const inRow = Math.min(4, count - row * 4);
        const x = LANES[gate] + ((i % 4) - (inRow - 1) / 2) * 62;
        const top = y + row * 58;
        g.fillStyle = COLORS.raider;
        g.beginPath();
        g.moveTo(x, top + 24);
        g.lineTo(x - 22, top - 18);
        g.lineTo(x, top - 6);
        g.lineTo(x + 22, top - 18);
        g.fill();
      }
    });
  }

  function lanes(called, target) {
    LANES.forEach((x, gate) => {
      box(x - LANE_WIDTH / 2, LANE_TOP, LANE_WIDTH, HEIGHT - LANE_TOP - 20, COLORS.lane);
      let color = COLORS.gate;
      if (target === gate) color = called === gate ? COLORS.good : COLORS.bad;
      box(x - LANE_WIDTH / 2 + 14, GATE_Y, LANE_WIDTH - 28, 92, color, 14);
      text(`${gate + 1}  ${GATES[gate]}`, x, GATE_Y + 47, 38, target === gate ? COLORS.ink : COLORS.text);
      if (called === gate) {
        g.strokeStyle = COLORS.text;
        g.lineWidth = 7;
        g.beginPath();
        g.roundRect(x - LANE_WIDTH / 2 + 4, GATE_Y - 10, LANE_WIDTH - 8, 112, 20);
        g.stroke();
      }
    });
  }

  function reports({ reports: all }, elapsed) {
    const visible = all.filter((r) => r.at <= elapsed && elapsed < r.at + BUBBLE_MS);
    for (const jammed of [false, true]) {
      LANES.forEach((x, gate) => {
        const report = visible.filter((r) => r.gate === gate && r.jammed === jammed).at(-1);
        if (!report) return;
        const age = elapsed - report.at;
        g.save();
        g.globalAlpha = Math.min(1, (BUBBLE_MS - age) / 400);
        // Separate slots keep a jammed report from covering an honest one.
        g.translate(x, jammed ? 475 : 290);
        const pop = 1 + 0.18 * Math.max(0, 1 - age / 140);
        g.scale(pop, pop);
        if (jammed) {
          g.strokeStyle = COLORS.jam;
          g.lineWidth = 5;
          g.setLineDash([14, 9]);
          g.strokeRect(-130, -55, 260, 110);
          text(`${report.count}`, -65, 3, 68, COLORS.jam);
          text('JAMMED', 45, 3, 30, COLORS.jam);
        } else {
          box(-130, -85, 260, 170, COLORS.bubble, 26);
          text(report.count ? `${report.count}` : 'CLEAR', 0, report.count ? -14 : 0, report.count ? 116 : 60, COLORS.ink);
          if (report.count) text('HERE', 0, 60, 26, COLORS.ink);
        }
        g.restore();
      });
    }
  }

  function moveArrows(moves) {
    moves.forEach(({ from, to, size }, i) => {
      const y = 170 + i * 46;
      const direction = Math.sign(LANES[to] - LANES[from]);
      const start = LANES[from] + direction * 30;
      const end = LANES[to] - direction * 30;
      g.strokeStyle = g.fillStyle = COLORS.raider;
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(start, y);
      g.lineTo(end - direction * 14, y);
      g.stroke();
      g.beginPath();
      g.moveTo(end, y);
      g.lineTo(end - direction * 20, y - 12);
      g.lineTo(end - direction * 20, y + 12);
      g.fill();
      text(`${size}`, start - direction * 24, y, 30, COLORS.raider);
    });
  }

  function header(session) {
    const round = currentRound(session);
    text(`ROUND ${session.index + 1}/${session.rounds.length}`, 70, 45, 30, COLORS.dim, 'left');
    text(`${round.level.raiders} RAIDERS`, WIDTH / 2, 45, 34, COLORS.raider);
    text(`${session.score}`, WIDTH - 70, 45, 46, COLORS.text, 'right');
    if (session.phase !== 'listen') return;
    const left = 1 - session.elapsed / phaseDuration(session);
    box(70, 88, WIDTH - 140, 16, COLORS.lane, 8);
    if (left > 0.01) box(70, 88, (WIDTH - 140) * left, 16, left < 0.25 ? COLORS.bad : COLORS.good, 8);
  }

  function reveal(session) {
    const round = currentRound(session);
    const result = session.results.at(-1);
    lanes(result.gate, round.target);
    moveArrows(round.moves);
    raiders(round.end, 340 + Math.min(1, session.elapsed / 500) * 130);
    const message = result.held
      ? `HELD  +${result.points}`
      : `${result.gate === null ? 'NO CALL' : 'BREACHED'}. THEY WENT ${GATES[round.target]}`;
    text(message, WIDTH / 2, 100, 44, result.held ? COLORS.good : COLORS.bad);
  }

  function title(best) {
    text('SKYCALL', WIDTH / 2, 215, 150);
    text('Your scouts are shouting. Block the right gate.', WIDTH / 2, 335, 38, COLORS.dim);
    text('Call early for points. Wait for the truth.', WIDTH / 2, 390, 38, COLORS.dim);
    text('PRESS SPACE OR TAP', WIDTH / 2, 530, 48, COLORS.good);
    text('Keys 1  2  3  or tap a lane', WIDTH / 2, 600, 28, COLORS.dim);
    if (best) text(`TODAY'S BEST  ${best.name}  ${best.score}`, WIDTH / 2, 75, 36, COLORS.raider);
  }

  function result(session) {
    const type = callerType(session.results);
    text('YOU ARE', WIDTH / 2, 110, 32, COLORS.dim);
    text(type.name, WIDTH / 2, 190, 96, COLORS.good);
    text(type.line, WIDTH / 2, 268, 32, COLORS.dim);
    text(`${session.score}`, WIDTH / 2, 390, 130);
    session.results.forEach(({ held }, i) => {
      box(WIDTH / 2 + (i - session.results.length / 2) * 74 + 7, 485, 60, 60, held ? COLORS.good : COLORS.bad, 12);
      text(held ? '✓' : '✕', WIDTH / 2 + (i - session.results.length / 2) * 74 + 37, 516, 34, COLORS.ink);
    });
    text('SPACE OR TAP TO CONTINUE', WIDTH / 2, 625, 36);
  }

  function initialsEntry(session, initials) {
    text(`${session.score}`, WIDTH / 2, 70, 64, COLORS.good);
    text('ENTER YOUR INITIALS', WIDTH / 2, 135, 32, COLORS.dim);
    for (let i = 0; i < 3; i++) {
      const x = WIDTH / 2 + (i - 1) * 120;
      box(x - 50, 180, 100, 120, i === initials.length ? COLORS.gate : COLORS.lane);
      text(initials[i] ?? '', x, 244, 84);
    }
    [...LETTERS, '⌫'].forEach((letter, i) => {
      const { x, y } = keyCenter(i);
      box(x - 47, y - 47, 94, 94, COLORS.lane, 14);
      text(letter, x, y + 2, 48);
    });
  }

  function board(entries, rank) {
    text("TODAY'S TOP CALLERS", WIDTH / 2, 60, 50, COLORS.good);
    const rows = entries.slice(0, BOARD_ROWS).map((entry, i) => ({ ...entry, place: i }));
    // A player outside the top rows still sees their own place, in the last row.
    if (rank >= BOARD_ROWS) rows[BOARD_ROWS - 1] = { ...entries[rank], place: rank };
    rows.forEach(({ name, score, place }, i) => {
      const y = 145 + i * 64;
      box(290, y - 28, 700, 56, place === rank ? COLORS.gate : COLORS.lane, 12);
      text(`${place + 1}`, 330, y + 2, 34, place === rank ? COLORS.text : COLORS.dim, 'left');
      text(name, WIDTH / 2, y + 2, 38);
      text(`${score}`, 950, y + 2, 38, COLORS.text, 'right');
    });
    if (rows.length === 0) text('NO SCORES YET', WIDTH / 2, 340, 44, COLORS.dim);
    text('SPACE OR TAP TO PLAY AGAIN', WIDTH / 2, 680, 34);
  }

  function play(session) {
    header(session);
    if (session.phase === 'reveal') return reveal(session);
    lanes(null, null);
    const round = currentRound(session);
    if (session.phase === 'intro') {
      box(90, 280, WIDTH - 180, 150, COLORS.bubble);
      text(round.level.tip ?? `ROUND ${session.index + 1}`, WIDTH / 2, 357, 44, COLORS.ink);
    } else if (session.phase === 'glimpse') raiders(round.start, 270);
    else reports(round, session.elapsed);
  }

  return function render({ screen, session, initials, scores, rank }) {
    g.fillStyle = COLORS.ink;
    g.fillRect(0, 0, WIDTH, HEIGHT);
    if (screen === 'title') title(scores[0]);
    else if (screen === 'play') play(session);
    else if (screen === 'result') result(session);
    else if (screen === 'initials') initialsEntry(session, initials);
    else board(scores, rank);
  };
}
