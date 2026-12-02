# EMBERLINE GP — Night Desert Canyon Grand Prix

![EMBERLINE GP](https://make.fun/badge/best-racing-game-20261202-2000.svg)
![Rank](https://make.fun/badge/best-racing-game-20261202-2000/Flowjack94/best-racing-game-20261202-2000/rank.svg)
![Reward](https://make.fun/badge/best-racing-game-20261202-2000/Flowjack94/best-racing-game-20261202-2000/reward.svg)

An original top-down 2D circuit racer for the [make.fun](https://make.fun)
"Make the best racing game" bounty. Three laps around the floodlit
Emberline Canyon at night, against five AI rivals who brake late, drift
the hairpins — and, thanks to rubber-banding, never let the field string
out.

## How to play

Open `game/index.html` in desktop Chrome (or serve `game/` with any
static server). No network, no account, no build step.

- **Drive:** Arrow keys / WASD — steer, throttle, brake. **Space** is the
  handbrake: throw the tail out and drift the corners.
- **Pick a car:** three cars with clearly different handling and
  silhouettes — the balanced **Vortex GT**, the glued-down **Dune Falcon**,
  and the loose, fastest-flat-out **Ember Drift**.
- **Race:** 3 laps, 6 cars, grid start under countdown lights. The HUD
  shows lap, position, race time, best lap, speed and a live minimap.
- **Keys:** `P`/`Esc` pause · `R` restart · `M` mute · `Enter` start.
  Menus and car select also work with the mouse.

Corners reward braking early; the canyon walls and the sand punish
greed. Engine hum, skid noise, countdown beeps and the finish fanfare
are all synthesized in code (WebAudio) — there are no audio files.

## Structure

| File | Job |
| --- | --- |
| `game/index.html` + `game/style.css` | Page shell and chrome |
| `game/main.js` | Bootstrap, game loop, screens, scene presets |
| `game/track.js` | The canyon circuit: spline, sampling, gates, decorations |
| `game/car.js` | The three cars: arcade drift physics + silhouettes |
| `game/ai.js` | Rival drivers: lookahead steering, brake points, rubber-banding |
| `game/audio.js` | Synthesized WebAudio: engine, skid, beeps, fanfare |
| `game/input.js` | Keyboard + mouse |
| `game/race.js` | Grid, countdown, laps, standings, timing, results |
| `game/render.js` | Camera, world, HUD, minimap, menus, particles, skid marks |
| `game/assets/*.png` | Procedural textures (asphalt, canyon rock, desert sand) |

`main.ts` (repo root) copies `game/` and `screenshots/` into the output
directory and writes `dossier.json` with `buildDossier` from the kit's
`vendor/makefun-game.ts`.

## Screenshots

1. `1-race.jpg` — mid-race on the main straight, lap 2, 252 km/h.
2. `2-title.jpg` — title screen and car select.
3. `3-drift.jpg` — drifting the S-curves, smoke and skid marks.
4. `4-finish.jpg` — results: you win the Emberline GP.

## License

MIT — see `LICENSE`.
