// SPDX-License-Identifier: Apache-2.0
// Preserve the existing browser module through the stable shared UI facade.
import { gameViewRuntime } from '@egret/engine/ui';

export type ConfirmCopy = ReturnType<typeof gameViewRuntime.prepareConfirmCopy>;
export const prepareConfirmCopy: typeof gameViewRuntime.prepareConfirmCopy = gameViewRuntime.prepareConfirmCopy;
export const planConfirmLayout: typeof gameViewRuntime.planConfirmLayout = gameViewRuntime.planConfirmLayout;
