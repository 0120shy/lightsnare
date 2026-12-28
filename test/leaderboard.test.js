import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLeaderboard } from '../src/leaderboard.js';

function fakeStorage(initial = {}) {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, String(value)),
    removeItem: (key) => items.delete(key),
  };
}

const NOON = new Date(2027, 0, 5, 12).getTime();
const DAY = 24 * 60 * 60 * 1000;

test('ranks by score, then by who scored first', () => {
  let time = NOON;
  const board = createLeaderboard(fakeStorage(), () => time++);
  assert.equal(board.add('AAA', 500), 0);
  assert.equal(board.add('BBB', 900), 0);
  assert.equal(board.add('CCC', 500), 2);
  assert.deepEqual(board.today().map((e) => e.name), ['BBB', 'AAA', 'CCC']);
});

test('shows today only, and clearing today keeps other days', () => {
  let time = NOON;
  const board = createLeaderboard(fakeStorage(), () => time);
  board.add('OLD', 100);
  time += DAY;
  board.add('NEW', 50);
  assert.deepEqual(board.today().map((e) => e.name), ['NEW']);
  board.clearToday();
  assert.deepEqual(board.today(), []);
  time -= DAY;
  assert.deepEqual(board.today().map((e) => e.name), ['OLD']);
});

test('scores survive a restart', () => {
  const storage = fakeStorage();
  createLeaderboard(storage, () => NOON).add('AAA', 700);
  assert.equal(createLeaderboard(storage, () => NOON).today()[0].score, 700);
});

for (const bad of ['{broken', '{"a":1}', 'null']) {
  test(`unreadable data ${bad} is set aside, not lost`, () => {
    const storage = fakeStorage({ 'lightsnare.scores': bad });
    const board = createLeaderboard(storage, () => NOON);
    assert.deepEqual(board.today(), []);
    assert.equal(storage.getItem(`lightsnare.scores.unreadable.${NOON}`), bad);
    assert.equal(board.add('AAA', 1), 0);
  });
}
