const KEY = 'lightsnare.scores';

const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();

/**
 * Scores in a Storage object, so the board survives restarts and works without a network.
 * Every call reads storage again because the scoreboard window can clear scores at any time.
 */
export function createLeaderboard(storage, now = Date.now) {
  function read() {
    const saved = storage.getItem(KEY);
    if (saved === null) return [];
    try {
      const entries = JSON.parse(saved);
      if (Array.isArray(entries)) return entries;
    } catch {
      // Handled below together with valid JSON of the wrong shape.
    }
    storage.setItem(`${KEY}.unreadable.${now()}`, saved);
    storage.removeItem(KEY);
    return [];
  }

  const ranked = (entries) =>
    entries.filter((entry) => sameDay(entry.at, now())).sort((a, b) => b.score - a.score || a.at - b.at);

  return {
    /** Today's scores, best first; the earlier score wins a tie. */
    today: () => ranked(read()),

    /** Saves a score and returns its zero-based rank for today. */
    add(name, score) {
      const entry = { name, score, at: now() };
      const entries = [...read(), entry];
      storage.setItem(KEY, JSON.stringify(entries));
      return ranked(entries).indexOf(entry);
    },

    clearToday() {
      storage.setItem(KEY, JSON.stringify(read().filter((entry) => !sameDay(entry.at, now()))));
    },
  };
}
