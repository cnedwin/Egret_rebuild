// SPDX-License-Identifier: Apache-2.0
import { featureSets, withFeature } from './features.mjs';
import { choose, inspect, rangeFor, skullSpan } from './profile.mjs';
import { createRecipeHistory, retainParts } from './history.mjs';
import { comparisonReady, createStudio } from './studio.mjs';
import { makeIdentity, studyIdentity, castIdentity, writeIdentity, readIdentity } from './identity.mjs';
import { sampleLine } from './speech.mjs';
import { createPortraitPool } from './stream.mjs';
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
  const query = new URLSearchParams(location.search);
  const worker = url ? () => new Worker(url) : undefined;
  const pool = worker && query.has('pool') ? createPortraitPool({ worker, cacheBytes: 64 * 1024 * 1024 }) : undefined;
  const studio = await createStudio(canvas, {
    gl: location.search.includes('gl2'),
    powerOfTwo: query.has('pot'),
    clay: query.get('clay') === '1',
    strictWorker: !!url,
    worker: pool?.worker ?? worker
  });
  const { settings: s, loader } = studio;
  let playing = !capture && !matchMedia('(prefers-reduced-motion:reduce)').matches,
    quality = 'hero',
    next = 0,
    request = 0,
    fileRead = 0,
    speechRead = 0,
    last = 0;
  const menus = [],
    controls = [];
  const base = studyIdentity;
  const sets = Array.from({ length: 4 }, (_, id) => featureSets(id));
  const parts = sets[0],
    locked = new Set();
  const jump = query.get('edit'),
    jawJump = ['jaw', 'chinWidth', 'chinLength'].includes(jump);
  const key = jawJump ? 'jaw' : query.get('parts');
  let part = parts.find(g => g.key === key)?.key ?? 'nose';
  let recipe = base(Math.max(0, Math.min(3, parseInt(query.get('id') ?? (capture ? '3' : '0'), 10) || 0)));
  if (query.has('face')) s.view = 'face';
  else if (!capture) s.view = 'body';
  if (query.has('parts') || jawJump) {
    const mix = query.get('mix');
    if (/^[0-3]{4,5}$/.test(mix))
      for (const [i, group] of parts.slice(0, mix.length).entries())
        recipe = makeIdentity(withFeature(recipe, group.key, Number(mix[i])));
    focusFace(true);
  }
  const edits = createRecipeHistory(recipe, studio.change);
  function menu(id, labels, values, read, set) {
    const buttons = labels.map((label, i) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.dataset.value = values[i];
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
  let held;
  function syncComparison() {
    const ready = comparisonReady(loader.current);
    const disabled = edits.busy || !edits.previous || !ready;
    const button = $('before');
    if (button.disabled !== disabled) button.disabled = disabled;
    const title = ready ? '' : '动作过渡完成后可对照，请继续播放或单步';
    if (button.title !== title) button.title = title;
  }
  function syncHistory() {
    $('save').disabled = edits.busy || !!held || !loader.current;
    $('undo').disabled = edits.busy || !!held || !edits.previous;
    $('redo').disabled = edits.busy || !!held || !edits.next;
    syncComparison();
    $('generate').disabled = edits.busy || !!held;
    $('lockPart').disabled = edits.busy || !!held;
  }
  function sync() {
    syncHistory();
    const a = loader.current;
    for (const align of menus) align();
    if (inspect(recipe.shape, recipe.id, skullSpan(loader.current)).bad.length) $('lock').checked = false;
    for (const c of controls) c();
    $('play').textContent = playing ? '暂停' : '播放';
    $('num').textContent = '0' + (recipe.id + 1) + '　／　' + Math.round(recipe.shape.height * 100) + ' cm';
    document.querySelector('h2').textContent = names[recipe.id];
    $('note').textContent = inspect(recipe.shape, recipe.id, skullSpan(loader.current)).bad.length
      ? '自定义比例 · 已超出自动选角范围'
      : '同系生成保留当前人物的体型范围';
    $('line').textContent = s.expression === 'speak' ? '口型演示 · 无声' : '';
    $('speak').setAttribute('aria-pressed', String(s.expression === 'speak'));
    $('silk').checked = s.silk;
    for (const id of ['silk', 'orn', 'wind', 'follow', 'speak', 'track']) $(id).disabled = a?.quality === 'far';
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
    syncComparison();
    const label = [
      data.backend,
      data.bones + ' 骨骼',
      data.draws + ' 次绘制',
      data.triangles.toLocaleString() + ' 三角形',
      url ? '后台生成' : '本地生成'
    ].join('　·　');
    if ($('stats').textContent !== label) $('stats').textContent = label;
  }
  async function show(input, level = quality, step = 0) {
    const wanted = makeIdentity(input);
    endHold();
    const n = ++request;
    ++fileRead;
    notice('正在装配　' + names[wanted.id] + '…');
    try {
      const p = edits.change(wanted, level, step);
      syncHistory();
      paint();
      const ok = await p;
      if (request !== n) return false;
      if (ok) {
        recipe = edits.current;
        quality = level;
      }
      sync();
      paint();
      notice('');
      return ok;
    } catch (e) {
      if (request !== n) return false;
      sync();
      throw e;
    }
  }
  $('undo').onclick = () => show(edits.previous, quality, -1).catch(error);
  $('redo').onclick = () => show(edits.next, quality, 1).catch(error);
  const before = $('before');
  function endHold() {
    if (!held) return;
    held = undefined;
    before.setAttribute('aria-pressed', 'false');
    before.removeAttribute('aria-busy');
    studio.endComparison();
    syncHistory();
    notice('');
  }
  async function hold(pointer) {
    if (held || before.disabled) return;
    const session = (held = { pointer });
    before.setAttribute('aria-busy', 'true');
    notice('正在准备改前对照…');
    syncHistory();
    try {
      const ready = await studio.compare(edits.previous);
      if (session !== held) return;
      if (!ready) return endHold();
      before.removeAttribute('aria-busy');
      before.setAttribute('aria-pressed', 'true');
      notice('改前　·　松开返回');
    } catch (e) {
      if (session !== held) return;
      endHold();
      error(e);
    }
  }
  before.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0 || held) return;
    before.setPointerCapture(event.pointerId);
    hold(event.pointerId);
  };
  before.onpointerup =
    before.onpointercancel =
    before.onlostpointercapture =
      event => {
        if (held?.pointer === event.pointerId) endHold();
      };
  before.oncontextmenu = event => event.preventDefault();
  before.onkeydown = event => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    if (!event.repeat) hold(event.key);
  };
  before.onkeyup = event => {
    if (held?.pointer === event.key) endHold();
  };
  before.onblur = endHold;
  window.addEventListener('blur', endHold);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) endHold();
  });
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') endHold();
    if (
      event.isComposing ||
      event.altKey ||
      !(event.ctrlKey || event.metaKey) ||
      event.target.matches?.('input[type=text],textarea,[contenteditable]')
    )
      return;
    const key = event.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    event.preventDefault();
    if (!event.repeat) $(event.shiftKey || key === 'y' ? 'redo' : 'undo').click();
  });
  menu(
    'cast',
    names,
    [0, 1, 2, 3],
    () => recipe.id,
    async id => {
      if (await show(base(id))) {
        next = 0;
        $('lock').checked = true;
        locked.clear();
      }
    }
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
    ['柔光', '逆光', '阴天', '暖光', '窗光'],
    [0, 1, 2, 3, 4],
    () => s.light,
    v => (s.light = v)
  );
  menu(
    'quality',
    ['近景', '轻量', '远景代理'],
    ['hero', 'play', 'far'],
    () => quality,
    q => show(edits.source, q)
  );
  menu(
    'moves',
    [
      '待机',
      '走路',
      '奔跑',
      '行礼',
      '普通攻击',
      '挥锤',
      '持枪',
      '急停',
      '转身',
      '下蹲',
      '招手',
      '指路',
      '格挡',
      '受击',
      '跳跃',
      '打坐',
      '持握',
      '匍匐',
      '攀爬'
    ],
    [
      'idle',
      'walk',
      'run',
      'bow',
      'slash',
      'work',
      'spear',
      'brake',
      'turn',
      'crouch',
      'wave',
      'point',
      'guard',
      'hit',
      'jump',
      'meditate',
      'hold',
      'crawl',
      'climb'
    ],
    () => s.action,
    v => {
      s.action = v;
      s.view = 'body';
      s.zoom = 1;
      s.pitch = v === 'meditate' || v === 'crouch' ? 10 : 3;
      s.yaw =
        v === 'turn'
          ? 14
          : v === 'point'
            ? 29
            : v === 'crawl'
              ? -65
              : v === 'climb'
                ? -119
                : v === 'guard'
                  ? 27
                  : v === 'walk' || v === 'run'
                    ? -55
                    : -29;
      if (v === 'crawl') s.pitch = 15;
      if (v === 'meditate') s.pitch = 11;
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
    // Dragging updates the label locally. A native range commits once on release.
    let dragging = false;
    const labelValue = () => (out.value = Number(dial.value).toFixed(2));
    dial.oninput = () => {
      dragging = true;
      labelValue();
    };
    dial.onpointercancel = () => {
      dragging = false;
      sync();
    };
    dial.onblur = () => {
      if (dragging) {
        dragging = false;
        sync();
      }
    };
    controls.push(() => {
      if (dragging) return;
      if (parent === 'shape') {
        const interval = $('lock').checked && rangeFor(recipe, key, skullSpan(loader.current));
        dial.min = interval ? interval[0] : min;
        dial.max = interval ? interval[1] : max;
        dial.step = '0.0001';
        dial.title = label + '　' + (+dial.min).toFixed(2) + ' – ' + (+dial.max).toFixed(2);
      }
      dial.value = recipe[parent][key] ?? 0;
      labelValue();
    });
    dial.onchange = () => {
      dragging = false;
      const source = edits.source;
      if (
        parent === 'shape' &&
        $('lock').checked &&
        inspect(
          { ...source.shape, [key]: +dial.value },
          source.id,
          source === recipe ? skullSpan(loader.current) : undefined
        ).bad.length
      ) {
        sync();
        notice('这一项和当前体型不匹配');
        return;
      }
      const changed = { ...source, [parent]: { ...source[parent], [key]: +dial.value } };
      if (parent === 'face') {
        focusFace();
        if (key === 'cheekHeight') {
          s.yaw = -38;
          s.pitch = 0;
          s.zoom = 1.07;
        }
      }
      if (key === 'lumbar') {
        s.view = 'bust';
        s.yaw = -113;
        s.pitch = 0;
        s.zoom = 0.935;
      }
      show(changed, parent === 'face' && quality === 'far' ? 'hero' : quality).catch(error);
    };
  }
  $('lock').onchange = () => {
    sync();
    notice(
      $('lock').checked || !inspect(recipe.shape, recipe.id, skullSpan(loader.current)).bad.length
        ? ''
        : '当前体型已超出范围，选择原型可恢复'
    );
  };
  for (const [k, l] of Object.entries({
    width: '脸宽',
    cheekHeight: '颧骨高低',
    cheek: '颧颊',
    eyes: '眼形',
    spacing: '眼距'
  }))
    field('face', k, l);
  for (const row of [
    ['height', '身高 / 米', 1.48, 2.08],
    ['shoulders', '肩宽', 0.82, 1.22],
    ['chest', '胸部', 0.8, 1.28],
    ['waist', '腰围', 0.76, 1.3],
    ['lumbar', '腰窝深浅', -1, 1],
    ['hips', '髋宽', 0.82, 1.22],
    ['legs', '腿长', 0.9, 1.1],
    ['build', '体量', 0.8, 1.25]
  ])
    field('shape', ...row);
  const active = () => sets[recipe.id].find(g => g.key === part);
  const panel = $('features');
  function focusFace(frame = false) {
    if (s.view !== 'face' || frame) {
      s.view = 'face';
      s.yaw = part === 'ears' ? -77 : part === 'nose' ? -31 : part === 'jaw' ? (jump === 'chinWidth' ? 0 : -39) : -10;
      s.pitch = part === 'ears' ? 0 : 3;
      s.zoom = 1.07;
    }
  }
  function selectPart(k) {
    part = k;
    focusFace(true);
    if (quality === 'far') return show(edits.source, 'hero');
  }
  menu(
    'part',
    parts.map(g => g.title),
    parts.map(g => g.key),
    () => part,
    selectPart
  );
  menu(
    'types',
    ['原型', '', '', ''],
    [0, 1, 2, 3],
    () => active().presets.findIndex(({ values }) => Object.entries(values).every(([k, v]) => recipe.face[k] === v)),
    idx => {
      focusFace();
      const next = withFeature(edits.source, part, idx);
      return show(next, quality === 'far' ? 'hero' : quality);
    }
  );
  for (const g of parts) for (const [k, title] of g.dials) field('face', k, title);
  controls.push(() => {
    const group = active();
    $('lockPart').checked = locked.has(part);
    $('lockName').textContent = group.title;
    $('lockInfo').textContent = locked.size ? '已锁 ' + locked.size + ' 项' : '';
    for (const button of $('part').children) {
      const lockedHere = locked.has(button.dataset.value);
      button.dataset.locked = String(lockedHere);
      button.setAttribute('aria-label', button.textContent + (lockedHere ? '，已锁定' : ''));
    }
    $('family').textContent = (recipe.id < 2 ? '女相' : '男相') + ' · ' + group.title;
    for (const [i, b] of [...$('types').children].entries()) b.textContent = group.presets[i].name;
    for (const g of parts)
      for (const [key] of g.dials) {
        const line = $(key).parentElement;
        if (line.parentElement !== $('detail')) $('detail').append(line);
        line.style.display = g.key === part ? 'flex' : 'none';
      }
    $('fine').textContent = group.presets.some(p => Object.entries(p.values).every(([k, v]) => recipe.face[k] === v))
      ? ''
      : '已微调';
  });
  $('lockPart').onchange = () => {
    if ($('lockPart').checked) locked.add(part);
    else locked.delete(part);
    sync();
  };
  $('undoPart').onclick = () => {
    const source = edits.source;
    const face = { ...source.face };
    for (const group of sets[source.id]) Object.assign(face, group.presets[0].values);
    show({ ...source, face }).catch(error);
  };
  panel.ontoggle = () => {
    if (!panel.open) return;
    Promise.resolve(selectPart(part))
      .then(() => {
        sync();
        paint();
        if (!capture && matchMedia('(max-width:800px)').matches) panel.scrollIntoView({ block: 'nearest' });
      })
      .catch(error);
  };
  $('generate').onclick = async () => {
    try {
      const { id } = recipe,
        seed = $('seed').value;
      const faceVersion = query.get('faces') === '2' ? 2 : 1;
      const draw = choose(seed, next, id, id < 2 ? 'female' : 'male', undefined, { faceVersion }).recipe;
      if (await show(retainParts(recipe, draw, locked))) {
        if (seed === $('seed').value) next++;
        $('lock').checked = true;
        sync();
      }
    } catch (e) {
      error(e);
    }
  };
  $('seed').oninput = () => (next = 0);
  $('save').onclick = () => {
    if ($('save').disabled) return;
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
  $('speak').onclick = () => {
    ++speechRead;
    narrate(sampleLine);
  };
  for (const id of ['speech', 'file'])
    $(id).onchange = async () => {
      const file = $(id).files[0];
      if (!file) return;
      $(id).value = '';
      const speech = id === 'speech';
      const n = speech ? ++speechRead : ++fileRead;
      const current = () => n === (speech ? speechRead : fileRead);
      let accepted = false;
      try {
        if (file.size > (speech ? 4194304 : 16384)) throw RangeError('文件过大');
        const text = await file.text();
        if (!current()) return;
        if (speech) narrate(JSON.parse(text));
        else {
          const input = readIdentity(text);
          accepted = true;
          if (await show(input)) {
            locked.clear();
            next = 0;
            sync();
          }
        }
      } catch (e) {
        if (accepted || current()) error(e);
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
  for (const [key, angle] of [
    ['turn', -42],
    ['side', -87]
  ])
    $(key).onclick = () => {
      s.zoom = 1;
      s.yaw = angle;
      s.pitch = 0;
      paint();
    };
  $('reset').onclick = () => {
    s.yaw = s.pitch = 0;
    s.zoom = 1;
    paint();
  };
  $('silk').onchange = () => {
    endHold();
    studio
      .dress($('silk').checked)
      .then(() => paint())
      .catch(error);
  };
  $('follow').onchange = () => {
    s.follow = $('follow').checked;
    paint();
  };
  s.follow = query.has('look');
  $('follow').checked = s.follow;
  if (query.has('portrait')) {
    s.light = 4;
    s.yaw = -18;
    s.pitch = 6;
    s.view = 'face';
  }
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
      if (playing && !held && !document.hidden) paint(Math.min(0.066, (time - last) / 1000) * Number($('pace').value));
      last = time;
      requestAnimationFrame(update);
    };
    requestAnimationFrame(update);
  }
  window.addEventListener('pagehide', e => {
    endHold();
    if (!e.persisted) {
      ++fileRead;
      ++speechRead;
      try {
        studio.dispose();
      } finally {
        pool?.dispose();
        if (url) URL.revokeObjectURL(url);
      }
    }
  });
  await show(recipe);
  if (query.has('parts') || jawJump) {
    panel.open = true;
    s.light = 4;
    sync();
    paint();
    if (!capture)
      requestAnimationFrame(() => {
        panel.scrollIntoView({ block: 'nearest' });
        if (jawJump) $(jump).focus({ preventScroll: true });
      });
  }
  if (!capture && query.has('action'))
    [...$('moves').children].find(b => b.dataset.value === query.get('action'))?.click();
  if (query.has('edit') && !jawJump) {
    const el = $(query.get('edit'));
    if (el?.matches('input[type=range]') && el.closest('details')) {
      const details = el.closest('details');
      details.open = true;
      if (el.id === 'lumbar') {
        s.view = 'bust';
        s.yaw = -113;
        s.zoom = 0.935;
        s.pitch = 0;
      } else if (el.id === 'cheekHeight') {
        s.view = 'face';
        s.yaw = -38;
        s.pitch = 0;
        s.zoom = 1.07;
      }
      s.light = 4;
      sync();
      paint();
      requestAnimationFrame(() => {
        details.scrollIntoView({ block: 'nearest' });
        el.focus({ preventScroll: true });
      });
    }
  }
  if (capture)
    window.actors = {
      withFeature,
      featureSets,
      readIdentity,
      choose,
      inspect,
      studio,
      pool,
      show,
      castIdentity,
      writeIdentity,
      sampleLine,
      base
    };
}
open().catch(error);
