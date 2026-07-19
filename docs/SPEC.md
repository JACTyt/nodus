# Nodus — Specification (v1)

Derived from `nodus-game-design.md`. This document turns the design into
testable requirements and records the decisions made where the design left
questions open.

## 1. Overview

Nodus is a zen, endless, browser-based structure-building game. The player
starts with a single red circle (the **seed**) and weaves drifting abstract
shapes into a growing structure using a permissive type-or-color connection
rule. There is no fail state; the goal is cumulative earnings and the size /
density of the structure.

- **Platform:** modern desktop + mobile browsers (pointer events).
- **Rendering:** Canvas 2D driven by `requestAnimationFrame`, independent of
  the UI framework.
- **UI/HUD:** Angular (standalone components + signals) wrapping the canvas.
- **Engine:** pure TypeScript, framework-free, unit-tested with Vitest.

## 2. Definitions

| Term | Meaning |
|---|---|
| Seed | The initial red circle node. Cannot be removed. |
| Node | A shape that is part of the structure. |
| Connection | An edge between two nodes. Created when a shape attaches. |
| Flying shape | A shape drifting across the canvas, not yet attached. |
| Leaf | A node with exactly one connection. |
| Hub | A node with 2+ connections (earns a payout multiplier for attachers). |
| Earnings | Cumulative score. Never decreases. |
| Structure worth | Sum of the payout each currently-attached node earned when it attached. Decreases when nodes detach. |

## 3. Functional requirements

### 3.1 Shapes & colors

- **FR-1** Shape types: `circle`, `square`, `triangle`, `pentagon`,
  `hexagon`, `star`.
- **FR-2** Base values: circle 10, square 15, triangle 20, pentagon 35,
  hexagon 50, star 150.
- **FR-3** Standard colors: red, blue, green, purple. Stars are always gold;
  gold appears on no other shape.

### 3.2 Connection rule & economy

- **FR-4** A shape may attach to a node iff it shares **type OR color** with
  that node. (Stars therefore attach only to stars, or to nothing gold —
  i.e. only via type match.)
- **FR-5** Payout = `round(baseValue × matchMultiplier × hubMultiplier)`.
  - matchMultiplier: 1.0 partial (type or color), **1.5 perfect** (type and
    color).
  - hubMultiplier: `min(3.0, 1 + 0.25 × max(0, existingConnections − 1))`,
    where `existingConnections` is counted on the target node **before** the
    new connection.
- **FR-6** Earnings are cumulative and never decrease. Detaching a node does
  not refund or subtract anything. Re-attaching pays out again.
- **FR-7** Structure worth = sum of the attach payout stored on each live
  node (seed = 0).

### 3.3 Progression

- **FR-8** Shape unlocks by cumulative connection count (never decreases):
  circle at 0, square at 5, triangle at 15, pentagon at 30, hexagon at 50,
  star at 80.
- **FR-9** Spawn interval (seconds) = `max(0.4, 2.0 − structureSize × 0.02)`
  where structureSize = number of nodes. Cap concurrent flying shapes at 40.
- **FR-10** Stars drift slower than other shapes and expire (fade out and
  despawn) 8 seconds after spawning if not grabbed. Grabbing pauses expiry;
  releasing to empty space restarts an 8-second window.
- **FR-11** The camera eases (zoom + pan) to keep the whole structure framed
  with padding as it grows. Zoom never exceeds 1× (it only zooms out).

### 3.4 Interaction

- **FR-12** Pointer-down on a flying shape grabs it; it follows the pointer
  while held.
- **FR-13** While dragging, the nearest valid target node within snap range
  (60 world px) shows a live preview: ghost outline at the projected
  position, a tether hint, and the projected payout (styled distinctly for
  perfect matches).
- **FR-14** Release with a valid preview → the shape attaches at the
  projected position, payout is added, particle burst + radial pulse play
  (stronger for perfect matches).
- **FR-15** Release with no valid preview → the shape rejoins the flying
  pool from its current position with a gentle new drift velocity. Nothing
  is ever lost.
- **FR-16** Pointer-down on a **leaf** node detaches it and it becomes the
  dragged shape (same rules as FR-13..15 on release). The seed and any node
  with 2+ connections cannot be detached. *(Decision: leaf-only detachment
  keeps the graph connected without re-parenting rules — see §7.)*
