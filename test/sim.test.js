import assert from 'node:assert/strict';
import test from 'node:test';
import { createRandom } from '../src/random.js';
import { BOSS_HP, BOSS_SECONDS, HALF_X, HALF_Z, RUN_SECONDS, STEP_SECONDS, TRAIL_SECONDS, createRun, previewLoop, step, winBonus } from '../src/sim.js';

const DT = STEP_SECONDS;

function play(policy, count) {
  return Array.from({ length: count }, (_, seed) => {
    const run = createRun(seed + 1);
    const memory = {};
    while (run.phase === 'play') step(run, policy(run, memory), DT);
    return run;
  });
}

const nearest = (run) => [...run.enemies].filter((e) => e.type !== 'tank' && e.type !== 'boss')
  .sort((a, b) => Math.hypot(a.x - run.player.x, a.z - run.player.z) - Math.hypot(b.x - run.player.x, b.z - run.player.z))[0];

/** Reacts every 0.25 s and dashes past the nearest target, like an attentive newcomer. */
function chaser(run, memory) {
  if (run.time < (memory.next ?? 0)) return { ...memory.at, dash: false };
  memory.next = run.time + 0.25;
  const target = nearest(run);
  const { player } = run;
  memory.at = target ? { x: target.x + (target.x - player.x) * 0.5, z: target.z + (target.z - player.z) * 0.5 } : { x: 0, z: 0 };
  return { ...memory.at, dash: Boolean(target) && Math.hypot(target.x - player.x, target.z - player.z) < 8 };
}

const average = (runs, value) => runs.reduce((sum, run) => sum + value(run), 0) / runs.length;

test('a triangle of three dashes detonates what is inside, tanks included', () => {
  const run = createRun(1);
  Object.assign(run, { nextSpawn: 99, enemies: ['tank', 'chaser', 'chaser', 'gunner', 'chaser'].map((type, i) => ({ id: i, type, x: 0.1 + i * 0.05, z: -0.3, dir: 0, age: 0, stun: 9, aim: 0, cooldown: 9 })) });
  Object.assign(run.player, { x: -4, z: 2 });
  const events = [];
  for (const [x, z] of [[4, 2], [0, -5], [-4, 4]]) {
    events.push(...dashTo(run, x, z));
  }
  const loop = events.find((e) => e.type === 'loop');
  assert.equal(loop?.kills, 5);
  assert.equal(loop.ace, true);
  assert.equal(run.enemies.length, 0);
});

function dashTo(run, x, z) {
  const events = step(run, { x, z, dash: true }, DT);
  // A finished run stands still, possibly in the middle of a dash.
  while (run.player.dash && run.phase === 'play') events.push(...step(run, { x, z, dash: false }, DT));
  return events;
}

/** Two dashes are done, so that a third one toward (-4, 4) closes a triangle. */
function almostClosed() {
  const run = createRun(1);
  const enemies = [['tank', 0.1, -0.3], ['chaser', 0.4, 0.5], ['gunner', -9, -6], ['chaser', -1.7, -1.4]]
    .map(([type, x, z], i) => ({ id: i + 1, type, x, z, dir: 0, age: 0, stun: 0, aim: 0, cooldown: 9 }));
  Object.assign(run, { nextSpawn: 99 });
  Object.assign(run.player, { x: -4, z: 2 });
  dashTo(run, 4, 2);
  dashTo(run, 0, -5);
  return Object.assign(run, { enemies });
}

/** Compares the preview with the dash itself and returns the preview. */
function checkPreview(run, x, z) {
  const { random, ...state } = run;
  const before = structuredClone(state);
  run.random = () => assert.fail('the preview drew a random number');
  const preview = previewLoop(run, { x, z });
  assert.deepEqual({ ...run, random: null }, { ...before, random: null });
  run.random = random;
  const loop = dashTo(run, x, z).find((e) => e.type === 'loop');
  assert.deepEqual(preview && { polygon: preview.polygon, caught: preview.caught.map((e) => e.id) },
    loop ? { polygon: loop.polygon, caught: loop.caught } : null);
  return preview;
}

