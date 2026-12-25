import { createRandom } from './random.js';
import { GATES } from './round.js';
import { callerType, currentRound, phaseDuration } from './session.js';

// Logical size. All drawing and hit testing use these units at any screen resolution.
export const WIDTH = 1280;
const HEIGHT = 720;
const LANES = [240, 640, 1040];
const LANE_WIDTH = 340;
const LANE_TOP = 130;
const GATE_Y = 590;
const GATE_HEIGHT = 92;
// Vertical bands inside a lane, top to bottom, so that nothing covers anything else:
// jammed panel, honest bubble, scout, gate. Raiders use the panel and bubble bands.
const JAM_Y = 195;
const BUBBLE_Y = 345;
const GLIMPSE_Y = 250;
const REVEAL_Y = 318;
const BUBBLE_MS = 1500;
const TALK_MS = 700;
const BOARD_ROWS = 8;
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const KEY_COLUMNS = 9;
const KEY_SIZE = 104;
const COLORS = {
  text: '#f2f6ff', dim: '#aebbe0', lane: '#141d40', accent: '#3d6bff', raider: '#ff8a3d',
  good: '#3ee6a8', bad: '#ff4f6d', jam: '#d45cff', bubble: '#f2f6ff', ink: '#0a1026',
  gate: '#36406f', gateTrim: '#7f8cc4', window: '#ffe2a0', windowOff: '#20294f',
};

// The reveal lasts 2600 ms; effects end by 900 ms and leave the rest for reading the result.
const BOLT_MS = 350;
const IMPACT_MS = 500;
const EFFECT_MS = 400;
const SHAKE_PX = 4;
const SKY_MARGIN = 8;

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (t) => Math.min(1, Math.max(0, t));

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

