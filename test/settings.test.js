import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLeaderboard } from '../src/leaderboard.js';
import { createSoundSetting, openStorage } from '../src/settings.js';

function fakeStorage() {
  const items = new Map();
  return { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, value) };
}

function refuse() {
  throw new Error('Access denied');
}

test('sound is on by default and each toggle survives a restart', () => {
  const storage = fakeStorage();
  const sound = createSoundSetting(storage);
  assert.equal(sound.isOn(), true);
  assert.equal(sound.toggle(), false);
  assert.equal(createSoundSetting(storage).isOn(), false);
  assert.equal(sound.toggle(), true);
  assert.equal(createSoundSetting(storage).isOn(), true);
});

test('working storage is used as it is', () => {
  const storage = fakeStorage();
  assert.equal(openStorage(() => storage), storage);
});

for (const [name, open] of [
  ['throws on access', refuse],
  ['is null', () => null],
  ['throws on reading', () => ({ getItem: refuse })],
]) {
  test(`storage that ${name} leaves sound and scores working until the page closes`, (t) => {
    t.mock.method(console, 'warn', () => {});
    const storage = openStorage(open);
    const sound = createSoundSetting(storage);
    assert.equal(sound.toggle(), false);
    assert.equal(createSoundSetting(storage).isOn(), false);
    const board = createLeaderboard(storage);
    assert.equal(board.add('AAA', 100), 0);
    assert.equal(board.today()[0].name, 'AAA');
  });
}

test('sound still toggles when storage refuses to save', (t) => {
  t.mock.method(console, 'warn', () => {});
  const sound = createSoundSetting({ getItem: () => null, setItem: refuse });
  assert.equal(sound.toggle(), false);
  assert.equal(sound.isOn(), false);
  assert.equal(sound.toggle(), true);
});
