import assert from 'node:assert/strict';
import { test } from 'node:test';
import { effectLevels } from '../src/motion.js';

test('the default look has every effect at full strength', () => {
  for (const [name, level] of Object.entries(effectLevels(false))) assert.equal(Number(level), 1, name);
});

test('reduced motion stops shake, distortion and flicker and weakens every other effect', () => {
  const full = effectLevels(false);
  const reduced = effectLevels(true);
  assert.deepEqual(Object.keys(reduced), Object.keys(full));
  assert.equal(reduced.shake, 0);
  assert.equal(reduced.distortion, 0);
  assert.equal(reduced.flicker, false);
  for (const [name, level] of Object.entries(reduced)) assert.ok(level <= 0.5, name);
});
