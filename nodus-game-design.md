# Nodus — Living Structure Builder

*Working title. "Nodus" (Latin: knot / connection) — swap freely.*

## Pitch

A zen, endless structure-building game in the browser. You start with a single
red circle. Abstract shapes drift across the screen; you pull them in and
weave them into a growing structure using simple type-and-color connection
rules. There is no way to lose — the only question is how large, dense, and
valuable a structure you can build. Built entirely from primitives (circles,
squares, triangles, and friends) with glow, particles, and satisfying snap
feedback carrying the "wow" factor instead of art assets.

Closest reference points: *Osmos* (calm growth-as-play), Qwirkle (shape/color
matching), molecule-builder toys (physical, freeform construction).

## Core Loop

1. The player starts with one red circle — the seed of the structure.
2. Shapes (circle, square, triangle, later pentagon/hexagon/star) in a range
   of colors drift across the canvas on gentle, varied paths.
3. **Click-drag a flying shape** → it detaches from its flight path and
   becomes freely draggable, following the cursor/touch.
4. **Drag it near the structure** → any node within snap range that could
   validly accept it shows a live preview (ghost outline + projected payout).
5. **Release near a node** → if valid, the shape snaps into place, a
   connection forms, payout is added, and a particle burst + brief pulse
   plays. If released in empty space, the shape drifts back into the flying
   pool after a short delay (nothing is ever lost).
6. **Already-connected shapes can be re-grabbed** at any time — dragged to a
   different node, swapped, or pulled off entirely and let go to rejoin the
   pool. Every new connection pays out again, so re-optimizing an existing
   structure is a legitimate, ongoing strategy, not just a one-time setup.
7. There is no fail state, no timer (unless a later mode adds one), and no
   penalty for experimentation. The structure only ever grows or reshapes.

## Controls

- **Drag core / structure**: reposition the whole structure on screen.
- **Click-drag a flying shape**: pull it out of its flight path.
- **Drag onto a node**: preview + connect.
- **Drag off a node**: detach / relocate.

## Connection Rule

A shape may connect to a structure node if it shares its **type OR its
color** with that node (not necessarily both). This is deliberately
permissive — there is no invalid drop, only *better* and *worse* ones —
which supports the "can't lose" design while still giving players a
meaningful choice about where to build.

- **Partial match** (type OR color): standard payout.
- **Perfect match** (type AND color): payout ×1.5, with a stronger visual
  flourish (brighter burst, richer particle color).

## Scoring & Economy

- **Base value by shape rarity** (tune during playtesting):
  - Circle: 10
  - Square: 15
  - Triangle: 20
  - Pentagon: 35
  - Hexagon: 50
  - Star (rare, gold, time-limited on screen): 150
- **Connection payout** = `base value × match multiplier × hub multiplier of the target node`
  - Match multiplier: 1.0 (partial) or 1.5 (perfect)
  - Hub multiplier: `1 + 0.25 × (existing connections on that node − 1)`,
    capped (e.g. at 3.0×). A node with only 1 connection has no bonus; a
    node with 5+ connections becomes a glowing, high-value hub worth
    actively building around.
- **Total earnings** is cumulative across the whole session and never
  decreases, even when a shape is detached — this keeps re-optimizing
  risk-free. A separate **"structure worth"** stat can show the current
  live value of everything attached, for players who like optimizing.

## Shape & Color Palette

- Shapes (unlocked progressively): circle, square, triangle, pentagon,
  hexagon, star (rare).
- Colors: a small fixed palette (e.g. red, blue, green, purple, gold-for-rare)
  keeps matching legible at a glance — more than 5–6 colors starts to hurt
  readability against the type/color-match rule.

## Progression (no fail state, so growth itself is the difficulty curve)

- New shape types unlock at connection-count milestones (e.g. 5 / 15 / 30 /
  50 / 80 total connections).
- As the structure grows, flying shapes spawn faster and move faster
  (e.g. `spawnInterval = max(0.4s, 2s − structureSize × 0.02s)`), so
  late-game play becomes a throughput/attention challenge even without any
  way to "lose."
- Occasional rare/gold shapes drift more slowly but disappear after a short
  window, giving players an opt-in reason to chase big payouts.
- Camera slowly zooms out as the structure grows, so it stays framed and the
  scale of what's been built is always visible — likely to be the single
  biggest "wow" moment in a demo.

## Visual Style

- Dark background (near-black navy/charcoal) so glowing primitives pop.
- Neon outlines on flat-fill shapes; soft outer glow scaled to value/rarity.
- Tether lines between connected nodes rendered as glowing gradients between
  the two shapes' colors.
- Hubs (nodes with multiple connections) pulse gently, brightness/frequency
  scaling with their multiplier — gives the structure a "living organism"
  read as it grows.
- Connect feedback: particle burst + brief radial pulse; perfect matches get
  a stronger, brighter version.

## Suggested Tech Stack

- **Rendering/game loop**: Canvas 2D (or PixiJS if you want WebGL
  performance headroom for hundreds of shapes) driven by
  `requestAnimationFrame`, kept independent of any UI framework's change
  detection — this is a good interview talking point (separating a
  performance-critical render loop from reactive state).
- **UI/HUD layer** (score, unlock notifications, menus): Angular 17
  standalone + signals, consistent with your other current project, wrapping
  the canvas as a component and syncing state via signals rather than
  driving the loop itself.
- **State**: plain objects/classes for shapes and nodes, with a lightweight
  spatial index (grid or simple radius check) for snap-detection once shape
  counts get large.

## Why This Works as a Portfolio Piece

- Meaningful, discussable systems: connection rules, hub multiplier
  balancing, spawn/difficulty curves — all good "walk me through a design
  decision" interview material.
- Visually impressive without needing art assets or a design background.
- Clean architecture story: decoupling a real-time render loop from a
  reactive UI framework is a genuinely useful thing to have shipped and be
  able to explain.
- Small enough in scope to actually finish and polish, which matters more
  for a portfolio than raw feature count.

## Open Questions for Next Pass

- Persistence: should the structure save between sessions (localStorage /
  backend), or reset each visit?
- Any audio? Even minimal chimes on connect could add a lot to the "feel."
- Mobile/touch: drag-based interaction should translate well, but worth a
  pass on hit-target sizing for touch once a prototype exists.
