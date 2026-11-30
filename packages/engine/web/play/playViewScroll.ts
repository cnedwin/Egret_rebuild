// SPDX-License-Identifier: Apache-2.0
// Internal stable scroll alias for existing Play browser imports.
import { gameViewRuntime } from '@egret/engine/ui';
import type * as Shared from '@egret/engine/ui/view-session';
export type { PlayViewScroll, PlayScrollViewport } from '@egret/engine/ui/view-session';
export const createPlayViewScrolls: typeof Shared.createPlayViewScrolls = gameViewRuntime.createPlayViewScrolls;
