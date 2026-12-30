// SPDX-License-Identifier: Apache-2.0
import { createStudio } from './studio.mjs';
import { makeIdentity, studyIdentity, castIdentity, writeIdentity, readIdentity } from './identity.mjs';
import { sampleLine } from './speech.mjs';
import { names } from './sculpt.mjs';
const $ = id => document.getElementById(id);
const notice = message => ($('msg').textContent = message);
const error = e => notice('未能完成操作　' + (e.message || String(e)));
const capture = location.hash === '#capture';
async function open() {
  const canvas = document.querySelector('canvas'),
    section = document.querySelector('section');
  let url;
  if (typeof Worker !== 'undefined' && typeof ATELIER_WORKER === 'string')
    url = URL.createObjectURL(new Blob([ATELIER_WORKER], { type: 'text/javascript' }));
  const studio = await createStudio(canvas, {
    gl: location.search.includes('gl2'),
    powerOfTwo: new URLSearchParams(location.search).has('pot'),
    worker: url ? () => new Worker(url) : undefined
  });
  const { settings: s, loader } = studio;
  let playing = !capture && !matchMedia('(prefers-reduced-motion:reduce)').matches,
    recipe = makeIdentity(),
    quality = 'hero',
    next = 0,
    request = 0,
    last = 0;
  const menus = [],
    controls = [];
  const base = studyIdentity;
  recipe = base(0);
  function menu(id, labels, values, read, set) {
    const buttons = labels.map((label, i) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = () => {
        Promise.resolve()
          .then(() => set(values[i]))
          .then(() => {
            sync();
            paint();
          })
          .catch(error);
      };
      $(id).append(b);
      return b;
    });
    menus.push(() => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(read() === values[i]))));
  }
  function sync() {
    const a = loader.current;
    for (const align of menus) align();
    for (const c of controls) c();
    $('play').textContent = playing ? '暂停' : '播放';
    $('num').textContent = '0' + (recipe.id + 1) + '　／　' + Math.round(recipe.shape.height * 100) + ' cm';
    document.querySelector('h2').textContent = names[recipe.id];
    $('line').textContent = s.expression === 'speak' ? '口型演示 · 无声' : '';
    $('speak').setAttribute('aria-pressed', String(s.expression === 'speak'));
    $('silk').checked = s.silk;
    for (const id of ['silk', 'orn', 'wind', 'speak', 'track']) $(id).disabled = a?.quality === 'far';
    for (const id of ['moves', 'emote']) for (const btn of $(id).children) btn.disabled = a?.quality === 'far';
  }
  function paint(dt = 0) {
    const k = Math.min(2, Math.max(1.25, devicePixelRatio), 2400 / Math.max(section.clientWidth, section.clientHeight));
    const data = studio.draw(
      dt,
      Math.max(1, Math.round(section.clientWidth * k)),
      Math.max(1, Math.round(section.clientHeight * k))
    );
    if (!data) return;
    const label = [
      data.backend,
      data.bones + ' 骨骼',
      data.draws + ' 次绘制',
      data.triangles.toLocaleString() + ' 三角形',
      url ? '后台生成' : '本地生成'
    ].join('　·　');
    if ($('stats').textContent !== label) $('stats').textContent = label;
  }
  async function show(input, level = quality) {
    const wanted = makeIdentity(input),
      n = ++request;
    source = wanted;
    notice('正在装配　' + names[wanted.id] + '…');
    try {
      const p = studio.change(wanted, level);
      paint();
      if (!(await p) || request !== n) return false;
      recipe = wanted;
      quality = level;
      sync();
      paint();
      notice('');
      return true;
    } catch (e) {
      if (n === request) {
        source = recipe;
        sync();
        error(e);
      }
      throw e;
    }
  }
  menu(
    'cast',
    names,
    [0, 1, 2, 3],
    () => recipe.id,
    id => show(base(id))
  );
  menu(
    'views',
    ['全身', '半身', '面部'],
    ['body', 'bust', 'face'],
    () => s.view,
    v => {
      s.view = v;
      s.zoom = 1;
      s.pitch = 0;
    }
  );
  menu(
    'light',
    ['柔光', '逆光', '阴天', '暖光'],
    [0, 1, 2, 3],
    () => s.light,
    v => (s.light = v)
  );
  menu(
    'quality',
    ['近景', '轻量', '远景代理'],
    ['hero', 'play', 'far'],
    () => quality,
    q => show(recipe, q)
  );
  menu(
    'moves',
    ['待机', '走路', '奔跑', '行礼', '挥剑', '挥锤', '持枪'],
    ['idle', 'walk', 'run', 'bow', 'slash', 'work', 'spear'],
    () => s.action,
    v => {
      s.action = v;
      playing = true;
    }
  );
  menu(
    'emote',
    ['平静', '微笑', '闭眼', '抬眼', '圆唇'],
    ['calm', 'smile', 'blink', 'listen', 'round'],
    () => s.expression,
    v => (s.expression = v)
  );
  function field(parent, key, label, min = -1, max = 1) {
    const line = document.createElement('label'),
      caption = document.createElement('span'),
      dial = document.createElement('input'),
      out = document.createElement('output');
    line.className = 'dial';
    caption.textContent = label;
    Object.assign(dial, { min, max, type: 'range', step: 0.01, id: key });
    line.append(caption, dial, out);
    $(parent).append(line);
    dial.oninput = () => (out.value = Number(dial.value).toFixed(2));
    controls.push(() => {
      dial.value = recipe[parent][key];
      dial.oninput();
    });
    dial.onchange = () => {
      source = { ...source, [parent]: { ...source[parent], [key]: +dial.value } };
      show(source).catch(error);
    };
  }
  let source = recipe;
  for (const [k, l] of Object.entries({
    width: '脸宽',
    jaw: '下颌',
    cheek: '颧颊',
    eyes: '眼形',
    spacing: '眼距',
    nose: '鼻梁',
    mouth: '唇形'
  }))
    field('face', k, l);
  for (const row of [
    ['height', '身高 / 米', 1.48, 2.08],
    ['shoulders', '肩宽', 0.82, 1.22],
    ['chest', '胸围', 0.8, 1.28],
    ['waist', '腰围', 0.76, 1.3],
    ['hips', '髋宽', 0.82, 1.22],
    ['legs', '腿长', 0.9, 1.1],
    ['build', '体量', 0.8, 1.25]
  ])
    field('shape', ...row);
  $('generate').onclick = () => {
    try {
      show(castIdentity($('seed').value, next++)).catch(error);
    } catch (e) {
      error(e);
    }
  };
  $('seed').oninput = () => (next = 0);
  $('save').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([writeIdentity(recipe)], { type: 'application/json' }));
    a.download = names[recipe.id] + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('open').onclick = () => $('file').click();
  $('track').onclick = () => $('speech').click();
  const narrate = track => {
    studio.narrate(track);
    playing = true;
    sync();
    paint();
    notice('');
  };
  $('speak').onclick = () => narrate(sampleLine);
  for (const id of ['speech', 'file'])
    $(id).onchange = async () => {
      const file = $(id).files[0];
      if (!file) return;
      try {
        if (file.size > 4194304) throw RangeError('文件过大');
        const text = await file.text();
        if (id === 'speech') narrate(JSON.parse(text));
        else await show(readIdentity(text));
      } catch (e) {
        error(e);
      } finally {
        $(id).value = '';
      }
    };
  $('play').onclick = () => {
    playing = !playing;
    sync();
  };
  $('step').onclick = () => {
    playing = false;
    paint(1 / 30);
    sync();
  };
  $('reset').onclick = () => {
    s.yaw = s.pitch = 0;
    s.zoom = 1;
    paint();
  };
  $('silk').onchange = () =>
    studio
      .dress($('silk').checked)
      .then(() => paint())
      .catch(error);
  $('wind').onchange = () => {
    s.wind = $('wind').checked;
    paint();
  };
  $('orn').onchange = () => {
    s.ornaments = $('orn').checked;
    paint();
  };
  $('style').oninput = e => {
    s.style = +e.target.value;
    e.target.nextElementSibling.value = s.style.toFixed(2);
    paint();
  };
  let drag;
  canvas.onpointerdown = e => {
    if (!e.isPrimary) return;
    canvas.setPointerCapture(e.pointerId);
    drag = [e.pointerId, e.clientX, e.clientY, s.yaw, s.pitch];
  };
  canvas.onlostpointercapture = () => (drag = null);
  canvas.onpointermove = e => {
    if (drag?.[0] !== e.pointerId) return;
    s.yaw = drag[3] - ((e.clientX - drag[1]) * 240) / section.clientWidth;
    s.pitch = Math.max(-32, Math.min(38, drag[4] + ((e.clientY - drag[2]) * 112) / section.clientHeight));
    paint();
  };
  canvas.addEventListener(
    'wheel',
    e => {
      e.preventDefault();
      s.zoom = Math.min(2.3, Math.max(0.58, s.zoom * Math.exp(-e.deltaY * 0.001)));
      paint();
    },
    { passive: false }
  );
  if (!capture) {
    const ro = new ResizeObserver(() => paint());
    ro.observe(section);
    const update = time => {
      if (playing && !document.hidden) paint(Math.min(0.066, (time - last) / 1000));
      last = time;
      requestAnimationFrame(update);
    };
    requestAnimationFrame(update);
  }
  window.addEventListener('pagehide', e => {
    if (!e.persisted) {
      studio.dispose();
      if (url) URL.revokeObjectURL(url);
    }
  });
  await show(recipe);
  if (capture) window.actors = { studio, show, castIdentity, writeIdentity, sampleLine, base };
}
open().catch(error);
