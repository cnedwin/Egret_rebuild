// SPDX-License-Identifier: Apache-2.0
/**
 * What a browser's graphics are: its version, the WebGL2 and WebGL renderers and vendors (unmasked through
 * `WEBGL_debug_renderer_info` where the browser gives it), and whether WebGPU gives an adapter. A Windows runner's
 * headless Edge has no GPU and draws in software; when a game's graphics do not start, these lines tell a machine
 * without graphics from a fault of the game. `scripts/browser-info.mjs` prints them for each CI runner.
 */

/**
 * Reads the graphics of the browser that `page` (a Playwright page) runs in. It never throws: what it cannot read is
 * told as such. WebGPU's adapter is waited for at most `timeoutMs`.
 */
export async function graphicsInfo(page, { timeoutMs = 3000 } = {}) {
  let browser = '';
  try {
    browser = page.context().browser()?.version() || '';
  } catch {}
  try {
    const seen = await page.evaluate(async wait => {
      const probe = kind => {
        try {
          const canvas = document.createElement('canvas');
          const gl = canvas.getContext(kind);
          if (!gl) return { ok: false, error: `getContext('${kind}') gave null` };
          const debug = gl.getExtension('WEBGL_debug_renderer_info');
          const found = {
            ok: true,
            renderer: String(gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
            vendor: String(gl.getParameter(debug ? debug.UNMASKED_VENDOR_WEBGL : gl.VENDOR)),
            unmasked: Boolean(debug)
          };
          gl.getExtension('WEBGL_lose_context')?.loseContext();
          return found;
        } catch (error) {
          return { ok: false, error: String(error?.message || error) };
        }
      };
      let webgpu = isSecureContext ? 'unavailable (navigator.gpu is absent)' : 'not offered (not a secure context)';
      if (navigator.gpu) {
        try {
          const adapter = await Promise.race([
            navigator.gpu.requestAdapter(),
            new Promise(resolve => setTimeout(() => resolve('timeout'), wait))
          ]);
          if (adapter === 'timeout') webgpu = `no adapter within ${wait} ms`;
          else if (!adapter) webgpu = 'no adapter';
          else {
            const info = adapter.info || {};
            const named = [info.vendor, info.architecture, info.device, info.description].filter(Boolean).join(' ');
            webgpu = `adapter${named ? ` ${named}` : ''}${adapter.isFallbackAdapter ? ' (fallback)' : ''}`;
          }
        } catch (error) {
          webgpu = `requestAdapter failed: ${error?.message || error}`;
        }
      }
      return { userAgent: navigator.userAgent, webgl2: probe('webgl2'), webgl: probe('webgl'), webgpu };
    }, timeoutMs);
    return { browser, ...seen };
  } catch (error) {
    return { browser, error: String(error?.message || error).split('\n')[0] };
  }
}

/** The graphics of `info` in one line, as a log or an error gives them. */
export function graphicsLine(info) {
  if (!info) return 'unknown';
  const products = (String(info.userAgent || '').match(/\b(?:HeadlessChrome|Chrome|Edg|Firefox|Safari)\/[\d.]+/g) || [])
    .filter(product => !product.startsWith('Safari/'))
    .join(' ');
  const browser = `Browser ${info.browser || 'version unknown'}${products ? ` (${products})` : ''}`;
  if (info.error) return `${browser}; graphics not read: ${info.error}`;
  const gl = found =>
    found?.ok
      ? `renderer "${found.renderer}", vendor "${found.vendor}"${found.unmasked ? '' : ' (masked)'}`
      : `unavailable${found?.error ? ` (${found.error})` : ''}`;
  return `${browser}; WebGL2 ${gl(info.webgl2)}; WebGL ${gl(info.webgl)}; WebGPU ${info.webgpu || 'not read'}`;
}
