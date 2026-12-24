// SPDX-License-Identifier: Apache-2.0
import type common from '@ohos.app.ability.common';
import { PhoneSense, SenseReply } from './PhoneSenses';

/** A game that uses none. The export writes this file anew for one that does. */
export function sensesOf(_context: common.UIAbilityContext, _reply: SenseReply): PhoneSense[] { return []; }
