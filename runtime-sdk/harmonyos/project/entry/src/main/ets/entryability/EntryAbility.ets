// SPDX-License-Identifier: Apache-2.0
import { UIAbility } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { fillsWindow } from '../pages/SurfaceViewport';

export default class EntryAbility extends UIAbility {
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
    }
  }

  onForeground(): void { AppStorage.setOrCreate('egretActive', true); }
  onBackground(): void { AppStorage.setOrCreate('egretActive', false); }
  onDestroy(): void { AppStorage.setOrCreate('egretActive', false); }
}