test('the preview shows the loop that the dash then closes', () => {
  const run = almostClosed();
  const [tank, chaser] = run.enemies;
  // The gunner is outside, and the dash itself cuts down the last chaser.
  assert.deepEqual(checkPreview(run, -4, 4).caught, [tank, chaser]);
});

test('no loop is previewed when the dash closes none', () => {
  assert.equal(checkPreview(almostClosed(), 6, -7), null);
  const short = almostClosed();
  assert.equal(checkPreview(short, short.player.x - 0.5, short.player.z + 1), null);
  const expired = almostClosed();
  expired.time += TRAIL_SECONDS;
  assert.equal(checkPreview(expired, -4, 4), null);
  const tiny = createRun(1);
  Object.assign(tiny, { nextSpawn: 99 });
  Object.assign(tiny.player, { x: 0, z: 0 });
  dashTo(tiny, 2, 0);
  dashTo(tiny, 1, -1.8);
  assert.equal(checkPreview(tiny, 0.5, 1), null);
});

test('no loop is previewed while dashing or without a charge', () => {
  const run = almostClosed();
  assert.ok(previewLoop(run, { x: -4, z: 4 }));
  assert.equal(previewLoop({ ...run, player: { ...run.player, charges: 0 } }, { x: -4, z: 4 }), null);
  step(run, { x: -4, z: 4, dash: true }, DT);
  assert.ok(run.player.dash);
  assert.equal(previewLoop(run, { x: -4, z: 4 }), null);
});

test('previews match real dashes throughout whole runs, arena edges included', () => {
  let loops = 0;
  let misses = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const run = createRun(seed);
    const aim = createRandom(seed + 100);
    while (run.phase === 'play') {
      // Targets beyond the floor press many of the dashes against its edges.
      const [x, z] = [(aim() * 2 - 1) * (HALF_X + 3), (aim() * 2 - 1) * (HALF_Z + 3)];
      run.player.safe = 1;
      if (run.player.charges > 0) {
        if (checkPreview(run, x, z)) loops += 1;
        else misses += 1;
      } else step(run, { x, z, dash: false }, DT);
    }
  }
  assert.ok(loops > 50 && misses > 50);
});

test('the boss arrives on time and falls to three loops, which wins the run', () => {
  const run = createRun(1);
  Object.assign(run, { nextSpawn: 99, time: BOSS_SECONDS });
  const arrival = step(run, { x: 0, z: 2, dash: false }, DT);
  assert.ok(arrival.some((e) => e.type === 'boss'));
  // An empty floor also calls the next group early; only the boss matters here.
  run.warnings = run.warnings.filter((w) => w.type === 'boss').map((w) => ({ ...w, left: 0 }));
  step(run, { x: 0, z: 2, dash: false }, DT);
  const [boss] = run.enemies;
  assert.equal(boss.type, 'boss');
  const events = [];
  for (let i = 0; i < BOSS_HP; i++) {
    assert.equal(run.phase, 'play');
    Object.assign(boss, { x: 0.1, z: -0.3, stun: 9 });
    Object.assign(run.player, { x: -4, z: 2, charges: 3 });
    Object.assign(run, { trail: [], nextSpawn: 99 });
    for (const [x, z] of [[4, 2], [0, -5], [-4, 4]]) if (run.phase === 'play') events.push(...dashTo(run, x, z));
  }
  assert.equal(events.filter((e) => e.type === 'crack').length, BOSS_HP - 1);
  assert.equal(run.phase, 'won');
});

