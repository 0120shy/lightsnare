import { createRandom } from './random.js';
import { MESHES } from './meshes.js';
import { effectLevels } from './motion.js';
import { BLUR, CITY, FINISH, FLOOR, GLOW, MODEL, SKY } from './shaders.js';
import { AIM_SECONDS, BOSS_HP, DASH_MAX, DASH_MIN, HALF_X, HALF_Z, RADIUS, TRAIL_SECONDS, previewLoop } from './sim.js';

const FOV = 0.72;
const EYE = [0, 24.2, 17.4];
const LOOK = [0, 0, 0.5];
// Rendering above this width costs much and shows little; the browser scales the result.
const WIDTHS = [1920, 1440, 1120, 896];
// Integrated graphics may not keep up: slower frames than this lower the resolution.
const SLOW_FRAME_MS = 21;
const SAMPLE_FRAMES = 50;
const MAX_MODELS = 160;
const MAX_GLOW_VERTICES = 24000;
const LIGHTS = 10;
// From any point, the win shockwave has to cross the whole floor.
const WIN_REACH = Math.hypot(HALF_X, HALF_Z) * 2 + 1;
// In effect time; slow motion stretches it to most of the pause before the result screen.
const WIN_WAVE_SECONDS = 1;
const COLORS = {
  player: [0.25, 0.85, 1.7], chaser: [1.9, 0.3, 0.16], gunner: [1.8, 0.75, 0.12], tank: [1.35, 0.2, 1.5], boss: [2.3, 0.12, 0.4],
  loop: [0.5, 1.2, 2.2], bullet: [2.2, 0.8, 0.2], gold: [2.2, 1.5, 0.45],
};

const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => a.map((v) => v / Math.hypot(...a));

/** Camera basis and the combined projection and view matrix (column-major). */
function createCamera(eye, look, aspect) {
  const forward = unit(sub(look, eye));
  const right = unit(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  const f = 1 / Math.tan(FOV / 2);
  const [near, far] = [1, 220];
  const rows = [
    [...right.map((v) => v * f / aspect), -dot(right, eye) * f / aspect],
    [...up.map((v) => v * f), -dot(up, eye) * f],
    [...forward.map((v) => v * (far + near) / (far - near)), -dot(forward, eye) * (far + near) / (far - near) - 2 * far * near / (far - near)],
    [...forward, -dot(forward, eye)],
  ];
  return { eye, forward, right, up, aspect, f, matrix: new Float32Array([0, 1, 2, 3].flatMap((c) => rows.map((r) => r[c]))) };
}

function createProgram(gl, { vertex, fragment }) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  const uniforms = {};
  for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
    const name = gl.getActiveUniform(program, i).name.replace('[0]', '');
    uniforms[name] = gl.getUniformLocation(program, name);
  }
  return { program, uniforms };
}

