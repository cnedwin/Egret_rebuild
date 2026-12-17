// SPDX-License-Identifier: Apache-2.0
// A single self-contained HTML page that plays a built rig offline with MotionForge's own evaluator on a canvas: no
// Spine runtime, no network. It is for reviewing motion, joins and occlusion before a target runtime is checked.
import { readFileSync } from 'node:fs';

const SOURCES = ['atlas.mjs', 'pose.mjs'].map(file => new URL('./' + file, import.meta.url));

/** The evaluator's modules as one classic script that defines `MotionForgePose`. */
export function evaluatorScript(gpu = true) {
  const sources = gpu ? [...SOURCES, new URL('./skin-gl.mjs', import.meta.url)] : SOURCES;
  const bodies = sources.map(url =>
    readFileSync(url, 'utf8')
      .replace(/^\/\/ SPDX-License-Identifier:.*$/m, '')
      .replace(/^import [^;]+;\s*$/gm, '')
      .replace(/^export (?=(?:async )?function |const |class |let )/gm, '')
      .replace(/^export \{[^}]*\};?\s*$/gm, '')
  );
  return `const MotionForgePose = (() => {\n${bodies.join('\n')}\nreturn { parseAtlas, createRig, createBonesRig${gpu ? ', createBonesSurface' : ''} };\n})();`;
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
button,select,input{font:inherit;color:inherit}select{min-width:0;background:var(--panel)}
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
<label>Skin <select id="skin"></select></label>
<label>Expression <select id="expression"></select></label>
<label>Speed <select id="speed"><option>0.1</option><option>0.25</option><option>0.5</option><option selected>1</option><option>2</option></select></label>
<label>Zoom <input id="zoom" type="range" min="25" max="400" value="100" aria-label="Zoom"></label>
<label><span>Loop clip</span><input id="loop" type="checkbox" checked></label>
<label><span>Show mesh</span><input id="mesh" type="checkbox"></label>
<label><span>Mirror</span><input id="mirror" type="checkbox"></label>
<div id="events" aria-live="polite"></div>
</aside>
</main>
<script>
${evaluatorScript(data.skeleton.format === 'egret.bones/1')}
const DATA = ${json(data)};
const canvas = document.getElementById('stage'), context = canvas.getContext('2d');
const atlas = MotionForgePose.parseAtlas(DATA.atlas);
const nativeBones = DATA.skeleton.format === 'egret.bones/1';
const rig = nativeBones ? MotionForgePose.createBonesRig(DATA.skeleton, atlas) : MotionForgePose.createRig(DATA.skeleton, atlas);
const pages = atlas.pages.map(page => { const image = new Image(); image.src = DATA.images[page.name]; return image; });
const clips = rig.animations;
let layer, surface;
function skinSurface(w,h){
  if(!rig.hasWeightedMeshes||ui('mesh').checked)return null;
  if(surface===undefined&&pages.every(page=>page.complete&&page.naturalWidth)){
    layer=document.createElement('canvas');
    surface=MotionForgePose.createBonesSurface(layer,pages,rig.pages);
    layer.addEventListener('webglcontextlost',invalidate);
    layer.addEventListener('webglcontextrestored',invalidate);
  }
  if(!surface)return null;
  if(layer.width!==w)layer.width=w;
  if(layer.height!==h)layer.height=h;
  return surface;
}
let clip = clips.find(c => c.name === DATA.idle) ?? clips[0] ?? { name: '', duration: 0 }, time = 0, playing = true, last = performance.now(), log = [];
const ui = id => document.getElementById(id);
ui('summary').textContent = rig.bones.length + ' bones · ' + clips.length + ' clips · ' + (nativeBones ? 'Egret Bones 1' : 'Spine ' + (DATA.skeleton.skeleton?.spine ?? ''));
function choices(id, names, initial) {
  const select = ui(id);
  for (const name of names) select.add(new Option(name || 'Default', name));
  select.value = initial;
  if (names.length < 2) select.parentElement.style.display = 'none';
  return select;
}
const skin = choices('skin', rig.skins, rig.skins.includes('default') ? 'default' : rig.skins[0] ?? '');
const expression = choices('expression', ['', ...(rig.expressions ?? [])], '');
if (!clips.length) ui('clips').textContent = 'Setup pose';
for (const c of clips) {
  const button = document.createElement('button');
  button.textContent = Object.hasOwn(DATA.labels, c.name) && DATA.labels[c.name] ? DATA.labels[c.name] + ' (' + c.name + ')' : c.name;
  button.onclick = () => { clip = c; time = 0; log = []; ui('loop').checked = DATA.loops.includes(c.name) || c.name === DATA.idle; select(); };
  button.dataset.name = c.name;
  ui('clips').append(button);
}
function select() { for (const button of ui('clips').children) button.setAttribute('aria-pressed', String(button.dataset.name === clip.name)); }
select();
const blends = { normal: 'source-over', additive: 'lighter', multiply: 'multiply', screen: 'screen' };
function size() { const ratio = devicePixelRatio || 1, box = canvas.getBoundingClientRect(); canvas.width = Math.max(1, box.width * ratio); canvas.height = Math.max(1, box.height * ratio); }
addEventListener('resize', size); size();
// Keep the view stable as the actor moves. An Egret document may omit
// its origin; in that case the resting artwork locates the character.
function frameBounds() {
  const info = DATA.skeleton.skeleton ?? {};
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  if (nativeBones && (info.x == null || info.y == null || !info.width || !info.height)) {
    for (const { positions: p } of rig.pose({ skin: skin.value || undefined }).draws) {
      for (let i = 0; i < p.length; i += 2) {
        x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]);
        y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]);
      }
    }
  }
  const width = info.width || (x1 > x0 ? x1 - x0 : 400), height = info.height || (y1 > y0 ? y1 - y0 : 400);
  const x = info.x == null && x1 > x0 ? (x0 + x1) / 2 : (info.x ?? 0) + (info.width ?? 0) / 2;
  const y = info.y == null && y1 > y0 ? (y0 + y1) / 2 : (info.y ?? 0) + (info.height ?? 0) / 2;
  return { x, y, width, height };
}
const setup = frameBounds();
// A folded wing or a trailing ribbon can extend far beyond the resting art.
// Select a stable frame once per action. Sampling never advances the player,
// and idle frames, scrubbing and mirror changes reuse the result.
let framedClip, framedSkin, framedBounds;
function actionBounds() {
  if (!nativeBones || !(clip.duration > 0)) return setup;
  if (framedClip === clip && framedSkin === skin.value) return framedBounds;
  let left = setup.x - setup.width / 2, right = left + setup.width;
  let bottom = setup.y - setup.height / 2, top = bottom + setup.height;
  for (let i = 0; i <= 24; i++) {
    const pose = rig.pose({animation:clip.name,time:clip.duration*i/24,skin:skin.value || undefined});
    for (const {positions:p} of pose.draws) {
      for (let j = 0; j < p.length; j += 2) {
        left = Math.min(left,p[j]); right = Math.max(right,p[j]);
        bottom = Math.min(bottom,p[j+1]); top = Math.max(top,p[j+1]);
      }
    }
  }
  framedClip = clip;
  framedSkin = skin.value;
  framedBounds = { x:(left+right)/2, y:(bottom+top)/2, width:right-left, height:top-bottom };
  return framedBounds;
}
// Tint the UV footprint, not the whole atlas for every triangle. Most sprites
// are white with straight alpha and use the original image without a readback.
// Cache by crop and 8-bit tint, bounded even for animated color timelines.
const tints = new Map();
let tintArea = 0;
function tintedRegion(page, item) {
  const pma = atlas.pages[item.page].pma;
  const [r, g, b] = item.color;
  if (!pma && r === 1 && g === 1 && b === 1) return null;
  const pw = page.naturalWidth, ph = page.naturalHeight, uv = item.uvs;
  let left = pw, top = ph, right = 0, bottom = 0;
  for (let i = 0; i < uv.length; i += 2) {
    const x = uv[i] * pw, y = uv[i + 1] * ph;
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  const x = Math.max(0, Math.floor(left) - 1), y = Math.max(0, Math.floor(top) - 1);
  const width = Math.min(pw, Math.ceil(right) + 1) - x, height = Math.min(ph, Math.ceil(bottom) + 1) - y;
  if (!(width > 0 && height > 0)) return null;
  const key = [item.page, x, y, width, height, Math.round(255*r), Math.round(255*g), Math.round(255*b)].join(':');
  const hit = tints.get(key);
  if (hit) { tints.delete(key); tints.set(key, hit); return hit; }
  const area = width * height;
  while (tints.size && (tintArea + area > 4194304 || tints.size >= 128)) {
    const oldest = tints.keys().next().value;
    tintArea -= tints.get(oldest).area;
    tints.delete(oldest);
  }
  const image = document.createElement('canvas');
  image.width = width; image.height = height;
  const ctx = image.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(page, -x, -y);
  // Canvas returns straight RGBA for the encoded samples. A PMA atlas
  // stores an additional alpha factor in its RGB. Undo it once before tint.
  const rows = Math.max(1, Math.floor(262144 / width));
  for (let row = 0; row < height; row += rows) {
    const block = ctx.getImageData(0, row, width, Math.min(rows, height - row)), pixels = block.data;
    for (let i = 0; i < pixels.length; i += 4) {
      const scale = pma ? 255 / Math.max(1, pixels[i + 3]) : 1;
      pixels[i] = Math.min(255, pixels[i] * scale) * r;
      pixels[i + 1] = Math.min(255, pixels[i + 1] * scale) * g;
      pixels[i + 2] = Math.min(255, pixels[i + 2] * scale) * b;
    }
    ctx.putImageData(block, 0, row);
  }
  const tile = { image, x, y, area };
  tints.set(key, tile); tintArea += area;
  return tile;
}
function draw() {
  const options = { animation: clip.name || undefined, time: Math.fround(time), skin: skin.value || undefined };
  let pose;
  try {
    const sample=skinSurface(canvas.width,canvas.height)?rig.renderPose:rig.pose;
    pose = sample({ ...options, expression: expression.value || undefined });
  } catch (error) {
    if (error.code !== 'EXPRESSION_OVERFLOW') throw error;
    expression.value = '';
    pose = rig.pose(options);
  }
  const w = canvas.width, h = canvas.height;
  const bounds = actionBounds(), margin = nativeBones && clip.duration > 0 ? 1.1 : 1.3;
  const fit = Math.min(w / Math.max(1, bounds.width * margin), h / Math.max(1, bounds.height * margin)) * ui('zoom').value / 100;
  context.setTransform(1, 0, 0, 1, 0, 0); context.clearRect(0, 0, w, h);
  const cx = w / 2 - bounds.x * fit * (ui('mirror').checked ? -1 : 1), cy = h / 2 + bounds.y * fit;
  const sx = fit * (ui('mirror').checked ? -1 : 1), sy = -fit;
  if(surface&&!ui('mesh').checked&&surface.draw(pose,2*sx/w,-2*sy/h,2*cx/w-1,1-2*cy/h)){
    context.drawImage(layer,0,0);
  } else for (const item of pose.draws) {
    const page = pages[item.page]; if (!page.complete || !page.naturalWidth) continue;
    context.globalAlpha = item.color[3]; context.globalCompositeOperation = blends[item.blend] ?? 'source-over';
    const p = item.positions, uv = item.uvs, t = item.triangles, pw = page.naturalWidth, ph = page.naturalHeight;
    const tile = tintedRegion(page, item);
    // A region is an affine quad. Clip it once so translucent pixels on
    // its diagonal do not receive opacity twice.
    const quad = item.type === 'region';
    for (let i = 0; i < t.length; i += quad ? 6 : 3) {
      const [a, b, c] = [t[i], t[i + 1], t[i + 2]];
      const X = [a, b, c].map(k => cx + p[k * 2] * sx), Y = [a, b, c].map(k => cy + p[k * 2 + 1] * sy);
      const U = [a, b, c].map(k => uv[k * 2] * pw), V = [a, b, c].map(k => uv[k * 2 + 1] * ph);
      const d = (U[1] - U[0]) * (V[2] - V[0]) - (U[2] - U[0]) * (V[1] - V[0]); if (!d) continue;
      // The affine map from the page triangle to the screen triangle, the triangle grown half a pixel against seams.
      const m11 = ((X[1] - X[0]) * (V[2] - V[0]) - (X[2] - X[0]) * (V[1] - V[0])) / d, m21 = ((X[2] - X[0]) * (U[1] - U[0]) - (X[1] - X[0]) * (U[2] - U[0])) / d;
      const m12 = ((Y[1] - Y[0]) * (V[2] - V[0]) - (Y[2] - Y[0]) * (V[1] - V[0])) / d, m22 = ((Y[2] - Y[0]) * (U[1] - U[0]) - (Y[1] - Y[0]) * (U[2] - U[0])) / d;
      context.save(); context.beginPath();
      if (quad) {
        for (let k = 0; k < 4; k++) context.lineTo(cx + p[k * 2] * sx, cy + p[k * 2 + 1] * sy);
      } else {
        const ox = (X[0] + X[1] + X[2]) / 3, oy = (Y[0] + Y[1] + Y[2]) / 3;
        for (let k = 0; k < 3; k++) { const dx = X[k] - ox, dy = Y[k] - oy, l = Math.hypot(dx, dy) || 1; context.lineTo(X[k] + dx / l * 0.5, Y[k] + dy / l * 0.5); }
      }
      context.closePath(); context.clip();
      context.setTransform(m11, m12, m21, m22, X[0] - m11 * U[0] - m21 * V[0], Y[0] - m12 * U[0] - m22 * V[0]);
      if (tile) context.drawImage(tile.image, tile.x, tile.y);
      else context.drawImage(page, 0, 0);
      context.restore();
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
// Do not keep the display awake for a paused character or a static setup.
let tick=null;
function invalidate(){
  if(tick===null)tick=requestAnimationFrame(frame);
}
function frame(now) {
  tick=null;
  const delta = Math.min(0.1, (now - last) / 1000) * Number(ui('speed').value); last = now;
  if (playing) {
    if (clip.duration <= 0) {
      time = 0;
      if (!ui('loop').checked) { playing = false; ui('play').textContent = 'Play'; }
    } else {
      const before = time; time += delta;
      if (time >= clip.duration) { if (ui('loop').checked) time %= clip.duration; else { time = clip.duration; playing = false; ui('play').textContent = 'Play'; } }
      for (const event of rig.events({ animation: clip.name, from: before, to: time, loop: time < before })) log.push(event.name + ' @' + event.time.toFixed(2));
      if (log.length > 4) log = log.slice(-4);
    }
  }
  draw();
  if(playing && clip.duration>0) invalidate();
}
ui('play').onclick = () => { last=performance.now(); playing = !playing; if (playing && time >= clip.duration) time = 0; ui('play').textContent = playing ? 'Pause' : 'Play'; };
ui('step').onclick = () => { playing = false; ui('play').textContent = 'Play'; time = Math.min(clip.duration, time + 1 / 60); };
ui('step-back').onclick = () => { playing = false; ui('play').textContent = 'Play'; time = Math.max(0, time - 1 / 60); };
ui('scrub').oninput = event => { playing = false; ui('play').textContent = 'Play'; time = event.target.value / 1000 * clip.duration; };
ui('capture').onclick = () => { const link = document.createElement('a'); link.download = (clip.name || 'setup') + '-' + time.toFixed(3) + '.png'; link.href = canvas.toDataURL('image/png'); link.click(); };
globalThis.__motionforge = { rig, surfaceStats:()=>surface?.stats(), seek(name, seconds) { clip = clips.find(c => c.name === name) ?? clip; time = seconds; playing = false; ui('play').textContent='Play';select();if(tick!==null)cancelAnimationFrame(tick);tick=null;draw(); }, clips: clips.map(c => c.name) };
for(const image of pages)image.addEventListener('load',invalidate);
for(const event of ['input','change','click','resize'])addEventListener(event,invalidate);
invalidate();
</script>
</body>
</html>
`;
}
