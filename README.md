# Senja Circuit — Sunset Racing

[![make.fun](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/Krwanz/best-racing-game-20261202-2000/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/Krwanz/best-racing-game-20261202-2000/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)

A 2D top-down racing game at dusk: three laps around the Senja Circuit
against three rival cars, with a countdown start, braking zones that reward
going in slow and coming out fast, drifting with visible tyre marks, and a
live minimap. No downloads, no sign-in — just you, the sunset, and the
hairpin.

## How to play

```sh
node serve.ts
```

Then open http://localhost:8080 in desktop Chrome.

- **Pick a car** on the title screen (click a card, or use ← →): Kancil is
  balanced, Garuda is fastest on the straight, Komodo grips hardest, and
  Cendrawasih is the violet all-rounder.
- **Drive** with Arrow keys or WASD. **S / ↓** brakes, **Space** is the
  handbrake for drifting, **P** pauses, **R** restarts, **T** hands your car
  to the autopilot (attract mode).
- **Win** by finishing 3 laps first. Brake early for the hairpin, stay on
  the asphalt — the grass is slow — and watch the minimap for the field.

## How it is built

- `game/index.html` + `game/src/*.js` — the whole game, plain ES modules,
  no libraries, no network requests, no build step. Sounds are synthesized
  live with WebAudio.
- `game/src/track.js` — the loop: a Catmull-Rom spline, its geometry and
  corner sharpness.
- `game/src/car.js` — arcade car physics with drift.
- `game/src/ai.js` — the three rival drivers and their racing line.
- `game/src/race.js` — states, laps, positions and results.
- `game/src/render.js` — the dusk canvas: track, cars, HUD and minimap.
- `game/src/input.js` — keyboard and mouse.
- `game/src/audio.js` — synthesized engine, skid and fanfare.
- `game/src/shots.js` — staged screenshot scenes (`?shot=start|corner|finish`).
- `main.ts` — the make.fun entrypoint: copies `game/` and `screenshots/`
  to `/output` and writes `dossier.json`.
- `screenshots/` — three renders of the game itself, taken in a browser.

## License

MIT — see [LICENSE](LICENSE).
