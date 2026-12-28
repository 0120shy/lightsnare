# Lightsnare

A 90-second browser action game for an event booth. The player dashes through drones on a rainy
rooftop. Every dash leaves a trail of light, and crossing that trail destroys everything inside the
loop. The run ends with the Warden, a boss that only loops can damage.

## Run

Requires Node.js 22 or later and a browser with WebGL 2. There are no dependencies to install.

    npm start

Open http://localhost:5180. Set `PORT` to use another port. Add `?seed=1` to replay the same random
sequence.

## Play

- Click or tap: dash toward that point. Each kill restores one of the three dash charges.
- Move the pointer: drift slowly.
- Cross your own trail: detonate the loop. Before the click, a faint outline shows the loop that the
  dash would close and rings mark what it would catch. Five or more kills in one loop is an ACE, which adds 1000
  points and one health.
- Red drones chase, yellow drones shoot, purple tanks and the Warden can only be hurt by loops.
- Five hits end the run, and the Warden's arrival restores one. Trapping the Warden three times wins it
  and adds 1000 points per health and 100 per second left.
- After a run, enter three initials to join today's scores, or click elsewhere to go again.

## Sound and motion

- The button in the bottom right corner turns all sound on or off, on every screen. It works by mouse,
  touch, or Tab and then Space or Enter. The browser remembers the choice.
- If the system asks for reduced motion (`prefers-reduced-motion`), the game drops camera shake,
  flicker and slow motion and strongly dims flashes, shockwaves and the win sequence. Enemy warnings,
  aim lines and the loop preview stay as they are, and so do the rules.

## Booth setup

Open http://localhost:5180/board.html in a second window of the same browser and move it to the
audience monitor. It shows the live score, the next score to beat and today's ranking, without a
network. Scores stay in that browser's local storage. To clear the day, open `board.html?operator`.
If the browser blocks local storage, the game still runs, but scores and the sound choice last only
until the page closes, and the audience screen does not work.

An abandoned result screen returns to the title by itself. Resolution drops automatically when the
graphics hardware cannot keep up.

## Test

    npm test

Set `STATS=1` to print how long simulated players last, which helps when tuning difficulty.

## Structure

- `src/sim.js`: rules, enemies, scoring; runs without a browser
- `src/view.js`, `src/shaders.js`, `src/meshes.js`: WebGL 2 rendering and effects
- `src/sound.js`: synthesized music and effects
- `src/settings.js`: sound choice, and a fallback for blocked storage
- `src/motion.js`: effect strengths for the default look and for reduced motion
- `src/main.js`: input, screens and frame loop
- `src/leaderboard.js`: scores in local storage
- `src/board.js`: audience screen

## License

[MIT](LICENSE)
