import { randomInt } from './random.js';

export const GATES = ['LEFT', 'MID', 'RIGHT'];

// One new rule per round for the first three rounds, then rising pressure.
export const LEVELS = [
  { raiders: 4, moves: 0, jams: 0, listenMs: 5000, tip: 'BLOCK THE GATE WITH THE MOST RAIDERS' },
  { raiders: 5, moves: 1, jams: 0, listenMs: 6000, tip: 'RAIDERS MOVE. TRUST THE LATEST REPORT' },
  { raiders: 5, moves: 1, jams: 1, listenMs: 6500, tip: 'JAMMED REPORTS LIE. IGNORE THEM' },
  { raiders: 6, moves: 2, jams: 0, listenMs: 6000 },
  { raiders: 6, moves: 2, jams: 1, listenMs: 6000 },
  { raiders: 7, moves: 2, jams: 1, listenMs: 5500 },
  { raiders: 7, moves: 3, jams: 1, listenMs: 6500 },
  { raiders: 8, moves: 3, jams: 2, listenMs: 6500, tip: 'FINAL ROUND. DOUBLE POINTS', multiplier: 2 },
];

const FIRST_REPORT_MS = 350;
// Leaves the last quarter of the window for a decision based on complete information.
const LAST_REPORT_FRACTION = 0.75;
// Strictly between 0 and 1, so that "never the first leader", "always the last arrival" and
// "always the largest number heard" all fail often enough to be worse than listening.
const LEADER_CHANGE_CHANCE = 0.7;
const LAST_ARRIVAL_WINS_CHANCE = 0.55;
const PEAK_DISPERSES_CHANCE = 0.8;

/** Index of the single largest count, or -1 when the largest count is shared. */
export function leader(counts) {
  const max = Math.max(...counts);
  return counts.indexOf(max) === counts.lastIndexOf(max) ? counts.indexOf(max) : -1;
}

function deploy(raiders, random) {
  const counts = [0, 0, 0];
  for (let i = 0; i < raiders; i++) counts[randomInt(random, 0, 2)]++;
  return counts;
}

function simulate(level, random) {
  const states = [deploy(level.raiders, random)];
  const moves = [];
  for (let i = 0; i < level.moves; i++) {
    const counts = [...states.at(-1)];
    const occupied = [0, 1, 2].filter((gate) => counts[gate] > 0);
    const from = occupied[randomInt(random, 0, occupied.length - 1)];
    const to = (from + randomInt(random, 1, 2)) % 3;
    const size = randomInt(random, 1, counts[from]);
    counts[from] -= size;
    counts[to] += size;
    moves.push({ from, to, size });
    states.push(counts);
  }
  return { states, moves };
}

/** Gate where the largest group arrived; the later arrival wins a tie. */
function peakGate({ states, moves }) {
  let peak = moves[0].to;
  let size = 0;
  moves.forEach(({ to }, i) => {
    if (states[i + 1][to] >= size) [peak, size] = [to, states[i + 1][to]];
  });
  return peak;
}

function createScenario(level, random) {
  const leaderChanges = random() < LEADER_CHANGE_CHANCE;
  const lastArrivalWins = random() < LAST_ARRIVAL_WINS_CHANCE;
  // Only combined with a winning last arrival; the opposite pairing is rarely possible.
  const peakDisperses = lastArrivalWins && random() < PEAK_DISPERSES_CHANCE;
  for (;;) {
    const scenario = simulate(level, random);
    const first = leader(scenario.states[0]);
    const target = leader(scenario.states.at(-1));
    if (first < 0 || target < 0) continue;
    if (level.moves > 0 && (first !== target) !== leaderChanges) continue;
    if (level.moves > 1 && (scenario.moves.at(-1).to === target) !== lastArrivalWins) continue;
    if (level.moves > 1 && peakDisperses && peakGate(scenario) === target) continue;
    return { ...scenario, target };
  }
}

function createReports({ states, moves }, level, random) {
  const reports = [];
  // With several moves the opening glimpse is the only source for the starting counts.
  if (level.moves < 2) {
    states[0].forEach((count, gate) => reports.push({ gate, count, jammed: false, state: 0 }));
  }
  moves.forEach(({ from, to }, i) => {
    const pair = random() < 0.5 ? [from, to] : [to, from];
    for (const gate of pair) {
      reports.push({ gate, count: states[i + 1][gate], jammed: false, state: i + 1 });
    }
  });
  for (let i = 0; i < level.jams; i++) {
    const index = randomInt(random, 1, reports.length);
    const counts = states[reports[index - 1].state];
    const max = Math.max(...counts);
    const weaker = [0, 1, 2].filter((gate) => counts[gate] < max);
    reports.splice(index, 0, {
      gate: weaker[randomInt(random, 0, weaker.length - 1)],
      count: Math.min(level.raiders, max + 1),
      jammed: true,
      state: reports[index - 1].state,
    });
  }
  const span = level.listenMs * LAST_REPORT_FRACTION - FIRST_REPORT_MS;
  return reports.map((report, i) => ({
    ...report,
    at: FIRST_REPORT_MS + (span * i) / (reports.length - 1),
  }));
}

export function createRound(level, random) {
  const scenario = createScenario(level, random);
  return {
    level,
    start: scenario.states[0],
    end: scenario.states.at(-1),
    moves: scenario.moves,
    target: scenario.target,
    reports: createReports(scenario, level, random),
  };
}

/** Counts a player can know at a given time: the glimpse, updated by every honest report. */
export function knownCounts(round, atMs) {
  const counts = [...round.start];
  for (const report of round.reports) {
    if (report.at <= atMs && !report.jammed) counts[report.gate] = report.count;
  }
  return counts;
}
