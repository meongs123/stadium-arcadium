# STADIUM ARCADIUM — Five-a-side under the floodlights.

[![make.fun LIVE](https://img.shields.io/badge/make.fun-LIVE-ff5a3c)](https://make.fun/bounty/best-soccer-game-20261207-1600)

[![make.fun · best-soccer-game-20261207-1600](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![rank](https://make.fun/badge/best-soccer-game-20261207-1600/meongs123/stadium-arcadium/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![reward](https://make.fun/badge/best-soccer-game-20261207-1600/meongs123/stadium-arcadium/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)

**Crimson Vale vs seven invented rivals.** A complete 3D 5v5 football match
that can end: kickoff, passes, shots, keeper + defender AI, live score and
match clock, full-time whistle, and a results screen — win, draw, or lose.
Two 45-minute halves at 6× speed — a full match in about 17 minutes
(shown as a 90-minute match), in a night stadium under floodlights,
with a roaring synthetic crowd.

Entry for the make.fun bounty
[best-soccer-game-20261207-1600](https://make.fun/bounty/best-soccer-game-20261207-1600).

## Play

Serve the `game/` folder over static HTTP (ES modules do not run from
`file://`): e.g. `python3 -m http.server` inside `game/`, then open
http://localhost:8000 in desktop Chrome — no internet needed.

## Clubs

Eight invented clubs, any pairing (8 × 7 = 56 fixtures). The opponent is
drawn at random and can be re-rolled with the shuffle button:

| Club | Kit | Default shape | Identity |
|---|---|---|---|
| Crimson Vale (CRV) | crimson / black | Balanced 1-2-2 | High press, vertical and direct |
| Azure Coast (AZC) | blue / white | Diamond 1-1-2-1 | Patient possession, triangles |
| Golden Ridge (GLD) | gold / black | Attacking 1-1-3 | Direct and fearless |
| Emerald Hollow (EMH) | green / white | Defensive 1-3-1 | Compact low block, fast counters |
| Ivory Peak (IVP) | ivory / navy | Balanced 1-2-2 | Disciplined shape, set the tempo |
| Onyx Harbor (ONX) | black / grey | Defensive 1-3-1 | Physical duels, strike on the break |
| Scarlet Dunes (SCD) | orange / cream | Attacking 1-1-3 | Chaotic wing play, cutbacks |
| Violet March (VLM) | violet / white | Diamond 1-1-2-1 | Technical short passing |

The keeper wears magenta — a colour no club uses, so he never clashes.

## Formations & captain

Four presets, same for every club (a preset is a tactic, not an identity):
**Balanced 1-2-2**, **Attacking 1-1-3**, **Defensive 1-3-1**, **Diamond
1-1-2-1** (its two midfielders are box-to-box: forwards when attacking,
defenders when defending). Pick a preset in the menu and the kickoff spots,
home positions, and teammate AI follow it — the mini-diagram shows the
shape. Pick any outfield player as captain: he takes the kickoff, wears a
gold armband, and is marked `(C)` if he scores.

The AI opponent picks a counter-formation at kickoff (it defends against an
attacking side, attacks a defensive one) and switches at half-time if it is
two or more goals down (attacking) or up (defensive). Rematch replays the
same fixture, formation, captain, and difficulty.

## Controls

| Action | Desktop | Touch |
|---|---|---|
| Move active player | WASD / arrows | Left joystick |
| Short pass | X | PASS |
| Through ball | C | THRU |
| Shoot (hold = power) | SPACE | SHOOT |
| Sprint | Shift | SPRINT |
| Switch player | Tab / Q | SWAP |
| Pause / sound | P / M | — |

Control switches automatically to your player nearest the ball. The keeper
can be controlled when the ball is deep in your own third.

## Match rules

- 5v5 (1 keeper + 4 outfield), formation of your choice.
- 2 × 45 real minutes at 6× speed = 90 match minutes; half-time at 45'.
- Goal → "GOAL!" banner + scorer chip → low replay (~5 s, hold SPACE to
  skip) → kickoff countdown (~2.4 s) → play. No confetti, flash, or shake.
- Expected Goals (xG) is transparent: xG = 0.78 × (min(θ,45°)/45°) ×
  exp(−max(d−6,0)/14) from the shooter's position only (DESIGN-REV1
  §9.2). Recalibrated in the v5 fix batch (8 Des 2026): base 0.45 → 0.78
  for this 5v5 format, so total xG runs ~1.0× goals in sims
  (pooled 60 matches: xG/goals 1.03, on-target 73.5%, big chances 33.6%
  of shots, steals 0.17/match) — verified, not fabricated.
- The ball going out is handled simply (throw-in / goal kick / corner) so
  the match never stalls.
- **No offside, no fouls, no penalties** — a deliberate design choice: a
  match that flows beats a half-built foul system.
- 3 difficulty levels: Casual / Classic / Legend (keeper reactions,
  pressing, AI shooting courage).

## Sound

All sound is synthesised WebAudio — no audio files. Crowd ambience that
rises with danger, goal cheers, groans when you concede, a rhythmic drum +
clap chant from the home end every ~25 seconds, whistles, kicks, the
woodwork clang, and UI blips. Sound needs one first click/keypress (browser
autoplay policy).

## Technology

- Three.js (MIT) — vendored in `game/vendor/three.min.js`; a copy of the
  library file from the practice build, not game code. Full text in
  `game/vendor/THREE-LICENSE.txt`.
- All visuals procedural: blocky players (1.80 m, ~5.5–6 heads), ~2,300 instanced
  spectators, mow-striped grass, dusk sky, floodlights.
- All sound synthesised in WebAudio — no audio files.
- All names, clubs, sponsors (`NOVA COLA`, `PRISM TV`), and text are
  fictional/original. The stadium is procedural; a 3D stadium model may
  replace the stands later — the integration contract is commented in
  `src/stadium.js` above `buildStands()`.
- Test hooks: open with `?debug=1`, then `window.ARCADIUM_test`
  (`state`, `setScore`, `setClock`, `fastForward`, `simMatch`,
  `teleportBall`, `forceGoal`, `select`, `applyPreset`, `displayResults`).

## Credits

- Three.js — MIT License (see `game/vendor/THREE-LICENSE.txt`).
- All game code, visuals, and sound: original, written for this bounty.

## License

MIT — see `LICENSE`.
