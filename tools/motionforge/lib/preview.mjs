// SPDX-License-Identifier: Apache-2.0
// A single self-contained HTML page that plays a built rig offline with MotionForge's own evaluator on a canvas: no
// Spine runtime, no network. It is for reviewing motion, joins and occlusion before a target runtime is checked.
import { readFileSync } from 'node:fs';

const SOURCES = ['atlas.mjs', 'pose.mjs'].map(file => new URL('./' + file, import.meta.url));

/** The evaluator's modules as one classic script that defines `MotionForgePose`. */
export function evaluatorScript() {
  const bodies = SOURCES.map(url =>
    readFileSync(url, 'utf8')
      .replace(/^\/\/ SPDX-License-Identifier:.*$/m, '')
      .replace(/^import [^;]+;\s*$/gm, '')
      .replace(/^export (?=(?:async )?function |const |class |let )/gm, '')
      .replace(/^export \{[^}]*\};?\s*$/gm, '')
  );
  return `const MotionForgePose = (() => {\n${bodies.join('\n')}\nreturn { parseAtlas, createRig, createBonesRig };\n})();`;
}
const json = value => JSON.stringify(value).replace(/</g, '\\u003c');
const escape = text =>
  String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * @param {{title: string, skeleton: object, atlas: string, pages: Map<string, Uint8Array>, idle?: string,
 *   labels?: Record<string, string>, loops?: string[]}} input
 * @returns {string} the HTML page.
 */
