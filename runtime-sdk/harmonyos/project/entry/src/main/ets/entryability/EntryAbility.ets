// SPDX-License-Identifier: Apache-2.0
import { UIAbility } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';

export default class EntryAbility extends UIAbility {
  onCreate(): void { AppStorage.setOrCreate('egretActive', false); }

  onWindowStageCreate(stage: window.WindowStage): void {
    stage.loadContent('pages/Index');
  }

  onForeground(): void { AppStorage.setOrCreate('egretActive', true); }
  onBackground(): void { AppStorage.setOrCreate('egretActive', false); }
  onDestroy(): void { AppStorage.setOrCreate('egretActive', false); }
}
