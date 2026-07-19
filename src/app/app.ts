import { Component, inject } from '@angular/core';
import { GameCanvasComponent } from './game-canvas.component';
import { GameService } from './game.service';
import { HudComponent } from './hud.component';
import { TutorialComponent } from './tutorial.component';

@Component({
  selector: 'app-root',
  imports: [GameCanvasComponent, HudComponent, TutorialComponent],
  host: { '[attr.data-theme]': 'svc.theme()' },
  template: `
    <nodus-canvas />
    <nodus-hud />
    <nodus-tutorial />
  `,
})
export class App {
  protected readonly svc = inject(GameService);
}
