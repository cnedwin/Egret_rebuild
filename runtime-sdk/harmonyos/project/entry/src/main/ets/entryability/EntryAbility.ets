// SPDX-License-Identifier: Apache-2.0
import { UIAbility } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';

export default class EntryAbility extends UIAbility {
  onCreate(): void { AppStorage.setOrCreate('egretActive', false); }

  async onWindowStageCreate(stage: window.WindowStage): Promise<void> {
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
