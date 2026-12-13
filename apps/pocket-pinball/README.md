# Pocket Pinball

A portrait, offline arcade pinball machine for Open Mini Apps. Four original
tables, a custom 2D pinball solver, procedural synth audio and local progression.

## Play

- Hold the left or right half of the playfield to raise that flipper.
- While the ball is in the shooter lane, drag down and release for power, or tap
  for a standard launch. The tap gesture can be disabled in Pause → settings.
- Desktop: Left/A and Right/D flip, Space charges the plunger, Escape pauses.
- Three-ball Classic is the default. Time Attack, Survival and Zen reuse the same
  table and rules with different ball and clock rules.

## Tables

| Table | Unlock | Signature |
| --- | --- | --- |
| Neon Arcade | Available | Synthwave loops, three bumpers, spinner |
| Deep Space | High Roller (100,000 in one game) | Black hole saucer, asteroid bank |
| Cyber City | Mission Control (5 missions total) | DATA stand-ups and energy core |
| Ancient Temple | Millionaire (1,000,000 in one game) | Trap-door saucer, scarab vault |

Every table has its own palette, audio scale, bumper layout, target set,
missions, scoring values and decoration painter.

## Playfield

Each table is dressed like a classic machine rather than a single backdrop:

- **Mini bumpers** (three per table): small, bright pop bumpers in the upper
  field. They score on their own and never count toward the three big A/B/C
  bumpers, so bumper missions keep their meaning.
- **Rubber posts**: lively, scoreless bounces between the minis.
- **Orbit stars**: four rollover stars on the side lanes. Light all four for a
  bonus; they carry over to the next ball like the top lanes.
- **Ribbon lanes and painted swooshes** along the orbits, a dotted ring chase,
  arrow/diamond/chevron insert lights, themed veins (lightning, circuit or
  cracks) and a marquee of bulbs around the cabinet.
- **Light show**: everything chases slowly while you play and speeds up and
  cycles colour on missions, jackpots, multiball, lane and star bonuses.

New elements are data in `tables.js` (`minis`, `posts`, `stars`, `art`); all of
the art is procedural vector drawing, so it adds about 10 KB and no assets.

### Neon Arcade: printed look, shot chain and kicker

Neon Arcade is the first table with the "classic machine" treatment; the others
keep the glow look until this one is approved.

- **Printed art** (`art.style: 'print'`): flat spot colours and heavy outlines
  like a screen-printed playfield: a sunburst behind a banded sun, 80s
  arcade-carpet confetti kept clear of everything you aim at, a striped curb and
  opaque plastic ramps (cast shadow, chrome rail, lit edge) over the two orbits.
- **Shot chain**: one shot at a time flashes. Make it for a growing bonus
  (`scores.chain` × the chain length, capped) and the next one lights. Every
  fourth shot in a row raises the multiplier. An ignored shot moves on after
  16 s without breaking the chain; really losing the ball ends it, a saved ball
  or a drained multiball ball does not. Defined by `chain: [...]` in the table
  data and described once in `shots.js`.
- **Guide lights**: rings on exactly what the active mission still needs
  (the bumpers not yet hit, the loop not yet made).
- **Sunset kicker**: the sun is a hole. It holds the ball, spits it back down
  into the bumper cluster at a fanned angle, and every fourth capture
  (`multiballEvery`) starts multiball. Three lamps beside it show progress.

## Physics

The solver is original and purpose-built (`src/physics.js`) instead of a general
rigid-body dependency:

- circles, thick line-segment capsules and rotating capsule flippers;
- fixed 240 Hz steps with rendering interpolation and a 1,780 table-unit/s speed
  cap, which keeps a 9-unit ball from tunneling through 13-unit surfaces even at
  full speed;
- positional relaxation, restitution, tangent friction, ball-ball collisions,
  rolling/spin values, variable plunger power and one-way gates;
- flippers are moving colliders: their surface velocity (`ω × r`) participates in
  the impulse, so contact point and timing change the shot;
- automatic slow-ball search, a nudge, then a score-free rescue after repeated
  failures;
- saucer holds move the ball clear on eject so it cannot be swallowed in a loop.

Matter.js or Planck.js would add a dependency and bundle weight and still need
custom flippers, one-way gates, saucers and scoring contacts. At this scale a
focused solver is smaller, deterministic and easier to test.

## Architecture

```
src/
  physics.js    collision solver and world state
  table.js      turns table data into walls, sensors and flippers
  tables.js     four tables: layout, scoring, missions, palette, audio, art data
  art.js        playfield dressing: layout (pure), printed art, lit sprites
  shots.js      shot catalog, shot chain picking and mission guide points
  game.js       score, combo, multiplier, missions, multiball, modes
  profile.js    high scores, stats, achievements, unlocks, settings
  input.js      multi-touch flippers, plunger drag, keyboard
  audio.js      procedural Web Audio music and SFX, haptics fallback
  render.js     cached playfield art, dynamic lights, effects, balls
  app.js        screens, HUD, dialogs, lifecycle, persistence, fixed loop
  strings.js    English and Korean interface copy
```

The rules and physics modules are DOM-free, so the Jest suite can play complete
balls and games without a browser. The renderer uses a high-resolution static
table cache and pools particles and score labels.

## Progression

High scores are stored per table and mode in IndexedDB. Lifetime stats include
games, total score, best combo, longest game, longest survival, missions,
multiballs, jackpots, skill shots, spinner revolutions and balls played. Eight
achievements unlock three tables and are shown in Records. Music, sound, haptics
and tap-to-launch are independent settings.

## Tests

```bash
npx jest --watchman=false test/apps/pocket-pinball.test.ts
MINIAPPS_BROWSER=1 npx jest --watchman=false test/apps/pocket-pinball.browser.test.ts
npm run miniapps -- build pocket-pinball
npm run miniapps -- screenshots pocket-pinball
```

The browser flow covers simultaneous two-thumb flippers, drag/tap launch,
pause/background pause, game over, IndexedDB persistence, all four tables,
portrait/tall/landscape viewports and a measured rally above 30 fps (it measures
about 60 fps at 390 × 844, DPR 2 on the development machine).

## Known limits

- All tables share the cabinet shell and flipper geometry; their inner layouts,
  missions, scoring and art are distinct.
- Ribbon lanes and plastic ramps are painted art over the orbit paths, not tube
  colliders: the ball rolls on the playfield beneath them.
- The shot chain and guide lights are on Neon Arcade only for now.
- Mini bumpers and posts are kept out of the flipper shot lane on purpose, so
  straight flipper shots stay clean.
- Loops are detected with upward entrance gates and a top gate rather than
  enclosed tube colliders.
- Ball spin is friction-coupled and visual, not a full Magnus-force model.
- Haptics use `navigator.vibrate`; the public Runtime 1 host contract has no
  native haptics permission.
- A game in progress is not saved; completed scores and progression are.
- No online leaderboards, accounts, purchases or ads, by design.

All table art, sounds and code in this app are original. There are no remote
assets, third-party libraries or copyrighted audio.
