import { ChangeDetectionStrategy, Component, signal } from '@angular/core';

const SEEN_KEY = 'nodus-tutorial-seen';

const STEPS = [
  'Drag a drifting shape toward your structure.',
  'Drop it near a node sharing its shape or color — matching both pays more.',
  'If several nodes are close enough, it connects to all of them at once.',
  'Rules and Shop are always available from the buttons in the bottom right.',
];

@Component({
  selector: 'nodus-tutorial',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .wrap { position: fixed; left: 50%; bottom: 90px; transform: translateX(-50%); background: #12172a; border: 1px solid rgba(230,233,242,.2); border-radius: 10px; padding: 14px 18px; max-width: 380px; color: #e6e9f2; font-size: 14px; z-index: 30; }
    .actions { display: flex; justify-content: space-between; align-items: center; margin-top: 10px; }
    button { background: none; border: none; color: #4aa8ff; font-size: 13px; cursor: pointer; padding: 0; }
    .dots { display: flex; gap: 4px; align-items: center; }
    .dot { width: 6px; height: 6px; border-radius: 50%; background: rgba(230,233,242,.3); }
    .dot.active { background: #4aa8ff; }
  `],
  template: `
    @if (visible()) {
      <div class="wrap">
        <div>{{ steps[step()] }}</div>
        <div class="actions">
          <button (click)="skip()">Skip</button>
          <div class="dots">
            @for (i of dotIndexes; track i) { <div class="dot" [class.active]="i === step()"></div> }
          </div>
          <button (click)="next()">{{ step() === steps.length - 1 ? 'Got it' : 'Next' }}</button>
        </div>
      </div>
    }
  `,
})
export class TutorialComponent {
  readonly steps = STEPS;
  readonly dotIndexes = STEPS.map((_, i) => i);
  readonly step = signal(0);
  readonly visible = signal(typeof localStorage !== 'undefined' && localStorage.getItem(SEEN_KEY) !== '1');

  next(): void {
    if (this.step() >= this.steps.length - 1) { this.finish(); return; }
    this.step.update((s) => s + 1);
  }

  skip(): void { this.finish(); }

  private finish(): void {
    this.visible.set(false);
    if (typeof localStorage !== 'undefined') localStorage.setItem(SEEN_KEY, '1');
  }
}
