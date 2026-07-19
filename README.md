# Nodus — Living Structure Builder

A zen, endless structure-building game in the browser. You start with a single
glowing red circle. Abstract shapes drift across the screen; you pull them in
and weave them into a growing, glowing structure using simple type-and-color
connection rules. There is no way to lose — the only question is how large,
dense, and valuable a structure you can build.

> Status: **in development** — see [docs/SPEC.md](docs/SPEC.md) and the
> [implementation plan](docs/superpowers/plans/2026-07-16-nodus-mvp.md).

## How to play

- **Drag a drifting shape** onto your structure. It can attach to any node
  that shares its **type or color**.
- **Perfect matches** (type *and* color) pay ×1.5 with a bigger flourish.
- **Hubs** — nodes with many connections — multiply payouts (up to ×3).
  Build around them.
- **Re-grab leaf shapes** any time and reattach them somewhere better; every
  new connection pays again. Earnings never go down.
- New shape types unlock as your connection count grows: circle → square →
  triangle → pentagon → hexagon → ★ star (rare, gold, expires fast, worth 150).
- Drag the core to move the whole structure. The camera zooms out on its own
  as you build.

Progress autosaves to your browser (localStorage).

## Running locally

```bash
npm install
npm start            # dev server at http://localhost:4200
npm run test:engine  # engine unit tests (Vitest)
npm run build        # production build (dist/)
```

## Architecture

The performance-critical game runs completely outside the UI framework:

- **`src/engine/`** — pure TypeScript game engine (rules, economy, structure
  graph, spawner, camera, persistence). No DOM, no Angular; fully unit-tested
  with Vitest.
- **`src/render/`** — Canvas 2D renderer (glow, tethers, particles, WebAudio
  chimes). Driven by `requestAnimationFrame`.
- **`src/app/`** — thin Angular shell (standalone components + signals,
  zoneless). The engine pushes events; a service mirrors them into signals
  for the HUD. The render loop never enters change detection.

## Tech stack

Angular 21 (standalone + signals, zoneless) · TypeScript · Canvas 2D ·
Vitest · WebAudio · localStorage

## Design

Full game design: [nodus-game-design.md](nodus-game-design.md) ·
Specification: [docs/SPEC.md](docs/SPEC.md)
