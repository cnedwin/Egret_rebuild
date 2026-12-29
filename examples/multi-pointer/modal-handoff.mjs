// SPDX-License-Identifier: Apache-2.0
import { createUiRoot } from '@egret/engine/ui';

// Use only for a new modal that takes over the entire input. Retry a pending
// request on host resume. A closed input or a withdrawn request is terminal.
export function tryCreateModalRoot(options, isCurrent) {
  const { input } = options;
  if (!isCurrent() || input.state !== 'active') return;
  if (input.contacts.length) input.cancelAll('suspended');
  // Cancel handlers can withdraw the request, pause input or close the scene.
  if (!isCurrent() || input.state !== 'active' || input.contacts.length) return;
  return createUiRoot(options);
}