function paintSky(g) {
  const random = createRandom(9);
  const sky = g.createLinearGradient(0, 0, 0, HEIGHT);
  sky.addColorStop(0, '#070b1f');
  sky.addColorStop(0.55, '#1b1f52');
  sky.addColorStop(1, '#4b3a7c');
  g.fillStyle = sky;
  g.fillRect(-SKY_MARGIN, -SKY_MARGIN, WIDTH + 2 * SKY_MARGIN, HEIGHT + 2 * SKY_MARGIN);

  g.fillStyle = COLORS.text;
  for (let i = 0; i < 130; i++) {
    g.globalAlpha = 0.25 + random() * 0.6;
    g.beginPath();
    g.arc(random() * WIDTH, random() * 430, 0.7 + random() * 1.3, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;

  g.fillStyle = '#e9e6f5';
  g.beginPath();
  g.arc(1130, 176, 42, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#cfcce6';
  for (const [x, y, r] of [[1115, 165, 9], [1144, 187, 12], [1121, 196, 6]]) {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }

  // The skyline is low in the middle, which keeps title text on open sky.
  for (const [color, lift, lit] of [['#252a5e', 50, 0.15], ['#12183a', 0, 0.35]]) {
    for (let x = -SKY_MARGIN; x < WIDTH + SKY_MARGIN;) {
      const width = 38 + random() * 46;
      const edge = Math.abs(x + width / 2 - WIDTH / 2) / (WIDTH / 2);
      const top = 590 - lift - 220 * edge ** 1.6 - random() * 45;
      g.fillStyle = color;
      g.fillRect(x, top, width + 1, HEIGHT);
      const roof = random();
      if (roof < 0.25) {
        // Water tower
        g.fillRect(x + width / 2 - 12, top - 26, 24, 18);
        g.fillRect(x + width / 2 - 9, top - 10, 3, 10);
        g.fillRect(x + width / 2 + 6, top - 10, 3, 10);
        g.beginPath();
        g.moveTo(x + width / 2 - 14, top - 26);
        g.lineTo(x + width / 2, top - 36);
        g.lineTo(x + width / 2 + 14, top - 26);
        g.fill();
      } else if (roof < 0.5) g.fillRect(x + width / 2, top - 30, 3, 30);
      g.fillStyle = COLORS.window;
      for (let wy = top + 12; wy < HEIGHT; wy += 18) {
        for (let wx = x + 8; wx < x + width - 10; wx += 13) {
          if (random() > lit) continue;
          g.globalAlpha = 0.25 + random() * 0.45;
          g.fillRect(wx, wy, 5, 8);
        }
      }
      g.globalAlpha = 1;
      x += width;
    }
  }
}

/** One horizontally repeating cloud bank, WIDTH wide. */
function cloudPainter(seed, color, height) {
  return (g) => {
    const random = createRandom(seed);
    g.fillStyle = color;
    g.fillRect(0, height * 0.6, WIDTH, height);
    for (let i = 0; i < 26; i++) {
      const x = (i / 26) * WIDTH;
      const rx = 50 + random() * 60;
      const ry = height * (0.2 + random() * 0.3);
      for (const wrap of [-WIDTH, 0, WIDTH]) {
        g.beginPath();
        g.ellipse(x + wrap, height * 0.6, rx, ry, 0, 0, Math.PI * 2);
        g.fill();
      }
    }
  };
}

const LAYERS = {
  sky: { x: -SKY_MARGIN, y: -SKY_MARGIN, w: WIDTH + 2 * SKY_MARGIN, h: HEIGHT + 2 * SKY_MARGIN, paint: paintSky },
  farClouds: { x: 0, y: 0, w: WIDTH, h: 120, paint: cloudPainter(3, '#4a4585', 120) },
  nearClouds: { x: 0, y: 0, w: WIDTH, h: 90, paint: cloudPainter(5, '#686bab', 90) },
  cover: { x: 0, y: 0, w: WIDTH, h: 90, paint: cloudPainter(8, '#2c3566', 90) },
};

export function createView(canvas) {
  const g = canvas.getContext('2d');
  let layers = {};
  let scale = 0;

  /** Matches the backing store to the displayed size; covers resize, zoom and monitor changes. */
  function fitToDisplay() {
    const width = Math.max(1, Math.round(canvas.getBoundingClientRect().width * devicePixelRatio));
    const height = Math.max(1, Math.round((width * HEIGHT) / WIDTH));
    if (canvas.width !== width || canvas.height !== height || !scale) {
      canvas.width = width;
      canvas.height = height;
      scale = width / WIDTH;
      // Gradients, windows and clouds are too many paths to repeat in every frame.
      layers = Object.fromEntries(Object.entries(LAYERS).map(([name, { x, y, w, h, paint }]) => {
        const image = document.createElement('canvas');
        image.width = Math.ceil(w * scale);
        image.height = Math.ceil(h * scale);
        const context = image.getContext('2d');
        context.scale(image.width / w, image.height / h);
        context.translate(-x, -y);
        paint(context);
        return [name, image];
      }));
    }
    g.setTransform(width / WIDTH, 0, 0, height / HEIGHT, 0, 0);
  }

  function layer(name, dx = 0, dy = 0) {
    const { x, y, w, h } = LAYERS[name];
    g.drawImage(layers[name], x + dx, y + dy, w, h);
  }

  function drift(name, y, speed, clock) {
    // Whole device pixels keep the seam between the two copies invisible.
    const x = Math.round(((clock * speed) % WIDTH) * scale) / scale;
    layer(name, x, y);
    layer(name, x - WIDTH, y);
  }

  function backdrop(clock, shake) {
    layer('sky', Math.sin(shake * 40) * shake * SHAKE_PX, Math.cos(shake * 31) * shake * SHAKE_PX);
    drift('farClouds', 600, 0.006, clock);
    drift('nearClouds', 650, 0.012, clock);
  }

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

  /** Draws a shape from a list of points with a dark outline that separates it from any background. */
  function shape(fill, points, outline = 5) {
    g.beginPath();
    points.forEach(([x, y]) => g.lineTo(x, y));
    g.closePath();
    paint(fill, outline);
  }

  function oval(fill, x, y, rx, ry = rx, outline = 5) {
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    paint(fill, outline);
  }

  function paint(fill, outline) {
    if (outline) {
      g.strokeStyle = COLORS.ink;
      g.lineWidth = outline;
      g.lineJoin = 'round';
      g.stroke();
    }
    g.fillStyle = fill;
    g.fill();
  }

  function raider(x, y) {
    shape(COLORS.raider, [[x, y + 23], [x - 26, y - 13], [x - 12, y - 8], [x, y - 21], [x + 12, y - 8], [x + 26, y - 13]], 4);
    shape(COLORS.ink, [[x - 8, y], [x + 8, y], [x, y + 8]], 0);
  }

  /** Rows of up to four, split into pairs, so that eight read as 2+2 over 2+2. */
  function raiders(counts, y) {
    counts.forEach((count, gate) => {
      for (let i = 0; i < count; i++) {
        const row = Math.floor(i / 4);
        const inRow = Math.min(4, count - row * 4);
        const offset = (i % 4) - (inRow - 1) / 2;
        const pairGap = inRow === 4 ? Math.sign(offset) * 11 : 0;
        raider(LANES[gate] + offset * 62 + pairGap, y + row * 62);
      }
    });
  }

  function face(x, y, skin, radius, talking, clock) {
    oval(skin, x, y, radius);
    oval(COLORS.ink, x - 5, y - 2, 2, 2.5, 0);
    oval(COLORS.ink, x + 5, y - 2, 2, 2.5, 0);
    const open = talking ? 1.5 + 3.5 * Math.abs(Math.sin(clock / 70)) : 1;
    oval(COLORS.ink, x, y + 6, 4, open, 0);
  }

  // Each scout stands on y = 0 and has its own silhouette, so color is not needed to tell them apart.
  const SCOUTS = [
    function lookout({ talking, cheering, clock }) {
      const coat = '#ffd84d';
      shape(coat, [[-15, -68], [15, -68], [25, 0], [-25, 0]]);
      if (cheering) {
        shape(coat, [[-14, -64], [-36, -98], [-27, -102], [-8, -66]]);
        shape(coat, [[14, -64], [36, -98], [27, -102], [8, -66]]);
      } else if (!talking) {
        shape(coat, [[-15, -64], [-27, -28], [-18, -26], [-10, -56]]);
        shape(coat, [[15, -64], [27, -28], [18, -26], [10, -56]]);
      }
      face(0, -80, '#a56a43', 14, talking, clock);
      if (talking) {
        shape(coat, [[-15, -62], [-31, -66], [-15, -78], [-11, -70]]);
        shape(coat, [[15, -62], [31, -66], [15, -78], [11, -70]]);
      }
      shape(coat, [[-17, -92], [-12, -110], [12, -110], [17, -92]]);
      oval(coat, 0, -92, 36, 5);
    },
    function listener({ talking, cheering, clock }) {
      const suit = '#5cb8ff';
      const lift = cheering ? -26 : 0;
      shape(suit, [[-40, -46], [-58, -28 + lift], [-50, -20 + lift], [-34, -32]]);
      shape(suit, [[40, -46], [58, -28 + lift], [50, -20 + lift], [34, -32]]);
      oval(suit, 0, -36, 45, 36);
      for (const side of [-1, 1]) {
        shape('#dbe6ff', [[side * 15, -86], [side * 50, -106], [side * 50, -62], [side * 15, -76]]);
        oval('#8f9bd6', side * 50, -84, 6, 22, 4);
      }
      face(0, -80, '#f0c8a0', 18, talking, clock);
      g.strokeStyle = '#dbe6ff';
      g.lineWidth = 5;
      g.beginPath();
      g.arc(0, -80, 20, Math.PI * 1.1, Math.PI * 1.9);
      g.stroke();
    },
    function runner({ talking, cheering, clock }) {
      const wool = '#f4ecdc';
      const wave = Math.sin(clock / (talking || cheering ? 80 : 320)) * 6;
      shape('#8f9bd6', [[8, -46], [36, -52 + wave], [62, -44 - wave], [62, -30 - wave], [36, -38 + wave], [8, -34]]);
      shape(wool, [[-14, -42], [14, -42], [21, 0], [-21, 0]]);
      if (cheering) {
        shape(wool, [[-12, -38], [-32, -64], [-24, -69], [-7, -42]]);
        shape(wool, [[12, -38], [32, -64], [24, -69], [7, -42]]);
      }
      face(0, -56, '#d99e73', 15, talking, clock);
      shape(wool, [[-17, -64], [0, -102], [17, -64]]);
      shape('#8f9bd6', [[-18, -70], [18, -70], [18, -61], [-18, -61]], 4);
      oval('#8f9bd6', 0, -103, 7);
    },
  ];

  function scout(gate, x, y, { talking = false, cheering = false, clock }) {
    const hop = talking || cheering ? Math.abs(Math.sin(clock / [150, 190, 110][gate])) * [3, 5, 7][gate] : 0;
    g.save();
    g.translate(x, y - hop);
    SCOUTS[gate]({ talking, cheering, clock });
    g.restore();
  }

  function lanes() {
    g.globalAlpha = 0.86;
    // The panel continues past the screen edge because a tap down to that edge counts for the lane.
    LANES.forEach((x) => box(x - LANE_WIDTH / 2, LANE_TOP, LANE_WIDTH, HEIGHT, COLORS.lane));
    g.globalAlpha = 1;
  }

  function gates(called, target, dark = false) {
    LANES.forEach((x, gate) => {
      const left = x - LANE_WIDTH / 2 + 14;
      const isTarget = target === gate;
      let color = COLORS.gate;
      if (isTarget) color = called === gate ? COLORS.good : COLORS.bad;
      for (const side of [-1, 1]) {
        const px = x + side * 141;
        box(px - 15, GATE_Y - 34, 30, 60, COLORS.gate, 6);
        g.fillStyle = isTarget && dark ? COLORS.windowOff : COLORS.window;
        g.fillRect(px - 7, GATE_Y - 24, 5, 10);
        g.fillRect(px + 2, GATE_Y - 24, 5, 10);
      }
      box(left, GATE_Y, LANE_WIDTH - 28, GATE_HEIGHT, color, 14);
      if (!isTarget) {
        g.strokeStyle = COLORS.gateTrim;
        g.lineWidth = 3;
        g.beginPath();
        g.roundRect(left + 6, GATE_Y + 6, LANE_WIDTH - 40, GATE_HEIGHT - 12, 9);
        g.stroke();
      }
      text(`${gate + 1}  ${GATES[gate]}`, x, GATE_Y + 47, 40, isTarget ? COLORS.ink : COLORS.text);
      if (called === gate) {
        g.strokeStyle = COLORS.text;
        g.lineWidth = 7;
        g.beginPath();
        g.roundRect(x - LANE_WIDTH / 2 + 4, GATE_Y - 10, LANE_WIDTH - 8, GATE_HEIGHT + 20, 20);
        g.stroke();
      }
    });
  }

  function cracks(x) {
    g.strokeStyle = COLORS.ink;
    g.lineWidth = 6;
    g.lineJoin = 'miter';
    for (const side of [-1, 1]) {
      g.beginPath();
      for (const [dx, dy] of [[104, 0], [122, 24], [106, 44], [128, 66], [114, GATE_HEIGHT]]) {
        g.lineTo(x + side * dx, GATE_Y + dy);
      }
      g.moveTo(x + side * 122, GATE_Y + 24);
      g.lineTo(x + side * 150, GATE_Y + 34);
      g.stroke();
    }
  }

  /** Bolts fall beside the scout, then the gate throws them back or breaks. */
  function impact(x, held, elapsed) {
    if (elapsed >= BOLT_MS && elapsed < IMPACT_MS) {
      const y = lerp(430, GATE_Y - 30, (elapsed - BOLT_MS) / (IMPACT_MS - BOLT_MS));
      for (const side of [-1, 1]) box(x + side * 95 - 4, y, 8, 30, COLORS.raider, 4);
    }
    const t = (elapsed - IMPACT_MS) / EFFECT_MS;
    if (t < 0 || t >= 1) return;
    g.save();
    g.globalAlpha = 1 - t;
    if (held) {
      g.strokeStyle = COLORS.good;
      for (const delay of [0, 0.25]) {
        if (t < delay) continue;
        g.lineWidth = 10 * (1 - t) + 2;
        g.beginPath();
        g.arc(x, GATE_Y, 40 + 115 * (t - delay), Math.PI, Math.PI * 2);
        g.stroke();
      }
    } else {
      for (let i = 0; i < 6; i++) {
        g.globalAlpha = 0.5 * (1 - t);
        oval(COLORS.bad, x + (i - 2.5) * 48, GATE_Y - 100 * t, 10 + (i * 7) % 12 + 18 * t, undefined, 0);
      }
      g.globalAlpha = 1 - t;
    }
    for (let i = 0; i < 12; i++) {
      const side = i % 2 ? 1 : -1;
      // Fixed multipliers scatter the pieces and keep every replay of a frame identical.
      const px = x + side * (55 + (i * 29) % 70 + 30 * t);
      const py = GATE_Y - (90 + (i * 71) % 130) * t + 120 * t * t;
      if (held) box(px - 4, py - 4, 9, 9, COLORS.text, 4);
      else shape(COLORS.gateTrim, [[px - 8, py + 5], [px + 2, py - 8], [px + 9, py + 6]], 3);
    }
    g.restore();
  }

  function reports(visible, elapsed, clock) {
    for (const report of visible) {
      const { jammed, count } = report;
      const age = elapsed - report.at;
      g.save();
      g.globalAlpha = Math.min(1, (BUBBLE_MS - age) / 400);
      // Separate slots keep a jammed report from covering an honest one.
      g.translate(LANES[report.gate], jammed ? JAM_Y : BUBBLE_Y);
      const pop = 1 + 0.18 * Math.max(0, 1 - age / 140);
      g.scale(pop, pop);
      if (jammed) {
        box(-145, -45, 290, 90, COLORS.ink, 0);
        g.fillStyle = '#4a2466';
        for (let i = 0; i < 5; i++) g.fillRect(-145, -43 + ((i * 19 + clock / 12) % 84), 290, 3);
        g.strokeStyle = COLORS.jam;
        g.lineWidth = 5;
        g.setLineDash([14, 9]);
        g.strokeRect(-145, -45, 290, 90);
        text(`${count}`, -100, 3, 72, COLORS.jam);
        text('JAMMED', 42, 3, 38, COLORS.jam);
      } else {
        // One path for bubble and tail, so that their overlap does not show while fading.
        g.fillStyle = COLORS.bubble;
        g.beginPath();
        g.roundRect(-130, -85, 260, 170, 26);
        g.moveTo(20, 80);
        g.lineTo(0, 100);
        g.lineTo(-20, 80);
        g.fill();
        text(count ? `${count}` : 'CLEAR', 0, count ? -16 : 0, count ? 132 : 66, COLORS.ink);
        if (count) text('HERE', 0, 58, 36, COLORS.ink);
      }
      g.restore();
    }
  }

  /** The newest report per gate and kind that is still on screen. */
  const visibleReports = (all, elapsed) =>
    all.filter((r, i) => r.at <= elapsed && elapsed < r.at + BUBBLE_MS
      && !all.some((s, j) => j > i && s.gate === r.gate && s.jammed === r.jammed && s.at <= elapsed));

  function moveArrows(moves) {
    moves.forEach(({ from, to, size }, i) => {
      const y = 158 + i * 40;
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

  function reveal(session, clock) {
    const round = currentRound(session);
    const { gate: called, held, points } = session.results.at(-1);
    const { elapsed } = session;
    const struck = elapsed >= IMPACT_MS;
    const broken = struck && !held;
    lanes();
    LANES.forEach((x, gate) => {
      // Behind the broken gate, only the head stays visible.
      const y = broken && gate === round.target ? GATE_Y + 48 : GATE_Y;
      scout(gate, x, y, { cheering: struck && held, clock });
    });
    gates(called, round.target, broken);
    if (broken) cracks(LANES[round.target]);
    moveArrows(round.moves);
    const recoil = held ? 14 * Math.sin(Math.PI * clamp01((elapsed - IMPACT_MS) / EFFECT_MS)) : 0;
    raiders(round.end, REVEAL_Y - 24 * (1 - clamp01(elapsed / IMPACT_MS)) - recoil);
    impact(LANES[round.target], held, elapsed);
    const message = held
      ? `HELD  +${points}`
      : `${called === null ? 'NO CALL' : 'BREACHED'}. THEY WENT ${GATES[round.target]}`;
    text(message, WIDTH / 2, 100, 44, held ? COLORS.good : COLORS.bad);
  }

  function title(best, clock) {
    text('SKYCALL', WIDTH / 2, 190, 150);
    text('Your scouts are shouting. Block the right gate.', WIDTH / 2, 295, 38, COLORS.dim);
    text('Call early for points. Wait for the truth.', WIDTH / 2, 347, 38, COLORS.dim);
    text('PRESS SPACE OR TAP', WIDTH / 2, 435, 48, COLORS.good);
    text('Keys 1  2  3  or tap a lane', WIDTH / 2, 492, 28);
    LANES.forEach((x, gate) => {
      box(x - 90, 676, 180, 60, COLORS.gate, 10);
      scout(gate, x, 676, { clock });
    });
    if (best) text(`TODAY'S BEST  ${best.name}  ${best.score}`, WIDTH / 2, 65, 36, COLORS.raider);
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
      box(x - 50, 180, 100, 120, i === initials.length ? COLORS.accent : COLORS.lane);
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
      box(290, y - 28, 700, 56, place === rank ? COLORS.accent : COLORS.lane, 12);
      text(`${place + 1}`, 330, y + 2, 34, place === rank ? COLORS.text : COLORS.dim, 'left');
      text(name, WIDTH / 2, y + 2, 38);
      text(`${score}`, 950, y + 2, 38, COLORS.text, 'right');
    });
    if (rows.length === 0) text('NO SCORES YET', WIDTH / 2, 340, 44, COLORS.dim);
    text('SPACE OR TAP TO PLAY AGAIN', WIDTH / 2, 680, 34);
  }

  function play(session, clock) {
    header(session);
    if (session.phase === 'reveal') return reveal(session, clock);
    const round = currentRound(session);
    const { phase, elapsed } = session;
    const visible = phase === 'listen' ? visibleReports(round.reports, elapsed) : [];
    lanes();
    if (phase === 'listen') {
      // Clouds close over the raiders: from here on only the scouts can see them.
      g.save();
      g.beginPath();
      LANES.forEach((x) => g.roundRect(x - LANE_WIDTH / 2, LANE_TOP, LANE_WIDTH, 90, [18, 18, 0, 0]));
      g.clip();
      g.globalAlpha = clamp01(elapsed / 250);
      g.translate(0, LANE_TOP + 90);
      g.scale(1, -1);
      drift('cover', 0, 0.02, clock);
      g.restore();
    }
    LANES.forEach((x, gate) => {
      // Scouts react only to their own honest report, never to the answer.
      const talking = visible.some((r) => r.gate === gate && !r.jammed && elapsed - r.at < TALK_MS);
      scout(gate, x, GATE_Y, { talking, clock });
    });
    gates(null, null);
    if (phase === 'intro') {
      box(90, 280, WIDTH - 180, 150, COLORS.bubble);
      text(round.level.tip ?? `ROUND ${session.index + 1}`, WIDTH / 2, 357, 44, COLORS.ink);
    } else if (phase === 'glimpse') raiders(round.start, GLIMPSE_Y);
    else reports(visible, elapsed, clock);
  }

  function shakeAmount({ screen, session }) {
    if (screen !== 'play' || session.phase !== 'reveal' || session.elapsed < IMPACT_MS) return 0;
    return clamp01(1 - (session.elapsed - IMPACT_MS) / EFFECT_MS);
  }

  return function render(state) {
    const { screen, session, initials, scores, rank } = state;
    // Decorative motion only; everything that carries information follows session.elapsed.
    const clock = performance.now();
    fitToDisplay();
    backdrop(clock, shakeAmount(state));
    if (screen === 'title') return title(scores[0], clock);
    if (screen === 'play') return play(session, clock);
    g.globalAlpha = 0.72;
    box(0, 0, WIDTH, HEIGHT, COLORS.ink, 0);
    g.globalAlpha = 1;
    if (screen === 'result') result(session);
    else if (screen === 'initials') initialsEntry(session, initials);
    else board(scores, rank);
  };
}
