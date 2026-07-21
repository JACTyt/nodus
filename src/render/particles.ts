import { Vec2 } from '../engine/types';

interface Particle { pos: Vec2; vel: Vec2; life: number; maxLife: number; color: string; size: number; gravity: boolean; }
interface Pulse { pos: Vec2; r: number; maxR: number; life: number; maxLife: number; color: string; }
interface Float { pos: Vec2; text: string; life: number; maxLife: number; color: string; }

const CONFETTI_HEX = ['#ff4d5e', '#4aa8ff', '#3ce07d', '#b06cff', '#ffd34d'];
const FIREWORKS_HEX = ['#ffd34d', '#ffffff', '#ff9d4d', '#ffe9a8'];
const FIREWORKS_GRAVITY = 220; // px/s^2 — gives fireworks sparks the arcing "falling ember" look

export class Particles {
  private particles: Particle[] = [];
  private pulses: Pulse[] = [];
  private floats: Float[] = [];

  burst(at: Vec2, color: string, count: number, speed: number, style: 'default' | 'confetti' | 'fireworks' = 'default'): void {
    const n = style === 'fireworks' ? Math.round(count * 1.6) : count;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.8);
      const particleColor = style === 'confetti' ? CONFETTI_HEX[Math.floor(Math.random() * CONFETTI_HEX.length)]
        : style === 'fireworks' ? FIREWORKS_HEX[Math.floor(Math.random() * FIREWORKS_HEX.length)]
        : color;
      this.particles.push({
        pos: { ...at }, vel: { x: Math.cos(a) * v, y: Math.sin(a) * v },
        life: 0, maxLife: style === 'fireworks' ? 0.7 + Math.random() * 0.6 : 0.5 + Math.random() * 0.5,
        color: particleColor, size: style === 'fireworks' ? 2 + Math.random() * 3 : 1.5 + Math.random() * 2.5,
        gravity: style === 'fireworks',
      });
    }
  }

  /** Particles converge from a ring around `at` inward toward it — a "sucked into
   * the vortex" effect, used for a wormhole eating a node and for its own collapse. */
  implode(at: Vec2, color: string, count: number, radius: number, speed: number): void {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const startR = radius * (0.6 + Math.random() * 0.4);
      const v = speed * (0.5 + Math.random() * 0.6);
      this.particles.push({
        pos: { x: at.x + Math.cos(a) * startR, y: at.y + Math.sin(a) * startR },
        vel: { x: -Math.cos(a) * v, y: -Math.sin(a) * v },
        life: 0, maxLife: 0.35 + Math.random() * 0.25, color, size: 2 + Math.random() * 2, gravity: false,
      });
    }
  }

  /** Particles streak away from `at` mostly along `dirAngle` — a "darted off"
   * effect, used when an enemy is repelled or flees with a stolen node. */
  flee(at: Vec2, color: string, dirAngle: number, count: number, speed: number): void {
    for (let i = 0; i < count; i++) {
      const a = dirAngle + (Math.random() - 0.5) * 0.6;
      const v = speed * (0.6 + Math.random() * 0.6);
      this.particles.push({
        pos: { ...at }, vel: { x: Math.cos(a) * v, y: Math.sin(a) * v },
        life: 0, maxLife: 0.35 + Math.random() * 0.25, color, size: 1.5 + Math.random() * 2, gravity: false,
      });
    }
  }

  pulse(at: Vec2, color: string, maxR: number): void {
    this.pulses.push({ pos: { ...at }, r: 0, maxR, life: 0, maxLife: 0.45, color });
  }

  float(at: Vec2, text: string, color: string): void {
    this.floats.push({ pos: { x: at.x, y: at.y - 24 }, text, life: 0, maxLife: 1.1, color });
  }

  update(dtS: number): void {
    for (const p of this.particles) {
      p.life += dtS;
      if (p.gravity) p.vel.y += FIREWORKS_GRAVITY * dtS;
      p.pos.x += p.vel.x * dtS; p.pos.y += p.vel.y * dtS;
      p.vel.x *= 0.96; p.vel.y *= 0.96;
    }
    this.particles = this.particles.filter((p) => p.life < p.maxLife);
    for (const p of this.pulses) { p.life += dtS; p.r = (p.life / p.maxLife) * p.maxR; }
    this.pulses = this.pulses.filter((p) => p.life < p.maxLife);
    for (const f of this.floats) { f.life += dtS; f.pos.y -= 28 * dtS; }
    this.floats = this.floats.filter((f) => f.life < f.maxLife);
  }

  draw(ctx: CanvasRenderingContext2D): void {
    for (const p of this.particles) {
      ctx.globalAlpha = 1 - p.life / p.maxLife;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.pos.x, p.pos.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const p of this.pulses) {
      ctx.globalAlpha = 0.6 * (1 - p.life / p.maxLife);
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.pos.x, p.pos.y, p.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (const f of this.floats) {
      ctx.globalAlpha = 1 - f.life / f.maxLife;
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.pos.x, f.pos.y);
    }
    ctx.globalAlpha = 1;
  }
}
