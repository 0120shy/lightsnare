// Low-poly models as flat triangle lists: position, normal and part (0 hull, 1 light, 2 dark metal).
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function builder() {
  const data = [];
  const triangle = (a, b, c, part) => {
    const n = cross(sub(b, a), sub(c, a));
    const l = Math.hypot(...n) || 1;
    for (const p of [a, b, c]) data.push(...p, n[0] / l, n[1] / l, n[2] / l, part);
  };
  /** Extrudes a convex, counter-clockwise (seen from above) outline of [x, z] and tapers its top. */
  const prism = (outline, y0, y1, taper, part, at = [0, 0]) => {
    const point = ([x, z], y, k) => [at[0] + x * k, y, at[1] + z * k];
    outline.forEach((p, i) => {
      const q = outline[(i + 1) % outline.length];
      const [a, b, c, d] = [point(p, y0, 1), point(q, y0, 1), point(q, y1, taper), point(p, y1, taper)];
      triangle(a, b, c, part);
      triangle(a, c, d, part);
      if (i > 1) {
        triangle(point(outline[0], y1, taper), point(outline[i - 1], y1, taper), point(p, y1, taper), part);
      }
    });
  };
  const polygon = (sides, radius, turn = 0) => Array.from({ length: sides }, (_, i) => {
    const a = turn - (i / sides) * Math.PI * 2;
    return [Math.sin(a) * -radius, Math.cos(a) * radius];
  });
  return { data, triangle, prism, polygon };
}

/** Mirrors half of a convex outline across x = 0. Input runs from front to back on the +x side. */
const mirrored = (half) => [...half, ...[...half].reverse().filter(([x]) => x !== 0).map(([x, z]) => [-x, z])];

function ship() {
  const { data, prism } = builder();
  prism(mirrored([[0, 1.25], [0.2, 0.4], [0.26, -0.55], [0.12, -0.8]]), 0.3, 0.62, 0.45, 0);
  prism(mirrored([[0, 1.0], [0.16, 0.3], [0.18, -0.5]]), 0.2, 0.3, 1, 2);
  for (const s of [1, -1]) {
    const wing = [[0.2 * s, 0.35], [0.95 * s, -0.75], [0.8 * s, -0.95], [0.18 * s, -0.4]];
    prism(s > 0 ? wing : wing.reverse(), 0.32, 0.42, 0.96, 0);
    const edge = [[0.24 * s, 0.42], [1.05 * s, -0.78], [0.95 * s, -0.75], [0.2 * s, 0.3]];
    prism(s > 0 ? edge : edge.reverse(), 0.34, 0.4, 1, 1);
  }
  prism([[-0.07, 0.35], [0.07, 0.35], [0.05, -0.3], [-0.05, -0.3]], 0.6, 0.7, 0.7, 1);
  prism([[-0.12, -0.72], [0.12, -0.72], [0.12, -0.9], [-0.12, -0.9]], 0.34, 0.52, 0.9, 1);
  return data;
}

function chaser() {
  const { data, prism, polygon } = builder();
  prism(polygon(6, 0.34), 0.3, 0.55, 0.55, 2);
  prism(polygon(6, 0.17), 0.55, 0.68, 0.6, 1);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const turn = ([x, z]) => [x * Math.cos(a) + z * Math.sin(a), z * Math.cos(a) - x * Math.sin(a)];
    prism([[-0.12, 0.25], [0.24, 0.3], [0.42, 0.72], [0.3, 0.98]].map(turn), 0.38, 0.48, 0.98, 0);
    prism([[0.24, 0.3], [0.31, 0.32], [0.5, 0.74], [0.42, 0.72]].map(turn), 0.38, 0.46, 1, 1);
  }
  return data;
}

function gunner() {
  const { data, prism, polygon } = builder();
  prism(polygon(4, 0.62, Math.PI / 4), 0.35, 0.8, 0.5, 0);
  prism(polygon(4, 0.62, Math.PI / 4), 0.2, 0.35, 1, 2);
  prism([[-0.11, 1.25], [0.11, 1.25], [0.13, 0.2], [-0.13, 0.2]], 0.42, 0.62, 0.95, 2);
  prism([[-0.14, 1.32], [0.14, 1.32], [0.14, 1.2], [-0.14, 1.2]], 0.4, 0.64, 1, 1);
  for (const s of [-1, 1]) prism(polygon(5, 0.24), 0.25, 0.7, 0.8, 0, [0.62 * s, -0.25]);
  prism(polygon(4, 0.18, Math.PI / 4), 0.8, 0.9, 0.7, 1);
  return data;
}

function tank() {
  const { data, prism, polygon } = builder();
  prism(polygon(8, 0.85), 0.25, 0.75, 0.75, 0);
  prism(polygon(8, 0.5), 0.75, 1.05, 0.6, 2);
  prism(polygon(8, 0.24), 1.05, 1.15, 0.6, 1);
  const outer = polygon(8, 1.14);
  outer.forEach(([x, z], i) => {
    const [x2, z2] = outer[(i + 1) % 8];
    prism([[x, z], [x2, z2], [x2 * 0.92, z2 * 0.92], [x * 0.92, z * 0.92]], 0.42, 0.56, 1, i % 2 ? 1 : 2);
  });
  return data;
}

function boss() {
  const { data, prism, polygon } = builder();
  prism(polygon(10, 1.5), 0.3, 0.9, 0.8, 0);
  prism(polygon(10, 0.95), 0.9, 1.4, 0.7, 2);
  prism(polygon(10, 0.5), 1.4, 1.75, 0.5, 1);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const turn = ([x, z]) => [x * Math.cos(a) + z * Math.sin(a), z * Math.cos(a) - x * Math.sin(a)];
    prism([[-0.34, 1.2], [0.34, 1.2], [0.1, 2.35], [-0.1, 2.35]].map(turn).reverse(), 0.4, 0.8, 0.94, 0);
    prism([[-0.06, 1.2], [0.06, 1.2], [0.04, 2.2], [-0.04, 2.2]].map(turn).reverse(), 0.8, 0.88, 0.96, 1);
  }
  return data;
}

function box() {
  const { data, prism } = builder();
  prism([[-0.5, 0.5], [0.5, 0.5], [0.5, -0.5], [-0.5, -0.5]], 0, 1, 1, 0);
  return data;
}

export const MESHES = { ship: ship(), chaser: chaser(), gunner: gunner(), tank: tank(), boss: boss(), box: box() };
