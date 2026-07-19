export class Sound {
  private ctx: AudioContext | null = null;

  unlock(): void {
    if (!this.ctx && typeof AudioContext !== 'undefined') this.ctx = new AudioContext();
    this.ctx?.resume();
  }

  chime(payout: number, perfect: boolean): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const freq = 380 + Math.min(520, payout * 3);
    this.tone(freq, t, 0.35, 0.08);
    if (perfect) this.tone(freq * 1.5, t + 0.06, 0.4, 0.06); // add a fifth
  }

  private tone(freq: number, at: number, dur: number, gainPeak: number): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(gainPeak, at + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(at);
    osc.stop(at + dur + 0.05);
  }
}