/** `reducedMotion` is a media query list, or any object whose `matches` tells whether to calm the effects. */
export function createView(canvas, reducedMotion) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!gl || !gl.getExtension('EXT_color_buffer_float')) throw new Error('This game needs WebGL 2 with float render targets.');
  const programs = Object.fromEntries(Object.entries({ MODEL, CITY, FLOOR, GLOW, SKY, BLUR, FINISH }).map(([k, v]) => [k, createProgram(gl, v)]));

  const quad = gl.createVertexArray();
  gl.bindVertexArray(quad);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  function createBatch(mesh, capacity) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh), gl.STATIC_DRAW);
    [[0, 3, 0], [1, 3, 12], [2, 1, 24]].forEach(([at, size, offset]) => {
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, 28, offset);
    });
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, capacity * 48, gl.DYNAMIC_DRAW);
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(3 + i);
      gl.vertexAttribPointer(3 + i, 4, gl.FLOAT, false, 48, i * 16);
      gl.vertexAttribDivisor(3 + i, 1);
    }
    return { vao, buffer, vertices: mesh.length / 7, items: [] };
  }
  const batches = Object.fromEntries(Object.entries(MESHES).map(([name, mesh]) => [name, createBatch(mesh, MAX_MODELS)]));
  const city = createBatch(MESHES.box, 400);
  const add = (name, [x, y, z], yaw, scale, roll, color, light) =>
    batches[name].items.push(x, y, z, yaw, ...(Array.isArray(scale) ? scale : [scale, scale, scale]), roll, ...color, light);

  function upload(batch) {
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(batch.items));
  }
  function drawBatch(batch) {
    if (!batch.items.length) return;
    gl.bindVertexArray(batch.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, batch.vertices, batch.items.length / 12);
  }

  {
    const random = createRandom(4);
    for (let i = 0; i < 330; i++) {
      const x = (random() * 2 - 1) * 90;
      const z = 26 - random() * 115;
      const w = 5 + random() * 7;
      const d = 5 + random() * 7;
      // Keeps the towers clear of the platform and of the camera.
      if (Math.abs(x) < HALF_X + 3 + w / 2 && z > -HALF_Z - 4 - d / 2) continue;
      const top = -16 + random() * 14 + Math.max(0, -z - 24) * 0.32 * random() + (Math.abs(x) > 34 ? 6 * random() : 0);
      city.items.push(x, -70, z, 0, w, 70 + top, d, 0, 0, 0, 0, random() * 50);
    }
    city.items.push(0, -40, 0, 0, HALF_X * 2 + 1.2, 39.9, HALF_Z * 2 + 1.2, 0, 0, 0, 0, 7);
    upload(city);
  }

  const glow = { data: new Float32Array(MAX_GLOW_VERTICES * 9), used: 0, vao: gl.createVertexArray(), buffer: gl.createBuffer() };
  gl.bindVertexArray(glow.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, glow.buffer);
  gl.bufferData(gl.ARRAY_BUFFER, glow.data.byteLength, gl.DYNAMIC_DRAW);
  [[0, 3, 0], [1, 2, 12], [2, 4, 20]].forEach(([at, size, offset]) => {
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, 36, offset);
  });

  function vertex(x, y, z, u, v, color, alpha) {
    if (glow.used >= MAX_GLOW_VERTICES) return;
    glow.data.set([x, y, z, u, v, color[0], color[1], color[2], alpha], glow.used * 9);
    glow.used += 1;
  }
  /** Flat ribbon on the ground plane, soft across its width. */
  function ribbon(a, b, y, widthA, widthB, color, alphaA, alphaB = alphaA) {
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    if (l < 1e-4) return;
    const nx = (b.z - a.z) / l;
    const nz = -(b.x - a.x) / l;
    const corner = (p, w, s, alpha) => [p.x + nx * w * s, y, p.z + nz * w * s, s, 0, color, alpha];
    const [p, q, r, s] = [corner(a, widthA, -1, alphaA), corner(a, widthA, 1, alphaA), corner(b, widthB, -1, alphaB), corner(b, widthB, 1, alphaB)];
    for (const c of [p, q, r, q, s, r]) vertex(...c);
  }
  /** Ring or arc whose parts share their corners, so that even a wide one has no seams. */
  function circle(x, z, radius, y, width, color, alpha, from = 0, to = 1) {
    const parts = 40;
    const at = (i, side) => {
      const a = (from + (to - from) * (i / parts)) * Math.PI * 2;
      const r = radius + width * side;
      return [x + Math.sin(a) * r, y, z - Math.cos(a) * r, side, 0, color, alpha];
    };
    for (let i = 0; i < parts; i++) {
      const [p, q, r, s] = [at(i, -1), at(i, 1), at(i + 1, -1), at(i + 1, 1)];
      for (const c of [p, q, r, q, s, r]) vertex(...c);
    }
  }
  /** Fills any polygon, concave ones included, in bands between the heights of its corners. */
  function fill(polygon, y, color, alpha) {
    const edges = polygon.map((a, i) => [a, polygon[(i + 1) % polygon.length]]);
    const levels = [...new Set(polygon.map((p) => p.z))].sort((a, b) => a - b);
    for (let i = 1; i < levels.length; i++) {
      const [top, bottom] = [levels[i - 1], levels[i]];
      const at = ([a, b], z) => a.x + (b.x - a.x) * (z - a.z) / (b.z - a.z);
      const sides = edges.filter(([a, b]) => Math.min(a.z, b.z) <= top && Math.max(a.z, b.z) >= bottom)
        .map((edge) => [at(edge, top), at(edge, bottom)])
        .sort((a, b) => a[0] + a[1] - b[0] - b[1]);
      for (let j = 1; j < sides.length; j += 2) {
        const [[a, b], [c, d]] = [sides[j - 1], sides[j]];
        for (const [x, z] of [[a, top], [b, bottom], [c, top], [b, bottom], [d, bottom], [c, top]]) vertex(x, y, z, 0, 2, color, alpha);
      }
    }
  }
  let camera;
  function sprite(x, y, z, size, color, alpha) {
    const { right, up } = camera;
    const at = (s, t) => [x + (right[0] * s + up[0] * t) * size, y + (right[1] * s + up[1] * t) * size, z + (right[2] * s + up[2] * t) * size, s, t, color, alpha];
    for (const [s, t] of [[-1, -1], [1, -1], [-1, 1], [1, -1], [1, 1], [-1, 1]]) vertex(...at(s, t));
  }

  let targets;
  let level = 0;
  let frames = [];
  let lastFrame = 0;
  function adaptResolution() {
    const now = performance.now();
    // Long gaps come from hidden tabs, not from slow drawing.
    if (now - lastFrame < 200) frames.push(now - lastFrame);
    lastFrame = now;
    if (frames.length < SAMPLE_FRAMES) return;
    const median = frames.sort((a, b) => a - b)[SAMPLE_FRAMES / 2];
    frames = [];
    if (median > SLOW_FRAME_MS && level < WIDTHS.length - 1) level += 1;
  }
  function target(width, height, samples = 0) {
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    if (samples) {
      const color = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, color);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA16F, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
      const depth = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
      return { framebuffer, width, height, dispose: () => { gl.deleteFramebuffer(framebuffer); gl.deleteRenderbuffer(color); gl.deleteRenderbuffer(depth); } };
    }
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, width, height);
    for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { framebuffer, texture, width, height, dispose: () => { gl.deleteFramebuffer(framebuffer); gl.deleteTexture(texture); } };
  }

  function fit() {
    const box = canvas.getBoundingClientRect();
    const width = Math.max(320, Math.min(WIDTHS[level], Math.round(box.width * devicePixelRatio)));
    const height = Math.round(width * 9 / 16);
    if (targets && canvas.width === width) return;
    Object.assign(canvas, { width, height });
    targets?.all.forEach((t) => t.dispose());
    const scene = target(width, height, 4);
    const image = target(width, height);
    const blooms = [4, 8, 16].map((d) => [0, 1].map(() => target(Math.ceil(width / d), Math.ceil(height / d))));
    targets = { scene, image, blooms, all: [scene, image, ...blooms.flat()] };
  }

  function use(name, values) {
    const { program, uniforms } = programs[name];
    gl.useProgram(program);
    for (const [key, value] of Object.entries(values)) {
      const at = uniforms[key];
      if (at === undefined) continue;
      if (key === 'uView') gl.uniformMatrix4fv(at, false, value);
      else if (key === 'uLightPos' || key === 'uWave') gl.uniform4fv(at, value);
      else if (key === 'uLightColor') gl.uniform3fv(at, value);
      else if (typeof value === 'number') gl.uniform1f(at, value);
      else gl[`uniform${value.length}fv`](at, value);
    }
  }
  function screenPass(name, destination, images, values) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, destination?.framebuffer ?? null);
    gl.viewport(0, 0, destination?.width ?? canvas.width, destination?.height ?? canvas.height);
    use(name, values);
    Object.entries(images).forEach(([key, image], i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, image.texture);
      gl.uniform1i(programs[name].uniforms[key], i);
    });
    gl.bindVertexArray(quad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // Effects live here because they never influence the rules.
  let sparks = [];
  let flashes = [];
  let blasts = [];
  let waves = [];
  let shake = 0;
  let punch = 0;
  let hurt = 0;
  let clock = 0;
  const focus = { x: 0, z: 0 };
  let bossFell = { x: 0, z: 0 };
  // The shockwave of a win, with the leftover drones, bullets and warnings that it has swept away.
  let victory = null;

  function burst(x, z, color, count, speed) {
    const visible = Math.ceil(count * effectLevels(reducedMotion.matches).sparks);
    for (let i = 0; i < visible; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random() * 0.9);
      sparks.push({ x, y: 0.5, z, vx: Math.sin(a) * v, vy: 2 + Math.random() * speed * 0.55, vz: Math.cos(a) * v, color, life: 0.35 + Math.random() * 0.5, age: 0 });
    }
  }
  const flash = (x, z, color, power, life, reach = 11) => flashes.push({ x, z, color, power, life, reach, age: 0 });

  const front = (wave) => wave.reach * (1 - (1 - Math.min(1, wave.age / wave.life)) ** 2);

  /** Bursts what the win shockwave reaches. Sparks only: a light for each would make the screen flicker. */
  function sweep(run) {
    if (run.phase !== 'won') victory = null;
    if (!victory) return;
    const radius = front(victory);
    for (const item of [...run.enemies, ...run.bullets, ...run.warnings]) {
      if (victory.swept.has(item) || Math.hypot(item.x - victory.x, item.z - victory.z) > radius) continue;
      victory.swept.add(item);
      burst(item.x, item.z, COLORS[item.type ?? 'bullet'], item.type ? 16 : 5, 9);
    }
  }

  /** Turns a rule event into light, particles and camera movement. */
  function react(event) {
    const { x, z } = event;
    switch (event.type) {
      case 'dash': flash(x, z, COLORS.player, 3, 0.2); break;
      case 'kill':
        if (event.enemy === 'boss') bossFell = { x, z };
        burst(x, z, COLORS[event.enemy], { tank: 60, boss: 320 }[event.enemy] ?? 26, event.enemy === 'boss' ? 22 : 11);
        flash(x, z, COLORS[event.enemy], 7, 0.28);
        waves.push({ x, z, age: 0, life: 0.4, reach: 3, power: 0.8 });
        shake = Math.max(shake, 0.18);
        punch = Math.max(punch, 0.25);
        break;
      case 'loop':
        blasts.push({ polygon: event.polygon, age: 0, life: 0.55, gold: event.ace });
        flash(x, z, COLORS.loop, 9, 0.5, 18);
        waves.push({ x, z, age: 0, life: 0.8, reach: 16, power: event.kills ? 1.6 : 0.6 });
        event.polygon.forEach((p, i) => { if (i % 3 === 0) burst(p.x, p.z, event.ace ? COLORS.gold : COLORS.loop, 3, 7); });
        shake = Math.max(shake, 0.25 + Math.min(0.55, event.kills * 0.12));
        punch = Math.max(punch, event.kills ? 1 : 0.3);
        break;
      case 'crack': burst(x, z, COLORS.boss, 120, 16); flash(x, z, COLORS.boss, 14, 0.5, 20); shake = 0.8; break;
      case 'boss': flash(x, z, COLORS.boss, 12, 1.6, 20); shake = 0.5; break;
      case 'clank': burst(x, z, COLORS.tank, 16, 9); flash(x, z, COLORS.tank, 5, 0.2); shake = Math.max(shake, 0.2); break;
      case 'cut': burst(x, z, COLORS.bullet, 6, 6); break;
      case 'fire': flash(x, z, COLORS.gunner, 5, 0.2); break;
      case 'arrive': burst(x, z, COLORS.chaser, 8, 5); flash(x, z, COLORS.chaser, 3, 0.25); break;
      case 'won':
        // The event carries the player's position; the explosion belongs where the boss fell.
        victory = { ...bossFell, age: 0, life: WIN_WAVE_SECONDS, reach: WIN_REACH, power: 2.4, swept: new Set() };
        waves.push(victory);
        burst(victory.x, victory.z, COLORS.gold, 260, 30);
        // Starts together with the lights of the winning loop and only fades, so it reads as one flash.
        flash(victory.x, victory.z, COLORS.gold, 14, 0.9, 26);
        shake = 1;
        punch = 1;
        break;
      case 'hurt': case 'dead':
        hurt = 1; shake = 0.9;
        burst(x, z, COLORS.player, event.type === 'dead' ? 160 : 40, event.type === 'dead' ? 17 : 12);
        flash(x, z, [2.4, 0.35, 0.3], 12, 0.5, 18);
        waves.push({ x, z, age: 0, life: 0.6, reach: 8, power: 1.6 });
        break;
    }
  }

  function buildScene(run, pointer, titleSpin) {
    for (const b of Object.values(batches)) b.items.length = 0;
    glow.used = 0;
    const { player } = run;
    const levels = effectLevels(reducedMotion.matches);
    const lights = [];
    const remains = (item) => !victory?.swept.has(item);
    if (run.phase !== 'dead') {
      const blink = player.safe > 0.2 && !player.dash && (!levels.flicker || Math.sin(clock * 40) > 0.2) ? 0.35 : 1;
      add('ship', [player.x, 0.1 + Math.sin(clock * 4) * 0.05, player.z], titleSpin ?? player.dir, player.dash ? [1.2, 1.2, 1.8] : 1.4, 0, COLORS.player, 2.4 * blink);
      lights.push([player.x, 1.4, player.z, 9, ...COLORS.player.map((c) => c * 1.7)]);
      sprite(player.x, 0.4, player.z, 2, COLORS.player, 0.12 * blink);
      for (let i = 0; i < 3; i++) {
        const ready = i < player.charges ? 1 : i === player.charges ? player.recharge : 0;
        const start = i / 3 + 0.02;
        circle(player.x, player.z, 1.75, 0.06, 0.07, COLORS.player, 0.22, start, start + 0.29);
        if (ready > 0) circle(player.x, player.z, 1.75, 0.07, 0.1, COLORS.player, ready === 1 ? 1.5 : 0.6, start, start + 0.29 * ready);
      }
      if (pointer && run.phase === 'play') {
        const dx = pointer.x - player.x, dz = pointer.z - player.z;
        const reach = Math.hypot(dx, dz) || 1;
        const l = Math.max(DASH_MIN, Math.min(DASH_MAX, reach));
        const end = { x: player.x + dx / reach * l, z: player.z + dz / reach * l };
        const ready = player.charges > 0;
        ribbon(player, end, 0.05, 0.05, 0.2, ready ? COLORS.player : [0.5, 0.5, 0.6], 0.1, 0.7);
        circle(end.x, end.z, 0.5, 0.06, 0.06, ready ? COLORS.player : [0.5, 0.5, 0.6], 1.2);
        const loop = previewLoop(run, pointer);
        if (loop) {
          // Much dimmer and thinner than a blast, which must stay the brightest thing on the floor.
          fill(loop.polygon, 0.05, COLORS.loop, 0.06);
          loop.polygon.forEach((p, i) => ribbon(p, loop.polygon[(i + 1) % loop.polygon.length], 0.34, 0.1, 0.1, COLORS.loop, 0.8));
          for (const e of loop.caught) circle(e.x, e.z, RADIUS[e.type] + 0.5, 0.08, 0.09, COLORS.loop, 1.1);
        }
      }
    }
    for (let i = 1; i < run.trail.length; i++) {
      const [a, b] = [run.trail[i - 1], run.trail[i]];
      const fade = (p) => Math.max(0, 1 - (run.time - p.born) / TRAIL_SECONDS) * (b.hot ? 1 : 0.35);
      ribbon(a, b, 0.3, 0.55, 0.55, COLORS.player, fade(a) * 0.55, fade(b) * 0.55);
      ribbon(a, b, 0.32, 0.13, 0.13, [1.6, 2.2, 2.6], fade(a) * 1.6, fade(b) * 1.6);
    }
    for (const w of run.warnings.filter(remains)) {
      const t = Math.max(0, 1 - w.left / 0.75);
      circle(w.x, w.z, w.type === 'boss' ? 3.4 + Math.sin(clock * 12) * 0.25 : 1.5 - t, 0.06, 0.09, COLORS[w.type], 0.4 + t);
      ribbon({ x: w.x - 0.3, z: w.z }, { x: w.x + 0.3, z: w.z }, 0.06, 0.05, 0.05, COLORS[w.type], t);
    }
    for (const e of run.enemies.filter(remains)) {
      const appear = Math.min(1, e.age / 0.18);
      const stunned = e.stun > 0;
      const color = COLORS[e.type];
      const pulse = stunned ? 0.5 + (levels.flicker ? 0.5 * Math.sin(clock * 50) : 0) : 1;
      const yaw = e.type === 'chaser' ? clock * 9 + e.id : e.type === 'gunner' ? e.dir : clock * 0.8;
      const size = { chaser: 1.25, gunner: 1.3, tank: 1.3, boss: 1.15 }[e.type] * appear;
      add(e.type, [e.x, 0.12 + Math.sin(clock * 5 + e.id) * 0.06, e.z], yaw, Math.max(0.01, size), stunned && levels.flicker ? Math.sin(clock * 45) * 0.12 : 0, color, 2.1 * pulse);
      sprite(e.x, 0.5, e.z, { tank: 2.1, boss: 4 }[e.type] ?? 1.4, color, 0.12);
      if (e.type === 'boss') {
        for (let i = 0; i < e.hp; i++) circle(e.x, e.z, 3.1, 0.07, 0.13, color, 1.3, i / BOSS_HP + 0.02, (i + 1) / BOSS_HP - 0.02);
        if (e.aim > 0) circle(e.x, e.z, 3.1 * (e.aim / AIM_SECONDS), 0.08, 0.12, COLORS.bullet, 1.4);
      } else if (e.aim > 0) {
        const t = 1 - e.aim / AIM_SECONDS;
        for (const spread of [-0.22, 0, 0.22]) {
          const a = e.dir + spread;
          ribbon(e, { x: e.x + Math.sin(a) * 13, z: e.z + Math.cos(a) * 13 }, 0.1, 0.08 + t * 0.12, 0.06, color, 0.5 + t * 1.4, 0.1);
        }
      }
    }
    for (const b of run.bullets.filter(remains)) {
      sprite(b.x, 0.5, b.z, 0.85, COLORS.bullet, 0.8);
      sprite(b.x, 0.5, b.z, 0.32, [3, 2.4, 1.6], 1.6);
      ribbon({ x: b.x - b.vx * 0.09, z: b.z - b.vz * 0.09 }, b, 0.4, 0.02, 0.2, COLORS.bullet, 0, 0.9);
    }
    if (victory && victory.age < victory.life) {
      const fade = (1 - victory.age / victory.life) * levels.wave;
      circle(victory.x, victory.z, front(victory), 0.4, Math.min(front(victory), 0.4 + 1.6 * fade), COLORS.gold, fade * 1.2);
      circle(victory.x, victory.z, front(victory) * 0.8, 0.3, 0.3, COLORS.boss, fade);
    }
    for (const f of flashes) {
      const k = (1 - f.age / f.life) ** 2 * f.power * levels.light;
      lights.push([f.x, 1.6, f.z, f.reach, ...f.color.map((c) => c * k)]);
    }
    // Loop fill: a fan is enough, since the fill fades within half a second.
    for (const b of blasts) {
      const t = b.age / b.life;
      const color = b.gold ? COLORS.gold : COLORS.loop;
      const center = b.polygon.reduce((c, p) => ({ x: c.x + p.x / b.polygon.length, z: c.z + p.z / b.polygon.length }), { x: 0, z: 0 });
      b.polygon.forEach((p, i) => {
        const q = b.polygon[(i + 1) % b.polygon.length];
        for (const c of [center, p, q]) vertex(c.x, 0.15, c.z, 0, 2, color, (1 - t) ** 3 * 0.4 * levels.blastFill);
        ribbon(p, q, 0.34, 0.5 * (1 - t) + 0.05, 0.5 * (1 - t) + 0.05, color, (1 - t) * 2 * levels.blastEdge);
      });
    }
    for (const s of sparks) {
      const k = 1 - s.age / s.life;
      const tail = { x: s.x - s.vx * 0.045, z: s.z - s.vz * 0.045 };
      ribbon(tail, s, s.y, 0.01, 0.09, s.color, 0, k * 2);
    }
    // City-colored light at both ends keeps the hulls visible when nothing else burns.
    lights.push([-15, 6, -8, 26, 1.4, 0.7, 2.6], [15, 6, 8, 26, 0.4, 1.3, 2.4]);
    return lights.slice(-LIGHTS);
  }

  function updateEffects(dt) {
    clock += dt;
    const live = (items) => items.filter((item) => (item.age += dt) < item.life);
    sparks = live(sparks).slice(-900);
    flashes = live(flashes);
    blasts = live(blasts);
    waves = live(waves);
    for (const s of sparks) {
      s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      s.vy -= 22 * dt;
      if (s.y < 0.05) { s.y = 0.05; s.vy *= -0.4; }
      s.vx *= 1 - 2.2 * dt; s.vz *= 1 - 2.2 * dt;
    }
    shake *= Math.exp(-7 * dt);
    punch *= Math.exp(-6 * dt);
    hurt *= Math.exp(-3.5 * dt);
  }

  /** Floor position under a pointer event. */
  function pick(event) {
    const box = canvas.getBoundingClientRect();
    const { eye, forward, right, up, f, aspect } = createCamera(EYE, LOOK, 16 / 9);
    const sx = ((event.clientX - box.left) / box.width * 2 - 1) * aspect / f;
    const sy = (1 - (event.clientY - box.top) / box.height * 2) / f;
    const ray = [0, 1, 2].map((i) => forward[i] + right[i] * sx + up[i] * sy);
    const t = -eye[1] / ray[1];
    return { x: eye[0] + ray[0] * t, z: eye[2] + ray[2] * t };
  }

  /** Screen position, as fractions of the canvas, of a point on the floor. */
  function project(x, z) {
    const m = camera.matrix;
    const at = (r) => m[r] * x + m[8 + r] * z + m[12 + r];
    return { left: (at(0) / at(3) + 1) / 2, top: (1 - at(1) / at(3)) / 2 };
  }

  function render(run, { dt, pointer, title }) {
    adaptResolution();
    fit();
    updateEffects(dt);
    sweep(run);
    const k = 1 - Math.exp(-4 * dt);
    focus.x += (run.player.x * 0.05 - focus.x) * k;
    focus.z += (run.player.z * 0.05 - focus.z) * k;
    const levels = effectLevels(reducedMotion.matches);
    const jolt = () => (Math.random() - 0.5) * shake * levels.shake * 1.3;
    const eye = title ? [Math.sin(clock * 0.12) * 5, 7.5, 13.5] : [EYE[0] + focus.x + jolt(), EYE[1] + jolt(), EYE[2] + focus.z + jolt()];
    const look = title ? [0, -0.9, 0] : [LOOK[0] + focus.x + jolt() * 0.5, 0, LOOK[2] + focus.z];
    camera = createCamera(eye, look, 16 / 9);
    const lights = buildScene(run, title ? null : pointer, title ? clock * 0.5 : undefined);
    const lightPos = new Float32Array(LIGHTS * 4).fill(1);
    const lightColor = new Float32Array(LIGHTS * 3);
    lights.forEach((l, i) => { lightPos.set(l.slice(0, 4), i * 4); lightColor.set(l.slice(4), i * 3); });
    const wave = new Float32Array(16);
    waves.slice(-4).forEach((w, i) => {
      const t = w.age / w.life;
      wave.set([w.x, w.z, front(w), w.power * levels.wave * (1 - t)], i * 4);
    });
    const shared = { uView: camera.matrix, uEye: eye, uTime: clock, uLightPos: lightPos, uLightColor: lightColor, uHalf: [HALF_X + 0.6, HALF_Z + 0.6], uWave: wave, uMirror: 1 };

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    screenPass('SKY', targets.scene, {}, {});
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    use('CITY', shared);
    drawBatch(city);

    Object.values(batches).forEach(upload);
    gl.bindBuffer(gl.ARRAY_BUFFER, glow.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, glow.data.subarray(0, glow.used * 9));
    // Reflections: the models are drawn upside down, then covered by a partly transparent floor.
    // The platform top is hidden first, or it would cover them.
    gl.clear(gl.DEPTH_BUFFER_BIT);
    use('MODEL', { ...shared, uMirror: -1 });
    Object.values(batches).forEach(drawBatch);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    use('FLOOR', shared);
    gl.bindVertexArray(quad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.BLEND);
    use('MODEL', shared);
    Object.values(batches).forEach(drawBatch);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.depthMask(false);
    use('GLOW', shared);
    gl.bindVertexArray(glow.vao);
    gl.drawArrays(gl.TRIANGLES, 0, glow.used);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);

    const { scene, image, blooms } = targets;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, scene.framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, image.framebuffer);
    gl.blitFramebuffer(0, 0, scene.width, scene.height, 0, 0, scene.width, scene.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    let source = image;
    blooms.forEach(([a, b], i) => {
      screenPass('BLUR', a, { uImage: source }, { uStep: [1.4 / a.width, 0], uCut: i === 0 ? 0.75 : 0 });
      screenPass('BLUR', b, { uImage: a }, { uStep: [0, 1.4 / b.height], uCut: 0 });
      source = b;
    });
    screenPass('FINISH', null, { uImage: image, uBloomA: blooms[0][1], uBloomB: blooms[1][1], uBloomC: blooms[2][1] },
      { uTime: clock % 60, uHurt: hurt * levels.hurt, uPunch: punch * levels.distortion, uAspect: 16 / 9 });
  }

  return { render, react, pick, project };
}
