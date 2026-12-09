// SPDX-License-Identifier: Apache-2.0
// A page that plays a built rig with the official Spine runtime it was checked with, so the visual review looks at
// what that runtime shows. Spine Core 4.3 or newer makes the draw commands itself (SkeletonRendererCore) and this page
// only puts them on a WebGL canvas; a Spine Web Player script plays the rig as it is. The runtime file is the user's
// own licensed copy, written beside the page with its licence; the rig's files are embedded, so the page opens from
// disk with no server.
import fs from 'node:fs';
import path from 'node:path';

const escape = text =>
  String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const embed = value => JSON.stringify(value).replace(/</g, '\\u003c');

/**
 * The browser files of an official runtime that the loader found, or why there are none.
 * @param {{source: string, version: string, kind: 'package'|'script'|'module', file: string, spine: object}} runtime
 * @returns {{kind: 'core'|'player', script: string, css?: string, license?: string} | {missing: string}}
 */
export function viewerFiles(runtime) {
  if (runtime.kind === 'package') {
    const script = path.join(runtime.file, 'dist/iife/spine-core.min.js');
    if (!fs.existsSync(script)) return { missing: 'the package has no browser build (dist/iife/spine-core.min.js)' };
    if (typeof runtime.spine.SkeletonRendererCore !== 'function')
      return { missing: 'Spine Core ' + runtime.version + ' makes no draw commands; pass a Spine Web Player script' };
    const license = path.join(runtime.file, 'LICENSE');
    return { kind: 'core', script, ...(fs.existsSync(license) ? { license } : {}) };
  }
  if (runtime.kind === 'script') {
    const folder = path.dirname(runtime.file);
    const license = ['SPINE-LICENSE.txt', 'LICENSE', 'LICENSE.txt']
      .map(name => path.join(folder, name))
      .find(file => fs.existsSync(file));
    if (typeof runtime.spine.SpinePlayer === 'function') {
      const css = runtime.file.replace(/\.js$/i, '.css');
      return {
        kind: 'player',
        script: runtime.file,
        ...(fs.existsSync(css) ? { css } : {}),
        ...(license ? { license } : {})
      };
    }
    if (typeof runtime.spine.SkeletonRendererCore === 'function')
      return { kind: 'core', script: runtime.file, ...(license ? { license } : {}) };
    return { missing: 'the script neither plays nor draws a skeleton; pass a Spine Web Player script' };
  }
  return { missing: 'an ES module runtime cannot be loaded by a page opened from disk; pass the package folder' };
}

/**
 * The page and the files beside it, by their place under the candidate's `preview/` folder.
 * @param {{title: string, version: string, skeleton: object, atlas: string, pages: Map<string, Uint8Array>,
 *   idle?: string, loops?: string[], viewer: {kind: 'core'|'player', script: string, css?: string, license?: string}}}
 *   input
 * @returns {Map<string, Uint8Array|string>}
 */
export function officialViewer({ title, version, skeleton, atlas, pages, idle = 'idle', loops = [], viewer }) {
  const files = new Map();
  const script =
    'official/' + (viewer.kind === 'core' ? 'spine-core-' + version + '.min.js' : path.basename(viewer.script));
  files.set(script, fs.readFileSync(viewer.script));
  if (viewer.css) files.set('official/' + path.basename(viewer.css), fs.readFileSync(viewer.css));
  if (viewer.license) files.set('official/SPINE-LICENSE.txt', fs.readFileSync(viewer.license));
  const images = {};
  for (const [name, bytes] of pages) images[name] = 'data:image/png;base64,' + Buffer.from(bytes).toString('base64');
  const data = { skeleton, atlas, images, idle, loops, version };
  const head = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} · official Spine runtime ${escape(version)}</title>
