// Rules of the dash arena. No DOM access, so that Node can run whole games in tests.
// Units: the floor spans x in [-HALF_X, HALF_X] and z in [-HALF_Z, HALF_Z].
import { createRandom } from './random.js';

// Tick length of the game. A loop preview is exact only for runs that advance by this much.
export const STEP_SECONDS = 1 / 120;
export const HALF_X = 16;
export const HALF_Z = 9;
export const RUN_SECONDS = 90;
export const BOSS_SECONDS = 48;
export const BOSS_HP = 3;
// Difficulty stops rising here, so that the last part is about the boss.
const PEAK_SECONDS = 75;
export const MAX_CHARGES = 3;
export const MAX_HP = 5;
export const TRAIL_SECONDS = 2.1;
export const AIM_SECONDS = 0.75;
export const RADIUS = { chaser: 0.75, gunner: 0.85, tank: 1.2, boss: 2 };
const DASH_SPEED = 78;
export const DASH_MIN = 2;
export const DASH_MAX = 8.5;
const BLADE = 0.75;
const DRIFT = 6;
const RECHARGE = 0.45;
const CHAIN_SECONDS = 2.6;
const SPAWN_WARNING = 0.75;
const MAX_ENEMIES = 30;
const BULLET_SPEED = 6;
const BOSS_BULLETS = 10;
const MIN_LOOP_AREA = 3;
const ACE_KILLS = 5;
const HEALTH_BONUS = 1000;
const SECOND_BONUS = 100;
// Long enough to leave a crowd after a hit instead of losing the next heart to it.
const HURT_SAFE_SECONDS = 2;

const clamp = (v, limit) => Math.max(-limit, Math.min(limit, v));
export const multiplier = (run) => Math.min(9, 1 + Math.floor(run.chain / 4));

/** Points that a win adds to the score, by source. */
export const winBonus = (run) => ({
  health: run.player.hp * HEALTH_BONUS,
  time: Math.max(0, Math.ceil(RUN_SECONDS - run.time)) * SECOND_BONUS,
});

export function createRun(seed) {
  return {
    random: createRandom(seed),
    phase: 'play', time: 0, score: 0, kills: 0, chain: 0, chainLeft: 0, bestChain: 0, loops: 0,
    nextSpawn: 0.3, spawned: 0, id: 0, bossSent: false,
    player: { x: 0, z: 2, dir: Math.PI, charges: MAX_CHARGES, recharge: 0, hp: MAX_HP, safe: 1, dash: null },
    trail: [], enemies: [], bullets: [], warnings: [],
  };
}

function distanceToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
}

function crossing(a, b, c, d) {
  const rx = b.x - a.x, rz = b.z - a.z, sx = d.x - c.x, sz = d.z - c.z;
  const cross = rx * sz - rz * sx;
  if (Math.abs(cross) < 1e-9) return null;
  const t = ((c.x - a.x) * sz - (c.z - a.z) * sx) / cross;
  const u = ((c.x - a.x) * rz - (c.z - a.z) * rx) / cross;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { x: a.x + rx * t, z: a.z + rz * t } : null;
}

export function inside(p, polygon) {
  let result = false;
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length];
    if ((a.z > p.z) !== (b.z > p.z) && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) result = !result;
  });
  return result;
}

const area = (polygon) => Math.abs(polygon.reduce((sum, a, i) => {
  const b = polygon[(i + 1) % polygon.length];
  return sum + a.x * b.z - b.x * a.z;
}, 0)) / 2;

function kill(run, enemy, events, looped) {
  run.enemies.splice(run.enemies.indexOf(enemy), 1);
  run.kills += 1;
  run.chain += 1;
  run.bestChain = Math.max(run.bestChain, run.chain);
  run.chainLeft = CHAIN_SECONDS;
  const points = { chaser: 100, gunner: 200, tank: 200, boss: 1000 }[enemy.type] * (looped ? 2 : 1) * multiplier(run);
  run.score += points;
  // Every kill pays for the next dash, so a good route never has to stop.
  run.player.charges = Math.min(MAX_CHARGES, run.player.charges + 1);
  events.push({ type: 'kill', enemy: enemy.type, x: enemy.x, z: enemy.z, points, looped });
}

