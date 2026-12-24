# Skycall

A 90-second browser game about shot-calling. Raiders approach three gates, scouts report what they
see, and the player blocks the gate where the largest group ends up. Calling early scores more;
waiting reveals whether the raiders have moved.

## Run

Requires Node.js 22 or later. There are no dependencies to install.

    npm start

Open http://localhost:5180. Set `PORT` to use another port. Add `?seed=1` to replay the same rounds.

## Play

- Start: Space, Enter or tap.
- Call a gate: `1` `2` `3`, arrow keys, or tap a lane.
- After a run, enter three initials to join today's scores.
- The latest report for a gate replaces earlier ones. Jammed reports are always false.

## Booth setup

Open http://localhost:5180/board.html in a second window of the same browser and move it to the
audience monitor. It updates after every run without a network. Scores stay in that browser's local
storage; the board shows the current day only. To clear the day, open `board.html?operator`.

An idle game returns to the title screen by itself.

## Test

    npm test

The tests check that every round is solvable from its honest reports and that shortcuts, such as
always choosing the largest number heard, stay unreliable.

## Structure

- `src/round.js`: levels and round generation
- `src/session.js`: phases, scoring, caller type
- `src/leaderboard.js`: scores in local storage
- `src/board.js`: audience scoreboard
- `src/view.js`, `src/audio.js`: canvas rendering, synthesized sound
- `src/main.js`: input and frame loop