export function previewHtml({ title, skeleton, atlas, pages, idle = 'idle', labels = {}, loops = [] }) {
  const images = {};
  for (const [name, bytes] of pages) images[name] = 'data:image/png;base64,' + Buffer.from(bytes).toString('base64');
  const data = { skeleton, atlas, images, idle, labels, loops };
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} · MotionForge preview</title>
<style>
:root{--ink:#17302b;--muted:#4f6a63;--line:#c4d6cd;--panel:#f2f7f4;--accent:#16705d;--stage:#e9efec}
@media (prefers-color-scheme:dark){:root{--ink:#e3eee9;--muted:#a5bab3;--line:#35504a;--panel:#18231f;--accent:#58c4a8;--stage:#10181a}}
*{box-sizing:border-box}body{margin:0;font:14px/1.5 system-ui,sans-serif;color:var(--ink);background:var(--panel)}
header{padding:12px 16px;border-bottom:1px solid var(--line);display:flex;gap:12px;align-items:baseline;flex-wrap:wrap}
h1{font-size:17px;margin:0}header span{color:var(--muted)}
main{display:grid;grid-template-columns:minmax(0,1fr) 260px;min-height:calc(100vh - 50px)}
@media (max-width:720px){main{grid-template-columns:1fr}}
#stage{width:100%;height:100%;min-height:360px;display:block;background:var(--stage);touch-action:none}
aside{border-left:1px solid var(--line);padding:12px 16px;display:flex;flex-direction:column;gap:12px}
button,select,input{font:inherit;color:inherit}
.clips{display:flex;flex-wrap:wrap;gap:6px}.clips button{padding:4px 10px;border:1px solid var(--line);background:transparent;border-radius:6px;cursor:pointer}
.clips button[aria-pressed=true]{background:var(--accent);border-color:var(--accent);color:#fff}
label{display:flex;justify-content:space-between;gap:8px;align-items:center}input[type=range]{width:100%}
.row{display:flex;gap:6px;flex-wrap:wrap}.row button{padding:4px 10px;border:1px solid var(--line);background:transparent;border-radius:6px;cursor:pointer}
#time{font-variant-numeric:tabular-nums;color:var(--muted)}#events{font-size:12px;color:var(--muted);min-height:3em}
</style>
</head>
<body>
<header><h1>${escape(title)}</h1><span id="summary"></span></header>
<main>
<canvas id="stage" aria-label="Animation preview"></canvas>
<aside>
<div class="clips" id="clips" role="group" aria-label="Clips"></div>
<div class="row"><button id="play">Pause</button><button id="step-back" aria-label="Previous frame">‹ frame</button><button id="step" aria-label="Next frame">frame ›</button><button id="capture">Save frame</button></div>
<label>Time <span id="time">0.000 s</span></label>
<input id="scrub" type="range" min="0" max="1000" value="0" aria-label="Time">
<label>Speed <select id="speed"><option>0.1</option><option>0.25</option><option>0.5</option><option selected>1</option><option>2</option></select></label>
<label>Zoom <input id="zoom" type="range" min="25" max="400" value="100" aria-label="Zoom"></label>
<label><span>Loop clip</span><input id="loop" type="checkbox" checked></label>
<label><span>Show mesh</span><input id="mesh" type="checkbox"></label>
<label><span>Mirror</span><input id="mirror" type="checkbox"></label>
<div id="events" aria-live="polite"></div>
</aside>
</main>
<script>
${evaluatorScript()}
const DATA = ${json(data)};
const canvas = document.getElementById('stage'), context = canvas.getContext('2d');
const atlas = MotionForgePose.parseAtlas(DATA.atlas);
const nativeBones = DATA.skeleton.format === 'egret.bones/1';
const rig = nativeBones ? MotionForgePose.createBonesRig(DATA.skeleton, atlas) : MotionForgePose.createRig(DATA.skeleton, atlas);
const pages = atlas.pages.map(page => { const image = new Image(); image.src = DATA.images[page.name]; return image; });
const clips = rig.animations;
let clip = clips.find(c => c.name === DATA.idle) ?? clips[0], time = 0, playing = true, last = performance.now(), log = [];
const ui = id => document.getElementById(id);
ui('summary').textContent = rig.bones.length + ' bones · ' + clips.length + ' clips · ' + (nativeBones ? 'Egret Bones 1' : 'Spine ' + (DATA.skeleton.skeleton?.spine ?? ''));
for (const c of clips) {
  const button = document.createElement('button');
  button.textContent = DATA.labels[c.name] ? DATA.labels[c.name] + ' (' + c.name + ')' : c.name;
  button.onclick = () => { clip = c; time = 0; log = []; ui('loop').checked = DATA.loops.includes(c.name) || c.name === DATA.idle; select(); };
  button.dataset.name = c.name;
  ui('clips').append(button);
}
function select() { for (const button of ui('clips').children) button.setAttribute('aria-pressed', String(button.dataset.name === clip.name)); }
select();
const blends = { normal: 'source-over', additive: 'lighter', multiply: 'multiply', screen: 'screen' };
function size() { const ratio = devicePixelRatio || 1, box = canvas.getBoundingClientRect(); canvas.width = Math.max(1, box.width * ratio); canvas.height = Math.max(1, box.height * ratio); }
addEventListener('resize', size); size();
function draw() {
  const pose = rig.pose({ animation: clip.name, time });
  const w = canvas.width, h = canvas.height, info = DATA.skeleton.skeleton ?? {};
  const fit = Math.min(w / Math.max(1, (info.width || 400) * 1.3), h / Math.max(1, (info.height || 400) * 1.3)) * ui('zoom').value / 100;
  context.setTransform(1, 0, 0, 1, 0, 0); context.clearRect(0, 0, w, h);
  const cx = w / 2 - ((info.x ?? 0) + (info.width ?? 0) / 2) * fit * (ui('mirror').checked ? -1 : 1), cy = h / 2 + ((info.y ?? 0) + (info.height ?? 0) / 2) * fit;
  const sx = fit * (ui('mirror').checked ? -1 : 1), sy = -fit;
  for (const item of pose.draws) {
    const page = pages[item.page]; if (!page.complete || !page.naturalWidth) continue;
    context.globalAlpha = item.color[3]; context.globalCompositeOperation = blends[item.blend] ?? 'source-over';
    const p = item.positions, uv = item.uvs, t = item.triangles, pw = page.naturalWidth, ph = page.naturalHeight;
    for (let i = 0; i < t.length; i += 3) {
      const [a, b, c] = [t[i], t[i + 1], t[i + 2]];
      const X = [a, b, c].map(k => cx + p[k * 2] * sx), Y = [a, b, c].map(k => cy + p[k * 2 + 1] * sy);
      const U = [a, b, c].map(k => uv[k * 2] * pw), V = [a, b, c].map(k => uv[k * 2 + 1] * ph);
      const d = (U[1] - U[0]) * (V[2] - V[0]) - (U[2] - U[0]) * (V[1] - V[0]); if (!d) continue;
      // The affine map from the page triangle to the screen triangle, the triangle grown half a pixel against seams.
      const m11 = ((X[1] - X[0]) * (V[2] - V[0]) - (X[2] - X[0]) * (V[1] - V[0])) / d, m21 = ((X[2] - X[0]) * (U[1] - U[0]) - (X[1] - X[0]) * (U[2] - U[0])) / d;
      const m12 = ((Y[1] - Y[0]) * (V[2] - V[0]) - (Y[2] - Y[0]) * (V[1] - V[0])) / d, m22 = ((Y[2] - Y[0]) * (U[1] - U[0]) - (Y[1] - Y[0]) * (U[2] - U[0])) / d;
      const ox = (X[0] + X[1] + X[2]) / 3, oy = (Y[0] + Y[1] + Y[2]) / 3;
      context.save(); context.beginPath();
      for (let k = 0; k < 3; k++) { const dx = X[k] - ox, dy = Y[k] - oy, l = Math.hypot(dx, dy) || 1; context.lineTo(X[k] + dx / l * 0.5, Y[k] + dy / l * 0.5); }
      context.closePath(); context.clip();
      context.setTransform(m11, m12, m21, m22, X[0] - m11 * U[0] - m21 * V[0], Y[0] - m12 * U[0] - m22 * V[0]);
      context.drawImage(page, 0, 0); context.restore();
    }
    if (ui('mesh').checked) {
      context.save(); context.globalAlpha = 0.7; context.globalCompositeOperation = 'source-over'; context.strokeStyle = '#e0457b'; context.lineWidth = 1; context.beginPath();
      for (let i = 0; i < t.length; i += 3) for (let k = 0; k < 3; k++) { const v = t[i + k], n = t[i + (k + 1) % 3]; context.moveTo(cx + p[v * 2] * sx, cy + p[v * 2 + 1] * sy); context.lineTo(cx + p[n * 2] * sx, cy + p[n * 2 + 1] * sy); }
      context.stroke(); context.restore();
    }
  }
  context.globalAlpha = 1; context.globalCompositeOperation = 'source-over';
  ui('time').textContent = time.toFixed(3) + ' s / ' + clip.duration.toFixed(2) + ' s';
  ui('scrub').value = String(clip.duration > 0 ? Math.round(time / clip.duration * 1000) : 0);
  ui('events').textContent = log.slice(-4).join(' · ');
}
function frame(now) {
  const delta = Math.min(0.1, (now - last) / 1000) * Number(ui('speed').value); last = now;
  if (playing) {
    if (clip.duration <= 0) {
      time = 0;
      if (!ui('loop').checked) { playing = false; ui('play').textContent = 'Play'; }
    } else {
      const before = time; time += delta;
      if (time >= clip.duration) { if (ui('loop').checked) time %= clip.duration; else { time = clip.duration; playing = false; ui('play').textContent = 'Play'; } }
      for (const event of rig.events({ animation: clip.name, from: before, to: time, loop: time < before })) log.push(event.name + ' @' + event.time.toFixed(2));
    }
  }
  draw(); requestAnimationFrame(frame);
}
ui('play').onclick = () => { playing = !playing; if (playing && time >= clip.duration) time = 0; ui('play').textContent = playing ? 'Pause' : 'Play'; };
ui('step').onclick = () => { playing = false; ui('play').textContent = 'Play'; time = Math.min(clip.duration, time + 1 / 60); };
ui('step-back').onclick = () => { playing = false; ui('play').textContent = 'Play'; time = Math.max(0, time - 1 / 60); };
ui('scrub').oninput = event => { playing = false; ui('play').textContent = 'Play'; time = event.target.value / 1000 * clip.duration; };
ui('capture').onclick = () => { const link = document.createElement('a'); link.download = clip.name + '-' + time.toFixed(3) + '.png'; link.href = canvas.toDataURL('image/png'); link.click(); };
globalThis.__motionforge = { rig, seek(name, seconds) { clip = clips.find(c => c.name === name) ?? clip; time = seconds; playing = false; select(); draw(); }, clips: clips.map(c => c.name) };
requestAnimationFrame(frame);
</script>
</body>
</html>
`;
}
