const SOUND_KEY = 'lightsnare.sound';

// Browsers that ran the game as Skyloop hold their data under these keys.
const FORMER_KEYS = { 'skyloop.scores': 'lightsnare.scores', 'skyloop.sound': SOUND_KEY };

/** Moves data from the former keys. Data already under the current keys wins, and nothing is deleted then. */
export function adoptFormerData(storage) {
  try {
    for (const [former, current] of Object.entries(FORMER_KEYS)) {
      const value = storage.getItem(former);
      if (value === null || storage.getItem(current) !== null) continue;
      storage.setItem(current, value);
      storage.removeItem(former);
    }
  } catch (error) {
    // The former data stays where it is, and the next start tries again.
    console.warn('Former data not moved', error);
  }
}

function createMemoryStorage() {
  const items = new Map();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, String(value)),
    removeItem: (key) => items.delete(key),
  };
}

/**
 * Returns the storage that `open` provides, or one that lasts until the page closes if the browser
 * blocks it. `open` is a function because merely reading `window.localStorage` can throw.
 */
export function openStorage(open) {
  try {
    const storage = open();
    storage.getItem(SOUND_KEY);
    return storage;
  } catch (error) {
    console.warn('Storage unavailable, keeping data until the page closes', error);
    return createMemoryStorage();
  }
}

/** The sound choice. Sound is on until someone turns it off. */
export function createSoundSetting(storage) {
  let on = storage.getItem(SOUND_KEY) !== 'off';
  return {
    isOn: () => on,
    toggle() {
      on = !on;
      try {
        storage.setItem(SOUND_KEY, on ? 'on' : 'off');
      } catch (error) {
        // Full storage must not block the button; the choice then lasts until the page closes.
        console.warn('Sound choice not saved', error);
      }
      return on;
    },
  };
}
