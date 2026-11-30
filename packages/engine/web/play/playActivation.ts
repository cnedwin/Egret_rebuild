// SPDX-License-Identifier: Apache-2.0
// Internal stable activation aliases for existing Play browser imports.
import { gameViewRuntime } from '@egret/engine/ui';
import type * as Shared from '@egret/engine/ui/view-session';
export type { PlayActivationSource, PlayTapActivation, PlayViewActivation } from '@egret/engine/ui/view-session';
export const pointerTapActivation: typeof Shared.pointerTapActivation = gameViewRuntime.pointerTapActivation;
export const semanticTapActivation: typeof Shared.semanticTapActivation = gameViewRuntime.semanticTapActivation;
export const directViewActivation: typeof Shared.directViewActivation = gameViewRuntime.directViewActivation;
export const viewTapActivation: typeof Shared.viewTapActivation = gameViewRuntime.viewTapActivation;
