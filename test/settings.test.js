import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLeaderboard } from '../src/leaderboard.js';
import { adoptFormerData, createSoundSetting, openStorage } from '../src/settings.js';

function fakeStorage() {
  const items = new Map();
  return { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, value), removeItem: (key) => items.delete(key) };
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

test('data under the former keys moves to the current ones', () => {
  const storage = fakeStorage();
  createLeaderboard(storage).add('AAA', 100);
  storage.setItem('skyloop.scores', storage.getItem('lightsnare.scores'));
  storage.removeItem('lightsnare.scores');
  storage.setItem('skyloop.sound', 'off');
  adoptFormerData(storage);
  assert.equal(createLeaderboard(storage).today()[0].name, 'AAA');
  assert.equal(createSoundSetting(storage).isOn(), false);
  assert.equal(storage.getItem('skyloop.scores'), null);
});

test('former data never replaces current data', () => {
  const storage = fakeStorage();
  storage.setItem('skyloop.sound', 'off');
  storage.setItem('lightsnare.sound', 'on');
  adoptFormerData(storage);
  assert.equal(storage.getItem('lightsnare.sound'), 'on');
  assert.equal(storage.getItem('skyloop.sound'), 'off');
});

test('former data stays in place when storage refuses to save', (t) => {
  t.mock.method(console, 'warn', () => {});
  const storage = { ...fakeStorage(), setItem: refuse, getItem: (key) => (key === 'skyloop.scores' ? '[]' : null), removeItem: () => assert.fail('deleted unsaved data') };
  adoptFormerData(storage);
});
