// SPDX-License-Identifier: Apache-2.0
// Internal stable parts aliases; old Web view keeps its exported identities.
import { gameViewRuntime } from '@egret/engine/ui';
import type * as Shared from '@egret/engine/ui/view';
export type { Badges, CompactOptions, Request } from '@egret/engine/ui/view';
export const createBadges: typeof Shared.createBadges = gameViewRuntime.createBadges;
export const createRequest: typeof Shared.createRequest = gameViewRuntime.createRequest;
export const formatCompact: typeof Shared.formatCompact = gameViewRuntime.formatCompact;
export const keyCap: typeof Shared.keyCap = gameViewRuntime.keyCap;