test('a win adds 1000 points per health and 100 per started second left', () => {
  const win = (time, hp) => {
    const run = almostClosed();
    const boss = { id: 1, type: 'boss', x: 0.1, z: -0.3, dir: 0, age: 0, stun: 9, aim: 0, cooldown: 9, hp: 1 };
    // The trail ages with the clock, so it moves along to the new time.
    const trail = run.trail.map((p) => ({ ...p, born: p.born + time - run.time }));
    Object.assign(run, { time, trail, bossSent: true, enemies: [boss] });
    run.player.hp = hp;
    const { score } = run;
    const kills = dashTo(run, -4, 4).filter((e) => e.type === 'kill');
    assert.equal(run.phase, 'won');
    const bonus = winBonus(run);
    assert.equal(run.score, score + kills.reduce((sum, e) => sum + e.points, 0) + bonus.health + bonus.time);
    return bonus;
  };
  assert.deepEqual(win(60, 3), { health: 3000, time: 3000 });
  assert.deepEqual(win(80.5, 5), { health: 5000, time: 1000 });
});

test('the bonus for time left never drops below zero', () => {
  const run = createRun(1);
  // The last tick can end just past the limit.
  run.time = RUN_SECONDS + STEP_SECONDS / 2;
  assert.equal(winBonus(run).time, 0);
});

test('a dash kills drones but only stuns a tank', () => {
  const run = createRun(1);
  Object.assign(run, { nextSpawn: 99, enemies: ['chaser', 'tank'].map((type, i) => ({ id: i, type, x: 2 + i * 2, z: 2, dir: 0, age: 0, stun: 0, aim: 0, cooldown: 9 })) });
  step(run, { x: 7, z: 2, dash: true }, DT);
  while (run.player.dash) step(run, { x: 7, z: 2, dash: false }, DT);
  assert.deepEqual(run.enemies.map((e) => e.type), ['tank']);
  assert.ok(run.enemies[0].stun > 0);
  assert.equal(run.kills, 1);
});

test('a bullet hit costs one heart and clears the bullets around the player', () => {
  const run = createRun(1);
  const { x, z, hp } = run.player;
  Object.assign(run, { nextSpawn: 99, warnings: [{ type: 'chaser', x: 9, z: 0, left: 99 }] });
  run.player.safe = 0;
  run.bullets = [0, 2, 12].map((offset) => ({ x: x + offset, z, vx: 0, vz: 0 }));
  step(run, { x, z, dash: false }, DT);
  assert.equal(run.player.hp, hp - 1);
  assert.deepEqual(run.bullets.map((b) => b.x), [x + 12]);
});

test('at most one tank is on the floor at a time', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const run = createRun(seed);
    let seen = 0;
    while (run.phase === 'play') {
      run.player.safe = 1;
      // A floor full of drones would leave no room for tanks.
      run.enemies = run.enemies.filter((e) => e.type === 'tank' || e.type === 'boss');
      step(run, { x: 0, z: 0, dash: false }, DT);
      const tanks = [...run.enemies, ...run.warnings].filter((e) => e.type === 'tank').length;
      assert.ok(tanks <= 1);
      seen = Math.max(seen, tanks);
    }
    assert.equal(run.phase, 'timeup');
    assert.equal(seen, 1);
  }
});

test('runs end, stay on the floor, and reward acting over waiting', () => {
  const idle = play(() => ({ x: 0, z: 0, dash: false }), 30);
  const active = play(chaser, 30);
  const stats = (runs) => ({ seconds: average(runs, (r) => r.time), score: average(runs, (r) => r.score), kills: average(runs, (r) => r.kills), finished: runs.filter((r) => r.phase !== 'dead').length });
  if (process.env.STATS) console.log({ idle: stats(idle), active: stats(active) });
  for (const run of [...idle, ...active]) {
    assert.ok(run.time <= RUN_SECONDS + 0.1);
    for (const body of [run.player, ...run.enemies]) assert.ok(Math.abs(body.x) <= HALF_X && Math.abs(body.z) <= HALF_Z);
  }
  assert.ok(average(idle, (r) => r.time) < 20);
  // This player never dodges or draws loops, and still has to meet the boss in most runs.
  assert.ok(active.filter((r) => r.bossSent).length > active.length / 2);
  assert.ok(average(active, (r) => r.score) > 20 * average(idle, (r) => r.score) + 1);
});
