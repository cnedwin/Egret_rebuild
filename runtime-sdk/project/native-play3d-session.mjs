// SPDX-License-Identifier: Apache-2.0
// Export only the host-injected session, never the browser-owned play3d launcher.
export { createPlay3DSession } from '../../packages/engine/dist/web/world3d/BrowserPlay3D.js';
