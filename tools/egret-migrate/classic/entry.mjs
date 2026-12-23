// SPDX-License-Identifier: Apache-2.0
import { installClassicRenderer } from './host.mjs';

const here = document.currentScript?.src || document.baseURI;
window.egret7 = installClassicRenderer({
  egret: window.egret,
  loadSdk: () => import(new URL('./egret2d.mjs', here).href),
  backend: new URLSearchParams(location.search).get('egret7-backend') ?? 'auto'
});