/** Extends the trail to the player and detonates the loop that the new piece closes. */
function extendTrail(run, events) {
  const { player, trail } = run;
  const last = trail.at(-1);
  const point = { x: player.x, z: player.z, born: run.time, hot: Boolean(player.dash) };
  if (last && Math.hypot(last.x - point.x, last.z - point.z) < 0.12) return;
  trail.push(point);
  if (!point.hot) return;
  for (let i = trail.length - 4; i >= 0; i--) {
    const hit = crossing(last, point, trail[i], trail[i + 1]);
    if (!hit) continue;
    const polygon = [hit, ...trail.slice(i + 1, -1).map(({ x, z }) => ({ x, z }))];
    if (area(polygon) < MIN_LOOP_AREA) return;
    const caught = run.enemies.filter((e) => inside(e, polygon));
    run.bullets = run.bullets.filter((b) => !inside(b, polygon));
    for (const e of caught) {
      if (e.type === 'boss' && e.hp > 1) {
        e.hp -= 1;
        Object.assign(e, { stun: 1, aim: 0, cooldown: 1.2 });
        events.push({ type: 'crack', x: e.x, z: e.z, left: e.hp });
      } else kill(run, e, events, true);
    }
    run.loops += 1;
    const ace = caught.length >= ACE_KILLS;
    if (ace) {
      run.score += 1000;
      run.player.hp = Math.min(MAX_HP, run.player.hp + 1);
    }
    events.push({ type: 'loop', polygon, caught: caught.map((e) => e.id), kills: caught.length, ace, x: hit.x, z: hit.z });
    run.trail = [point];
    return;
  }
}

function movePlayer(run, input, dt, events) {
  const { player } = run;
  const dx = input.x - player.x;
  const dz = input.z - player.z;
  const reach = Math.hypot(dx, dz);
  if (input.dash && !player.dash && player.charges > 0 && reach > 0.1) {
    player.charges -= 1;
    player.dash = { x: dx / reach, z: dz / reach, left: Math.max(DASH_MIN, Math.min(DASH_MAX, reach)) };
    events.push({ type: 'dash', x: player.x, z: player.z });
  }
  if (player.charges < MAX_CHARGES) {
    player.recharge += dt / RECHARGE;
    if (player.recharge >= 1) {
      player.recharge = 0;
      player.charges += 1;
    }
  } else player.recharge = 0;

  if (!player.dash) {
    if (reach > 0.5) {
      player.x = clamp(player.x + (dx / reach) * DRIFT * dt, HALF_X - 0.5);
      player.z = clamp(player.z + (dz / reach) * DRIFT * dt, HALF_Z - 0.5);
      player.dir = Math.atan2(dx, dz);
    }
    extendTrail(run, events);
    return;
  }
  const from = { x: player.x, z: player.z };
  const { dash } = player;
  const length = Math.min(dash.left, DASH_SPEED * dt);
  player.x = clamp(player.x + dash.x * length, HALF_X - 0.5);
  player.z = clamp(player.z + dash.z * length, HALF_Z - 0.5);
  player.dir = Math.atan2(dash.x, dash.z);
  player.safe = Math.max(player.safe, 0.16);
  dash.left -= length;
  for (const e of [...run.enemies]) {
    if (distanceToSegment(e, from, player) > RADIUS[e.type] + BLADE) continue;
    if (e.type !== 'tank' && e.type !== 'boss') kill(run, e, events, false);
    else if (!(e.stun > 0)) {
      e.stun = e.type === 'tank' ? 1.4 : 0.3;
      events.push({ type: 'clank', x: e.x, z: e.z });
    }
  }
  run.bullets = run.bullets.filter((b) => {
    if (distanceToSegment(b, from, player) > BLADE) return true;
    run.score += 10;
    events.push({ type: 'cut', x: b.x, z: b.z });
    return false;
  });
  extendTrail(run, events);
  if (dash.left <= 1e-6) player.dash = null;
}

