import { createRandom } from './random.js';
import { LEVELS, createRound } from './round.js';

export const PHASE_MS = { intro: 900, introWithTip: 2200, glimpse: 1100, reveal: 2600 };

const BASE_POINTS = 100;
const MAX_SPEED_POINTS = 100;
const STREAK_POINTS = 20;
const MAX_STREAK_POINTS = 100;

export function createSession(seed) {
  const random = createRandom(seed);
  return {
    rounds: LEVELS.map((level) => createRound(level, random)),
    index: 0,
    phase: 'intro',
    elapsed: 0,
    score: 0,
    streak: 0,
    results: [],
  };
}

export const currentRound = (session) => session.rounds[session.index];

export function phaseDuration(session) {
  const { level } = currentRound(session);
  if (session.phase === 'intro') return level.tip ? PHASE_MS.introWithTip : PHASE_MS.intro;
  if (session.phase === 'listen') return level.listenMs;
  return PHASE_MS[session.phase] ?? Infinity;
}

function resolve(session, gate) {
  const { level, target } = currentRound(session);
  const held = gate === target;
  const remaining = 1 - session.elapsed / level.listenMs;
  let points = 0;
  if (held) {
    const streakPoints = Math.min(session.streak * STREAK_POINTS, MAX_STREAK_POINTS);
    points = Math.round(BASE_POINTS + MAX_SPEED_POINTS * remaining + streakPoints) * (level.multiplier ?? 1);
  }
  session.streak = held ? session.streak + 1 : 0;
  session.score += points;
  session.results.push({ gate, held, points, calledAt: 1 - remaining });
  session.phase = 'reveal';
  session.elapsed = 0;
}

/** Locks in a gate. Returns false when the current phase accepts no call. */
export function call(session, gate) {
  if (session.phase !== 'listen') return false;
  resolve(session, gate);
  return true;
}

/** Advances the clock and returns what happened: reports heard, phases entered. */
export function advance(session, ms) {
  const events = [];
  let left = ms;
  while (left > 0 && session.phase !== 'done') {
    const before = session.elapsed;
    const step = Math.min(left, phaseDuration(session) - before);
    session.elapsed += step;
    left -= step;
    if (session.phase === 'listen') {
      for (const report of currentRound(session).reports) {
        if (report.at > before && report.at <= session.elapsed) events.push({ type: 'report', report });
      }
    }
    if (session.elapsed < phaseDuration(session)) continue;
    if (session.phase === 'listen') {
      resolve(session, null);
    } else {
      if (session.phase === 'intro') session.phase = 'glimpse';
      else if (session.phase === 'glimpse') session.phase = 'listen';
      else if (session.index + 1 < session.rounds.length) {
        session.index++;
        session.phase = 'intro';
      } else session.phase = 'done';
      session.elapsed = 0;
    }
    events.push({ type: 'phase', phase: session.phase });
  }
  return events;
}

const ACCURATE = 0.75;
const EARLY = 0.6;

export function callerType(results) {
  const accurate = results.filter((r) => r.held).length / results.length >= ACCURATE;
  const early = results.reduce((sum, r) => sum + r.calledAt, 0) / results.length < EARLY;
  if (accurate) {
    return early
      ? { name: 'THE ORACLE', line: 'You call it before it happens.' }
      : { name: 'THE ANCHOR', line: 'You wait, you verify, you hold.' };
  }
  return early
    ? { name: 'THE GAMBLER', line: 'Fast calls, wild odds. Hear one more report.' }
    : { name: 'THE ROOKIE', line: 'The comms got loud. Track the biggest group.' };
}