${viewer.css ? `<link rel="stylesheet" href="official/${escape(path.basename(viewer.css))}">\n` : ''}<style>
:root{--ink:#17302b;--muted:#4f6a63;--line:#c4d6cd;--panel:#f2f7f4;--accent:#16705d;--stage:#e9efec}
@media (prefers-color-scheme:dark){:root{--ink:#e3eee9;--muted:#a5bab3;--line:#35504a;--panel:#18231f;--accent:#58c4a8;--stage:#10181a}}
*{box-sizing:border-box}body{margin:0;background:var(--panel);color:var(--ink);font:15px/1.5 system-ui,sans-serif}
header{display:flex;gap:12px;align-items:baseline;flex-wrap:wrap;padding:14px 18px;border-bottom:1px solid var(--line)}
h1{margin:0;font-size:20px}header span{color:var(--muted)}
#stage,#player{display:block;width:100%;height:min(70vh,640px);background:var(--stage)}
.controls{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;padding:12px 18px}
button,select{font:inherit;color:inherit;background:transparent;border:1px solid var(--line);border-radius:6px;padding:4px 10px}
button[aria-pressed=true]{border-color:var(--accent);color:var(--accent);font-weight:600}
#events{padding:0 18px 16px;color:var(--muted);min-height:1.5em}
</style>
</head>
<body>
<header><h1>${escape(title)}</h1><span>Played by the official Spine runtime ${escape(version)}</span></header>`;
  const controls = `<div class="controls"><span id="clips" role="group" aria-label="Clips"></span><button id="play">Pause</button>
<label>Speed <select id="speed"><option>0.25</option><option>0.5</option><option selected>1</option><option>2</option></select></label>
<label><input id="loop" type="checkbox" checked> Loop</label><span id="time"></span></div>
<div id="events" aria-live="polite"></div>`;
  const body =
    viewer.kind === 'player'
      ? '<div id="player"></div>'
      : '<canvas id="stage" aria-label="Animation played by the official Spine runtime"></canvas>';
  files.set(
    'official.html',
    `${head}
${body}
${controls}
<script src="${escape(script)}"></script>
<script>
const DATA = ${embed(data)};
${CONTROLS}
${viewer.kind === 'player' ? PLAYER_SCRIPT : CORE_SCRIPT}
</script>
</body>
</html>
`
  );
  return files;
}

// Shared page behaviour: the clip buttons, play and pause, speed, loop and the event log, over a small `view` API.
const CONTROLS = `const ui = id => document.getElementById(id);
const log = [];
function event(name, time) { log.push(name + ' @ ' + time.toFixed(3) + ' s'); ui('events').textContent = log.slice(-6).join('   '); }
function controls(view) {
  let current = null;
  const choose = name => {
    current = name;
    ui('loop').checked = DATA.loops.includes(name) || name === DATA.idle;
    view.play(name, ui('loop').checked);
    for (const b of ui('clips').children) b.setAttribute('aria-pressed', String(b.dataset.name === name));
  };
  for (const name of view.clips) {
    const b = document.createElement('button');
    b.textContent = name; b.dataset.name = name; b.onclick = () => choose(name);
    ui('clips').append(b);
  }
  ui('play').onclick = () => { const paused = view.toggle(); ui('play').textContent = paused ? 'Play' : 'Pause'; };
  ui('speed').onchange = () => view.speed(Number(ui('speed').value));
  ui('loop').onchange = () => current && view.play(current, ui('loop').checked);
  choose(view.clips.includes(DATA.idle) ? DATA.idle : view.clips[0]);
}`;

// Spine Core 4.3+: the runtime poses the skeleton and makes the draw commands; this draws them with WebGL.
const CORE_SCRIPT = `(async () => {
  const canvas = ui('stage');
  const gl = canvas.getContext('webgl', { alpha: false, antialias: true, premultipliedAlpha: false, preserveDrawingBuffer: true });
  if (!gl) { ui('events').textContent = 'WebGL is not available in this browser.'; return; }
  const compile = (type, source) => { const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, 'attribute vec2 p;attribute vec2 uv;attribute vec4 light;attribute vec4 dark;uniform mat3 m;varying vec2 vUv;varying vec4 vLight;varying vec4 vDark;void main(){vec3 q=m*vec3(p,1.0);gl_Position=vec4(q.xy,0.0,1.0);vUv=uv;vLight=light.bgra;vDark=dark.bgra;}'));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, 'precision mediump float;uniform sampler2D tex;uniform float pma;varying vec2 vUv;varying vec4 vLight;varying vec4 vDark;void main(){vec4 t=texture2D(tex,vUv);if(pma>0.5){gl_FragColor=vec4(((t.a-1.0)*vDark.a+1.0-t.rgb)*vDark.rgb+t.rgb*vLight.rgb,t.a*vLight.a);}else{gl_FragColor=vec4((1.0-t.rgb)*vDark.rgb+t.rgb*vLight.rgb,t.a*vLight.a);}}'));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const buffers = { p: gl.createBuffer(), uv: gl.createBuffer(), light: gl.createBuffer(), dark: gl.createBuffer(), index: gl.createBuffer() };
  class PageTexture extends spine.Texture {
    constructor(image) {
      super(image);
      this.handle = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.handle);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    }
    setFilters(min, mag) {
      gl.bindTexture(gl.TEXTURE_2D, this.handle);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min === spine.TextureFilter.Nearest ? gl.NEAREST : gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mag === spine.TextureFilter.Nearest ? gl.NEAREST : gl.LINEAR);
    }
    setWraps() {
      gl.bindTexture(gl.TEXTURE_2D, this.handle);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    dispose() { gl.deleteTexture(this.handle); }
  }
  const atlas = new spine.TextureAtlas(DATA.atlas);
  for (const page of atlas.pages) {
    const image = new Image();
    image.src = DATA.images[page.name];
    await image.decode();
    page.setTexture(new PageTexture(image));
  }
  const pma = atlas.pages.some(page => page.pma);
  const data = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(DATA.skeleton);
  const skeleton = new spine.Skeleton(data);
  skeleton.setupPose();
  skeleton.updateWorldTransform(spine.Physics.reset);
  const state = new spine.AnimationState(new spine.AnimationStateData(data));
  state.addListener({ event: (entry, e) => event(e.data.name, entry.trackTime) });
  const renderer = new spine.SkeletonRendererCore();
  // The camera frames every clip, sampled by the runtime itself.
  const bounds = [Infinity, Infinity, -Infinity, -Infinity];
  const grow = () => {
    for (let c = renderer.render(skeleton, pma, undefined, 2); c; c = c.next)
      for (let i = 0; i < c.numVertices; i++) {
        const x = c.positions[i * 2], y = c.positions[i * 2 + 1];
        bounds[0] = Math.min(bounds[0], x); bounds[1] = Math.min(bounds[1], y);
        bounds[2] = Math.max(bounds[2], x); bounds[3] = Math.max(bounds[3], y);
      }
  };
  grow();
  const probe = new spine.AnimationState(new spine.AnimationStateData(data));
  for (const animation of data.animations) {
    skeleton.setupPose();
    probe.setAnimation(0, animation.name, false).mixDuration = 0;
    for (let k = 0; k <= 12; k++) {
      probe.update(k ? animation.duration / 12 : 0);
      probe.apply(skeleton);
      skeleton.updateWorldTransform(spine.Physics.pose);
      grow();
    }
  }
  probe.clearTracks();
  skeleton.setupPose();
  skeleton.updateWorldTransform(spine.Physics.reset);
  const blend = mode => {
    const B = spine.BlendMode, one = pma ? gl.ONE : gl.SRC_ALPHA;
    if (mode === B.Additive) gl.blendFuncSeparate(one, gl.ONE, gl.ONE, gl.ONE);
    else if (mode === B.Multiply) gl.blendFuncSeparate(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    else if (mode === B.Screen) gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_COLOR, gl.ONE, gl.ONE_MINUS_SRC_COLOR);
    else gl.blendFuncSeparate(one, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  };
  const attribute = (buffer, name, size, type, normalized, array) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, array, gl.DYNAMIC_DRAW);
    const location = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, type, normalized, 0, 0);
  };
  const stage = /^#([0-9a-f]{6})$/i.exec(getComputedStyle(document.documentElement).getPropertyValue('--stage').trim());
  const background = stage ? [0, 2, 4].map(i => parseInt(stage[1].slice(i, i + 2), 16) / 255) : [0.91, 0.94, 0.93];
  function draw() {
    const ratio = devicePixelRatio || 1, box = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.round(box.width * ratio));
    canvas.height = Math.max(1, Math.round(box.height * ratio));
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(background[0], background[1], background[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const w = bounds[2] - bounds[0], h = bounds[3] - bounds[1];
    const zoom = Math.min(canvas.width / (w * 1.15), canvas.height / (h * 1.15));
    const sx = (2 * zoom) / canvas.width, sy = (2 * zoom) / canvas.height;
    const cx = (bounds[0] + bounds[2]) / 2, cy = (bounds[1] + bounds[3]) / 2;
    gl.uniformMatrix3fv(gl.getUniformLocation(program, 'm'), false, [sx, 0, 0, 0, sy, 0, -cx * sx, -cy * sy, 1]);
    gl.uniform1f(gl.getUniformLocation(program, 'pma'), pma ? 1 : 0);
    gl.enable(gl.BLEND);
    for (let c = renderer.render(skeleton, pma, undefined, 2); c; c = c.next) {
      attribute(buffers.p, 'p', 2, gl.FLOAT, false, c.positions);
      attribute(buffers.uv, 'uv', 2, gl.FLOAT, false, c.uvs);
      attribute(buffers.light, 'light', 4, gl.UNSIGNED_BYTE, true, new Uint8Array(c.colors.buffer, c.colors.byteOffset, c.numVertices * 4));
      attribute(buffers.dark, 'dark', 4, gl.UNSIGNED_BYTE, true, new Uint8Array(c.darkColors.buffer, c.darkColors.byteOffset, c.numVertices * 4));
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers.index);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, c.indices, gl.DYNAMIC_DRAW);
      gl.bindTexture(gl.TEXTURE_2D, c.texture.handle);
      blend(c.blendMode);
      gl.drawElements(gl.TRIANGLES, c.numIndices, gl.UNSIGNED_SHORT, 0);
    }
  }
  let paused = false, speed = 1, last = performance.now(), entry = null;
  const view = {
    clips: data.animations.map(a => a.name),
    play(name, loop) { skeleton.setupPose(); entry = state.setAnimation(0, name, loop); entry.mixDuration = 0; log.length = 0; ui('events').textContent = ''; },
    toggle() { paused = !paused; return paused; },
    speed(value) { speed = value; }
  };
  controls(view);
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000) * speed;
    last = now;
    if (!paused) { state.update(dt); state.apply(skeleton); skeleton.update(dt); skeleton.updateWorldTransform(spine.Physics.update); }
    if (entry) ui('time').textContent = entry.getAnimationTime().toFixed(3) + ' s';
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  globalThis.__official = {
    clips: view.clips,
    durations: Object.fromEntries(data.animations.map(a => [a.name, a.duration])),
    seek(name, seconds) { paused = true; skeleton.setupPose(); entry = state.setAnimation(0, name, false); entry.mixDuration = 0; state.update(seconds); state.apply(skeleton); skeleton.updateWorldTransform(spine.Physics.pose); draw(); }
  };
})().catch(error => { ui('events').textContent = 'The official runtime could not play this rig: ' + error.message; throw error; });`;

// A Spine Web Player script: the player plays the embedded rig as it is.
const PLAYER_SCRIPT = `const raw = {
  'skeleton.json': 'data:application/json;base64,' + btoa(unescape(encodeURIComponent(JSON.stringify(DATA.skeleton)))),
  'skeleton.atlas': 'data:text/plain;base64,' + btoa(unescape(encodeURIComponent(DATA.atlas)))
};
for (const [name, uri] of Object.entries(DATA.images)) raw[name] = uri;
let paused = false;
new spine.SpinePlayer('player', {
  jsonUrl: 'skeleton.json', atlasUrl: 'skeleton.atlas', rawDataURIs: raw, animation: DATA.idle, premultipliedAlpha: false,
  showControls: false, showLoading: false, alpha: true, backgroundColor: '#00000000', defaultMix: 0,
  viewport: { padLeft: '12%', padRight: '12%', padTop: '8%', padBottom: '8%', transitionTime: 0 },
  success: p => {
    p.animationState.addListener({ event: (e, ev) => event(ev.data.name, e.trackTime) });
    // The player's own setAnimation also frames the clip; play() starts it, as the player starts paused.
    let entry = null;
    const sk = p.skeleton, setup = () => (sk.setupPose || sk.setToSetupPose).call(sk);
    const view = {
      clips: sk.data.animations.map(a => a.name),
      play(name, loop) { setup(); entry = p.setAnimation(name, loop); log.length = 0; ui('events').textContent = ''; if (!paused) p.play(); },
      toggle() { paused = !paused; if (paused) p.pause(); else p.play(); return paused; },
      speed(value) { p.speed = value; }
    };
    controls(view);
    setInterval(() => { if (entry) ui('time').textContent = entry.getAnimationTime().toFixed(3) + ' s'; }, 100);
    globalThis.__official = {
      clips: view.clips,
      player: p,
      durations: Object.fromEntries(sk.data.animations.map(a => [a.name, a.duration])),
      // Paused, the player draws the skeleton as it stands, so the pose at the time is applied here.
      seek(name, seconds) {
        paused = true; p.pause(); setup();
        entry = p.setAnimation(name, false); entry.mixDuration = 0; entry.trackTime = seconds;
        p.animationState.apply(sk); sk.updateWorldTransform(spine.Physics ? spine.Physics.pose : undefined);
      }
    };
  },
  error: (_p, message) => { ui('events').textContent = 'The official runtime could not play this rig: ' + message; }
});`;