function hurt(run, events) {
  const { player } = run;
  if (player.safe > 0 || player.dash) return;
  player.hp -= 1;
  player.safe = HURT_SAFE_SECONDS;
  player.charges = MAX_CHARGES;
  run.chain = 0;
  run.bullets = run.bullets.filter((b) => Math.hypot(b.x - player.x, b.z - player.z) > 6);
  for (const e of run.enemies) {
    const d = Math.hypot(e.x - player.x, e.z - player.z) || 1;
    if (d > 6 || e.type === 'boss') continue;
    e.x = clamp(e.x + ((e.x - player.x) / d) * (6 - d), HALF_X);
    e.z = clamp(e.z + ((e.z - player.z) / d) * (6 - d), HALF_Z);
    e.stun = 0.5;
  }
  events.push({ type: 'hurt', x: player.x, z: player.z });
  if (player.hp > 0) return;
  run.phase = 'dead';
  events.push({ type: 'dead', x: player.x, z: player.z });
}

/** Groups arrive packed together, which is what makes drawing a loop around them worthwhile. */
function spawn(run) {
  const { random, player, time } = run;
  const heat = Math.min(1, time / PEAK_SECONDS);
  // The boss needs room for loops, so fewer drones arrive next to it.
  run.nextSpawn = (3.6 - 1.0 * heat) * (run.enemies.some((e) => e.type === 'boss') ? 1.8 : 1);
  const room = MAX_ENEMIES - run.enemies.length - run.warnings.length;
  if (room <= 0) return;
  let x, z;
  do {
    x = (random() * 2 - 1) * (HALF_X - 2.5);
    z = (random() * 2 - 1) * (HALF_Z - 2);
  } while (Math.hypot(x - player.x, z - player.z) < 6.5);
  const add = (type, dx, dz) => run.warnings.push({
    type, x: clamp(x + dx, HALF_X - 0.8), z: clamp(z + dz, HALF_Z - 0.8), left: SPAWN_WARNING,
  });
  run.spawned += 1;
  const roll = random();
  if (time > 14 && run.spawned % 3 === 0) {
    add('gunner', 0, 0);
    if (heat > 0.7) add('gunner', x > 0 ? -4 : 4, 1.5);
  }
  // Only a loop destroys a tank, so they would pile up on a player who is still learning loops.
  const tankAround = [...run.enemies, ...run.warnings].some((e) => e.type === 'tank');
  if (time > 24 && roll < 0.3 && !tankAround) add('tank', 0.5, 0.5);
  const count = Math.min(room, 2 + Math.floor(heat * 3 + random()));
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + roll * 6;
    add('chaser', Math.cos(angle) * 1.7, Math.sin(angle) * 1.7);
  }
}

function updateEnemy(run, e, dt, events) {
  const { player } = run;
  e.age += dt;
  if (e.stun > 0) {
    e.stun -= dt;
    return;
  }
  const dx = player.x - e.x;
  const dz = player.z - e.z;
  const d = Math.hypot(dx, dz) || 1;
  let vx = dx / d;
  let vz = dz / d;
  let speed = { tank: 1.7, boss: 1.6 }[e.type] ?? 2.0 + 1.2 * Math.min(1, run.time / PEAK_SECONDS);
  if (e.type === 'gunner' || e.type === 'boss') {
    if (e.type === 'gunner') speed = d > 9 ? 3 : d < 6 ? -2.4 : 0;
    if (e.aim > 0) {
      speed = 0;
      e.aim -= dt;
      if (e.aim <= 0) {
        const angles = e.type === 'gunner' ? [-0.22, 0, 0.22]
          : Array.from({ length: BOSS_BULLETS }, (_, i) => (i / BOSS_BULLETS) * Math.PI * 2);
        for (const spread of angles) {
          const a = e.dir + spread;
          run.bullets.push({ x: e.x, z: e.z, vx: Math.sin(a) * BULLET_SPEED, vz: Math.cos(a) * BULLET_SPEED });
        }
        e.cooldown = 1.7;
        events.push({ type: 'fire', x: e.x, z: e.z });
      }
    } else {
      e.cooldown -= dt;
      if (e.cooldown <= 0) e.aim = AIM_SECONDS;
    }
  }
  if (!(e.aim > 0 && e.aim < 0.25)) e.dir = Math.atan2(dx, dz);
  // Neighbors push apart, so that a crowd stays readable.
  for (const other of run.enemies) {
    const gap = Math.hypot(e.x - other.x, e.z - other.z);
    if (other === e || e.type === 'boss' || gap > 1.9 || gap === 0) continue;
    vx += ((e.x - other.x) / gap) * (1.9 - gap) * 0.9;
    vz += ((e.z - other.z) / gap) * (1.9 - gap) * 0.9;
  }
  e.x = clamp(e.x + vx * speed * dt, HALF_X - 0.4);
  e.z = clamp(e.z + vz * speed * dt, HALF_Z - 0.4);
  if (d < RADIUS[e.type] * 0.75 + 0.3) hurt(run, events);
}