- **FR-17** Pointer-down on the seed or a non-leaf node drags the whole
  structure (all node positions translate with the pointer).
- **FR-18** Touch works with the same interactions (pointer events,
  `touch-action: none` on the canvas).

### 3.5 HUD

- **FR-19** HUD shows: total earnings, structure worth, connection count,
  and progress toward the next shape unlock.
- **FR-20** Unlocking a shape shows a transient toast ("Triangle
  unlocked!"). A payout float ("+42") appears at the connection point (drawn
  in-canvas).

### 3.6 Persistence *(decision on open question)*

- **FR-21** Game state (nodes, connections, earnings, connection count)
  autosaves to `localStorage` every 5 seconds and on page hide, and restores
  on load. A "Reset" button in the HUD clears the save and restarts with a
  fresh seed (with a confirm step).

### 3.7 Audio *(decision on open question)*

- **FR-22** Minimal WebAudio chime on connect: pitch scales with payout;
  perfect matches add a harmonic. No audio assets; synthesized only. Audio
  context is created on first user gesture (browser autoplay policy).

## 4. Visual style

- Near-black navy background (`#0b0e17`).
- Shapes: flat fill at low alpha + neon stroke in the shape's color + outer
  glow (canvas `shadowBlur`) scaled to value/hub multiplier.
- Tethers: lines with a linear gradient between the two nodes' colors, with
  glow.
- Hubs pulse gently; pulse intensity scales with hub multiplier.
- Connect feedback: particle burst (18 particles; 28 + brighter for
  perfect) plus an expanding radial ring.
- Palette: red `#ff4d5e`, blue `#4aa8ff`, green `#3ce07d`, purple
  `#b06cff`, gold `#ffd34d`.

## 5. Architecture

```
src/
  engine/            pure TS, no DOM/Angular imports, fully unit-tested
    types.ts         shared types (ShapeType, Vec2, FlyingShape, StructureNode…)
    config.ts        all tuning constants + unlock table
    rules.ts         canConnect / isPerfectMatch / hubMultiplier / payout
    structure.ts     Structure class (nodes, attach, detach, worth, bounds)
    spawner.ts       spawn interval, weighted type pick, flight update
    camera.ts        world<->screen transform + ease-to-fit
    game.ts          orchestrator: state, update(dt), pointer API, events
    persistence.ts   serialize / deserialize / localStorage save-load
  render/            Canvas 2D, no Angular imports
    shapes.ts        path tracing per shape type
    particles.ts     particle bursts + radial pulses
    renderer.ts      full-frame draw (bg, tethers, nodes, flying, preview)
    sound.ts         WebAudio connect chime
  app/               Angular shell
    game.service.ts  owns Game instance, exposes signals, autosave
    game-canvas.component.ts  canvas, rAF loop, pointer events
    hud.component.ts score, unlock progress, toasts, reset
```

The render loop never runs inside Angular change detection; the engine
pushes events, and the service mirrors them into signals.

## 6. Acceptance criteria (v1 done =)

1. All engine unit tests pass (`npx vitest run`).
2. `npm start` serves the game; a red seed circle sits center-screen and
   shapes drift in.
3. Drag-and-snap works with live ghost preview and payout numbers; invalid
   releases return shapes to the pool.
4. Perfect matches visibly and audibly differ from partial ones.
5. Leaf detach + re-attach works and increases earnings.
6. Camera zooms out smoothly as the structure grows.
7. Unlock toasts appear at 5/15/30/50/80 connections; stars appear, expire,
   and pay 150+.
8. Reloading the page restores the structure and earnings; Reset clears it.

## 7. Decisions & non-goals

- **Leaf-only detach** (FR-16): the design allows re-grabbing "already
  connected shapes"; restricting to leaves avoids graph-splitting /
  re-parenting complexity in v1. Revisit if playtesting demands it.
- **No backend**: persistence is localStorage only.
- **No game modes, timers, or achievements** in v1.
- **PixiJS not used**: Canvas 2D is sufficient at the v1 shape counts
  (≤ 40 flying + structure); the engine/render split leaves room to swap.
