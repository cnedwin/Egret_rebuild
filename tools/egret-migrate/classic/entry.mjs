// SPDX-License-Identifier: Apache-2.0
import { installClassicRenderer } from './host.mjs';

const here = document.currentScript?.src || document.baseURI,
  { egret } = window,
  asked = new URLSearchParams(location.search).get('egret7-backend');
// A browser without these runs the project as it always did.
if (typeof WeakRef === 'function' && typeof egret?.web?.WebGLRenderer?.prototype.drawDisplayToBuffer === 'function')
  window.egret7 = installClassicRenderer({
    egret,
    loadSdk: () => import(new URL('./egret7-engine.js', here).href),
    backend: asked ?? window.egret7Options?.backend ?? 'auto'
  });
else console.warn('[egret7] The classic renderer goes on: this browser or this egret.web.js is too old for Egret 7.');
