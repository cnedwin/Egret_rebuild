// SPDX-License-Identifier: Apache-2.0
const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('__EGRET_WING_DESKTOP__', {
  shell: 'electron',
  platform: process.platform,
  arch: process.arch
});