/** Advances the run. Input: { x, z, dash } with the pointer on the floor. Returns what happened. */
export function step(run, input, dt) {
  const events = [];
  if (run.phase !== 'play') return events;
  run.time += dt;
  run.player.safe = Math.max(0, run.player.safe - dt);
  run.chainLeft -= dt;
  if (run.chainLeft <= 0) run.chain = 0;
  run.trail = run.trail.filter((p) => run.time - p.born < TRAIL_SECONDS);

  run.nextSpawn -= dt;
  // An empty floor is dull: the next group comes early.
  if (run.nextSpawn <= 0 || (run.enemies.length + run.warnings.length === 0 && run.nextSpawn > 0.25)) spawn(run);
  if (!run.bossSent && run.time >= BOSS_SECONDS) {
    run.bossSent = true;
    const x = run.player.x > 0 ? -9 : 9;
    run.warnings.push({ type: 'boss', x, z: 0, left: 2 });
    // The boss fight starts with a spare heart, so that reaching it hurt is not the end.
    run.player.hp = Math.min(MAX_HP, run.player.hp + 1);
    events.push({ type: 'boss', x, z: 0 });
  }
  run.warnings = run.warnings.filter((w) => {
    w.left -= dt;
    if (w.left > 0) return true;
    run.id += 1;
    run.enemies.push({ id: run.id, type: w.type, x: w.x, z: w.z, dir: 0, age: 0, stun: 0, aim: 0, cooldown: 0.5, hp: w.type === 'boss' ? BOSS_HP : 1 });
    events.push({ type: 'arrive', x: w.x, z: w.z });
    return false;
  });

  movePlayer(run, input, dt, events);
  for (const e of [...run.enemies]) updateEnemy(run, e, dt, events);
  let hit = false;
  run.bullets = run.bullets.filter((b) => {
    b.x += b.vx * dt;
    b.z += b.vz * dt;
    if (Math.hypot(b.x - run.player.x, b.z - run.player.z) < 0.55 && run.player.safe <= 0 && !run.player.dash) {
      hit = true;
      return false;
    }
    return Math.abs(b.x) < HALF_X && Math.abs(b.z) < HALF_Z;
  });
  // After the filter, because a hit also clears the bullets around the player.
  if (hit) hurt(run, events);
  if (run.phase !== 'play') return events;
  const { x, z } = run.player;
  if (events.some((event) => event.type === 'kill' && event.enemy === 'boss')) {
    run.phase = 'won';
    const bonus = winBonus(run);
    run.score += bonus.health + bonus.time;
    events.push({ type: 'won', x, z });
  } else if (run.time >= RUN_SECONDS) {
    run.phase = 'timeup';
    events.push({ type: 'timeup', x, z });
  }
  return events;
}

/**
 * Returns the loop that a dash toward the pointer would close now, or null. Leaves the run unchanged.
 * `caught` holds the enemies of the run that the loop would hit; drones that the dash itself cuts
 * down first are not among them.
 */
export function previewLoop(run, pointer) {
  if (run.phase !== 'play' || run.player.dash || run.player.charges < 1) return null;
  // Playing the dash on a copy applies every rule of the real one, such as trail expiry and enemy
  // movement. The copy needs its own random numbers, because drawing from the run would change it.
  // They cannot affect the result: a new group takes longer to arrive than a dash lasts.
  const { random, ...state } = run;
  const copy = { ...structuredClone(state), random: createRandom(0) };
  let dash = true;
  do {
    const loop = step(copy, { x: pointer.x, z: pointer.z, dash }, STEP_SECONDS).find((e) => e.type === 'loop');
    if (loop) return { polygon: loop.polygon, caught: run.enemies.filter((e) => loop.caught.includes(e.id)) };
    dash = false;
  } while (copy.player.dash && copy.phase === 'play');
  return null;
}
