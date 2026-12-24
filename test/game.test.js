import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRandom } from '../src/random.js';
import { LEVELS, createRound, knownCounts, leader } from '../src/round.js';
import { PHASE_MS, advance, call, callerType, createSession, currentRound } from '../src/session.js';

const SAMPLES = 2000;
const sample = (level, seed = 1) => {
  const random = createRandom(seed);
  return Array.from({ length: SAMPLES }, () => createRound(level, random));
};

LEVELS.forEach((level, i) => {
  test(`round ${i + 1}: honest reports always identify the target in time`, () => {
    for (const round of sample(level)) {
      const last = round.reports.at(-1).at;
      assert.equal(leader(knownCounts(round, last)), round.target);
      assert.ok(last <= level.listenMs * 0.75 + 1e-6);
      assert.equal(round.end.reduce((a, b) => a + b), level.raiders);
      assert.equal(round.reports.filter((r) => r.jammed).length, level.jams);
    }
  });

  test(`round ${i + 1}: reports are at least 400 ms apart`, () => {
    const round = createRound(level, createRandom(1));
    round.reports.slice(1).forEach((r, j) => assert.ok(r.at - round.reports[j].at >= 400));
  });
});

test('shortcuts that skip listening are unreliable once raiders move twice', () => {
  const shortcuts = {
    'first leader': (round) => leader(round.start),
    'last arrival': (round) => round.moves.at(-1).to,
    'last honest report': (round) => round.reports.filter((r) => !r.jammed).at(-1).gate,
    'largest number heard': (round) => round.reports.reduce((a, b) => (b.count >= a.count ? b : a)).gate,
  };
  for (const level of LEVELS.filter((l) => l.moves > 1)) {
    const rounds = sample(level);
    for (const [name, pick] of Object.entries(shortcuts)) {
      const rate = rounds.filter((round) => pick(round) === round.target).length / SAMPLES;
      assert.ok(rate < 0.7, `${name} wins ${rate} with ${level.moves} moves, ${level.jams} jams`);
    }
  }
});

test('each gate is the target about equally often', () => {
  for (const level of LEVELS) {
    const hits = [0, 0, 0];
    for (const round of sample(level)) hits[round.target]++;
    for (const n of hits) assert.ok(Math.abs(n / SAMPLES - 1 / 3) < 0.05, String(hits));
  }
});

const toListen = (session) => {
  while (session.phase !== 'listen') advance(session, 10);
};

test('an earlier correct call scores more; a wrong call scores nothing and ends the streak', () => {
  const early = createSession(7);
  const late = createSession(7);
  toListen(early);
  toListen(late);
  advance(late, 3000);
  call(early, currentRound(early).target);
  call(late, currentRound(late).target);
  assert.ok(early.score > late.score && late.score >= 100);
  toListen(early);
  const before = early.score;
  call(early, (currentRound(early).target + 1) % 3);
  assert.equal(early.score, before);
  assert.equal(early.streak, 0);
});

test('calls outside the listening phase are rejected, including a second call', () => {
  const session = createSession(3);
  assert.equal(call(session, 0), false);
  toListen(session);
  assert.equal(call(session, 0), true);
  assert.equal(call(session, 1), false);
  assert.equal(session.results.length, 1);
});

test('an unattended session finishes by itself with zero points, within two minutes', () => {
  const session = createSession(5);
  let ms = 0;
  while (session.phase !== 'done') {
    advance(session, 50);
    ms += 50;
  }
  assert.equal(session.results.length, LEVELS.length);
  assert.equal(session.score, 0);
  assert.ok(ms < 120_000, `${ms} ms`);
});

test('one large time step delivers the same events as many small ones', () => {
  const run = (step) => {
    const session = createSession(11);
    const events = [];
    for (let ms = 0; ms < 60_000; ms += step) events.push(...advance(session, step));
    return events;
  };
  assert.deepEqual(run(60_000), run(20));
});

test('caller type separates accuracy from speed', () => {
  const results = (held, calledAt) => Array(8).fill({ held, calledAt });
  const names = [[true, 0.3], [true, 0.9], [false, 0.3], [false, 0.9]].map((a) => callerType(results(...a)).name);
  assert.equal(new Set(names).size, 4);
});

test('phase durations are positive', () => {
  for (const ms of Object.values(PHASE_MS)) assert.ok(ms > 0);
});
