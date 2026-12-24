// SPDX-License-Identifier: Apache-2.0
import { AbilityConstant, UIAbility } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { fillsWindow } from '../pages/SurfaceViewport';

export default class EntryAbility extends UIAbility {
  private warnings: number = 0;

  onCreate(): void { AppStorage.setOrCreate('egretActive', false); }

  async onWindowStageCreate(stage: window.WindowStage): Promise<void> {
    if (fillsWindow(this.context.resourceManager)) {
      try {
        const main = stage.getMainWindowSync();
        await main.setWindowLayoutFullScreen(true);
        await main.setWindowSystemBarEnable([]);
      } catch (error) {
        console.warn('Egret leaves the system bars of this window: ' + String(error));
      }
    }
    try {
      await stage.loadContent('pages/Index');
    } catch (error) {
      console.error('Egret failed to load its game page: ' + String(error));
      return;
    }
    // A page that leaves the system bars to the system does not lie behind them, and the window is white there.
    try { stage.getMainWindowSync().setWindowBackgroundColor('#000000'); }
    catch (error) { console.warn('Egret leaves the colour of this window: ' + String(error)); }
  }

  onForeground(): void { AppStorage.setOrCreate('egretActive', true); }
  onBackground(): void { AppStorage.setOrCreate('egretActive', false); }
  /** The page tells the game, which gives up the pictures that it does not show. A number of its own makes each warning new. */
  onMemoryLevel(level: AbilityConstant.MemoryLevel): void {
    this.warnings++;
    const kind = level === AbilityConstant.MemoryLevel.MEMORY_LEVEL_CRITICAL ? 'critical' : 'moderate';
    AppStorage.setOrCreate('egretMemory', `${this.warnings}:${kind}`);
  }
  onDestroy(): void { AppStorage.setOrCreate('egretActive', false); }
}
