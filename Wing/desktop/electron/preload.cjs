// SPDX-License-Identifier: Apache-2.0
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('__EGRET_WING_DESKTOP__', {
  shell: 'electron',
  platform: process.platform,
  arch: process.arch,
  // A build that ended, failed or stopped making progress, told through the system's notifications.
  notify: (title, body) => ipcRenderer.send('egret-wing:notify', { title: String(title), body: String(body ?? '') })
});
