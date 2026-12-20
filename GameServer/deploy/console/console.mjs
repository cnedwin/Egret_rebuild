// SPDX-License-Identifier: Apache-2.0
// All dynamic markup uses escaped text. Credentials stay in the login request.
const $ = id => document.getElementById(id);
const nav = document.querySelector('nav');
const dialog = document.querySelector('dialog');
let en = false, data, editing = false, dirty = false, stale = false;
let revision, pending, posting = false, reading, series = 'rooms';
const t = (zh, english) => en ? english : zh;
const missing = () => t('未采集', 'Not collected');
const esc = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const num = (x, unit = '') => Number.isFinite(x) ? x.toLocaleString('en-US') + unit : missing();
const clock = ms => Number.isFinite(ms) ? new Date(ms).toTimeString().slice(0, 8) : missing();
const stamp = ms => Number.isFinite(ms) ? new Date(ms).toLocaleString(en ? 'en-GB' : 'zh-CN',
  { hour12: false }) : missing();
const fields = ['cpu', 'memory', 'minFreeMiB'];
const names = () => ({
  cpu: 'CPU', memory: t('内存','Memory'), minFreeMiB: t('最低可用内存','Minimum free memory'),
  rooms: t('房间','Rooms'), connections: t('连接','Connections'), queue: t('排队','Queued')
});

$('limits').innerHTML = fields.map((key, i) => `<label><span></span>
  <input id="${key}" type="number" required step="1" min="${i === 2 ? 128 : 50}"
    max="${i === 2 ? 1048576 : 95}" placeholder="${i === 2 ? '128 – 1048576' : '50 – 95'}"></label>`).join('');
for (const key of ['rooms','connections','queue','cpu']) {
  const b = document.createElement('button');
  b.onclick = () => { series = key; draw(); };
  b.value = key;
  $('series').append(b);
}

function notice(text = '', error = false) {
  $('notice').className = error ? 'error' : '';
  $('notice').hidden = !text;
  $('notice').textContent = text;
}
function badge(id, label, style = '') {
  $(id).className = 'tag ' + style;
  $(id).textContent = label;
}
function language() {
  document.documentElement.lang = en ? 'en' : 'zh-CN';
  document.title = 'EGS · ' + t('运维控制台','Operations console');
  document.querySelectorAll('[data-en]').forEach(item => {
    item.dataset.zh ??= item.textContent;
    item.textContent = t(item.dataset.zh, item.dataset.en);
  });
  $('lang').textContent = t('English','中文');
  fields.forEach((key, i) => {
    $(key).previousElementSibling.textContent = names()[key] +
      (i === 2 ? ' (MiB)' : t(' 阈值 (%)',' threshold (%)'));
  });
  if (data) render();
}
$('lang').onclick = () => { en = !en; language(); };

const icons = [
  'M3 21V5l12-2v18M1 21h21M15 7h5v14M10 12v2',
  'M15 21v-2a5 5 0 0 0-5-5H8a5 5 0 0 0-5 5v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M17 4a4 4 0 0 1 0 7m0 4q5 1 4 6',
  'M9 15l6-6M10 7l2-2a5 5 0 0 1 7 7l-2 2M7 10l-2 2a5 5 0 0 0 7 7l2-2',
  'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3'
];

function showHosts(hosts, routerConnections) {
  const c = data?.cluster;
  $('mesh').hidden = !hosts || stale || data?.online === false;
  $('cluster').hidden = !c || $('mesh').hidden;
  $('localTitle').hidden = $('cluster').hidden;
  $('hosts').replaceChildren();
  $('hostCount').textContent = '';
  $('totals').replaceChildren();
  $('clusterNote').textContent = '';
  $('drain').disabled = true;
  $('drain').hidden = true;
  if ($('mesh').hidden) return;
  if (c) {
    const labels = {
      ok:t('正常','Healthy'), pressure:t('请检查','Check capacity'), limited:t('接近上限','Limited'),
      unavailable:t('不可达','Unavailable'), warming:t('预热中','Warming'), draining:t('排空中','Draining')
    };
    const totals = [
      [t('可分配主机','Eligible hosts'),num(c.eligibleHosts)+' / '+num(c.hostCount),t('在线 ','Online ')+num(c.onlineHosts)],
      [t('活跃房间','Active rooms'),num(c.activeRooms),t('有效租约 ','Active leases ')+num(c.activeLeases)],
      [t('已占玩家席','Occupied seats'),num(c.players),t('游戏连接 ','Game sockets ')+num(c.connections)],
      [t('预计可接新房','Estimated openings'),num(c.estimatedRooms),t('未消费预订 ','Open bookings ')+num(c.outstandingBookings)]
    ];
    $('totals').innerHTML = totals.map(([k,v,note]) => '<div>'+k+'<strong>'+v+'</strong><small>'+note+'</small></div>').join('');
    badge('clusterStatus', labels[c.status] || missing(), c.status === 'ok' ? 'good' : c.status === 'unavailable' ? 'bad' : 'warn');
    $('clusterNote').textContent = c.truncated ?
      t('列表不完整，仅展示部分主机。暂不估算集群总量。','Partial host list. Cluster totals are unavailable.') :
      c.reason || t('按各主机最近一次上报统计。游戏连接和入口连接分别计数。','Latest host samples. Ingress and game sockets are counted separately.');
    if (c.draining) {
      // These two counters are pinned to the local router incarnation.
      const here = data.capacity;
      $('clusterNote').textContent += t(' · 本机有效租约 ',' · Local leases ') + num(here.activeLeases) +
        t(' · 未消费预订 ',' · Open bookings ') + num(here.outstandingBookings) +
        t(' · 入口连接 ',' · Ingress sockets ') + num(routerConnections) +
        t('。停机前请撤下入口，并在主机上核查排空结果。','. Remove ingress traffic and verify drain on the host before shutdown.');
    }
    $('drain').hidden = !c.canDrain;
    $('drain').disabled = posting || !c.canDrain;
    $('drain').textContent = c.draining ? t('恢复接收新房','Resume this host') : t('排空本机','Drain this host');
  }
  const labels = en ? ['Server','Placement','Processes','Rooms','Reserved','Estimated free'] :
    ['服务器','新房分配','进程','活跃房间','已预留','预计可接入'];
  if (c) labels.push(...(en ?
    ['Seats','Game / ingress','Leases','Bookings','Routes left','CPU / RAM','Free RAM','Rule processes','Message / rule queue','Rule failures','Process limit','EGS','Build','Age'] :
    ['玩家席','游戏 / 入口连接','有效租约','未消费预订','剩余路由','CPU / 内存','可用内存','规则进程','消息 / 规则排队','规则失败','进程上限','EGS','构建','样本年龄']));
  $('hostFields').innerHTML = '<tr>' + labels.map(l=>'<th>'+l+'</th>').join('') + '</tr>';
  const online = hosts.filter(h=>h.online).length;
  $('hostCount').textContent = (c?.truncated ? t('当前列表在线 ','Online in this list ') : t('在线 ','Online ')) + online + ' / ' + hosts.length +
    t(' · 本机入口连接 ',' · Local router connections ') + num(routerConnections);
  $('hosts').innerHTML = hosts.map(h => {
    const state = h.state === 'unknown' ? missing() : !h.online ? t('心跳过期','Expired') :
      h.draining ? t('排空中','Draining') : h.state === 'unreachable' ? t('不可达','Unreachable') :
      h.state === 'warming' ? t('预热中','Warming') : h.pressure ? t('负载偏高','Pressure') :
      h.free == null ? missing() : h.free ? t('可接入','Accepting') : t('暂无余量','No spare capacity');
    const ok = h.online && h.free && !h.draining && !h.pressure;
    const cells = [esc(h.id)+(h.local?t(' · 本机',' · Local'):''),
      '<span class="tag '+(ok?'good':'warn')+'">'+state+'</span>',
      ...[h.processes,h.active,h.pending,h.free].map(v=>h.online?num(v):'—')];
    if (c) cells.push(num(h.players),num(h.connections)+' / '+num(h.routerConnections),
      num(h.activeLeases),num(h.outstandingBookings),num(h.routeRemaining),num(h.cpu,'%')+' / '+num(h.memory,'%'),num(h.freeMiB,' MiB'),
      num(h.ruleProcesses),num(h.queuedMessages)+' / '+num(h.rulesQueued),num(h.ruleFailures),num(h.maxNodes),
      esc(h.version || missing()),esc(h.build?.slice(0,10) || missing()),num(h.ageMs,' ms'));
    return '<tr><td>'+cells.join('</td><td>')+'</td></tr>';
  }).join('');
}

function overview() {
  showHosts(data.mesh, data.capacity.routerConnections);
  const { capacity:c, nodes, host, config, events } = data;
  const sum = key => nodes.length && nodes.every(n => Number.isFinite(n[key]))
    ? nodes.reduce((a, n) => a + n[key], 0) : null;
  const free = t('还可接入','Available');
  const stats = [
    [t('活跃房间','Active rooms'), c.activeRooms,
      `${free} ${num(c.availableRooms)} · ${t('预留','Reserved')} ${num(c.reservedRooms)}`],
    [t('已占玩家席','Occupied seats'), c.players, t('含占席裁判，不含旁观者','Includes seated referees')],
    [t('连接数','Connections'), c.connections, free + ' ' + num(c.availableConnections)],
    [t('规则进程','Rule processes'), sum('ruleProcesses'), t('规则排队 ','Rules queued ') + num(sum('rulesQueued'))]
  ];
  $('stats').innerHTML = stats.map(([name, value, note], i) =>
    `<article class="panel stat"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[i]}"/></svg>
     ${name}<strong>${num(value)}</strong><footer>${note}</footer></article>`).join('');
  $('resources').innerHTML = `<h2>${t('主机资源','Host resources')}</h2>` +
    ['cpu','memory'].map(key => {
      const value = host?.[key];
      return `<div class="row">${names()[key]}<strong>${num(value,'%')}</strong></div>` +
        (Number.isFinite(value) ? `<meter aria-label="${names()[key]}" class="${value >= config[key] ? 'hot' : ''}"
          value="${value}" min="0" max="100"></meter>` : '<br>') +
        `<small>${t('阈值','Threshold')} ${num(config[key],'%')}</small>`;
    }).join('') + `<div class="row">${t('可用内存','Free memory')}<strong>${num(host?.freeMiB,' MiB')}</strong></div>`;

  const ready = nodes.filter(n => n.ready && !n.draining).length;
  const policy = c.auto ? t('原生自动','Native auto') :
    config.automatic ? t('托管自动','Managed auto') : t('手动','Manual');
  $('count').textContent = (fleet() ? policy + ' · ' : '') + t('就绪 ','Ready ') + ready + ' / ' + nodes.length;
  const headers = en ? ['Node','PID','State','Rooms / limit','Occupied seats','Connections','Messages queued',
    'Rules queued','Rule processes','Rule mean (cumulative, µs)','Rule failures'] :
    ['节点','PID','状态','房间占用 / 上限','已占玩家席','连接','消息排队','规则排队','规则进程','规则累计平均耗时 (µs)','规则失败'];
  $('columns').innerHTML = '<tr>' + headers.map(s => '<th>' + s + '</th>').join('') + '</tr>';
  $('nodes').innerHTML = nodes.map(n => {
    const [label, cls] = n.draining ? [t('排空中','Draining'),'warn'] :
      n.ready ? [t('就绪','Ready'),'good'] : [t('未就绪','Not ready'),''];
    const cells = [esc(n.id), Number.isInteger(n.pid) ? n.pid : missing(), `<span class="tag ${cls}">${label}</span>`,
      num(n.activeRooms) + ' / ' + num(n.roomLimit), ...[n.players,n.connections,n.queuedMessages,
        n.rulesQueued,n.ruleProcesses,n.ruleLatencyUs,n.ruleFailures].map(x => num(x))];
    return '<tr><td>' + cells.join('</td><td>') + '</td></tr>';
  }).join('') || `<tr><td colspan="11">${t('暂无节点','No nodes')}</td></tr>`;
  const levels = {info:t('信息','Info'),warn:t('警告','Warning'),error:t('错误','Error')};
  $('events').innerHTML = [...events].sort((a,b) => b.at - a.at).map(e =>
    `<div class="row event"><small>${stamp(e.at)}</small><span class="tag ${e.level === 'error' ? 'bad' : e.level === 'warn' ? 'warn' : ''}">${levels[e.level]}</span><span>${esc(e.message)}</span></div>`
  ).join('') || `<div class="empty">${t('暂无事件','No events')}</div>`;
  draw();
}

// Plot observed timestamps only. Missing readings split the line.
function draw() {
  if (!data || editing) return;
  const canvas = $('plot'), w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w) return;
  for (const b of $('series').children) {
    b.setAttribute('aria-pressed', String(b.value === series));
    b.textContent = names()[b.value];
  }
  const ctx = canvas.getContext('2d'), scale = window.devicePixelRatio || 1;
  canvas.width = w * scale;
  canvas.height = h * scale;
  ctx.scale(scale, scale);
  ctx.font = '12px system-ui';
  ctx.fillStyle = '#60788b';
  ctx.textAlign = 'center';
  const rows = [...data.history].sort((a,b) => a.at - b.at);
  const values = rows.map(row => row[series]).filter(Number.isFinite);
  const unit = series === 'cpu' ? '%' : '';
  const show = row => {
    $('reading').textContent = [names()[series], num(row?.[series], unit), clock(row?.at)].join('  ·  ');
  };
  show(rows.at(-1));
  canvas.setAttribute('aria-label', $('reading').textContent);
  canvas.onpointerleave = () => show(rows.at(-1));
  if (!values.length) {
    canvas.onpointermove = null;
    $('reading').textContent = '';
    return ctx.fillText(missing(), w/2, h/2);
  }
  const max = unit ? 100 : 4 * Math.ceil(values.reduce((m,v) => Math.max(m,v), 1) / 4);
  const left = Math.max(45, ctx.measureText(num(max, unit)).width + 12), bottom = h - 26;
  const first = rows[0].at, last = rows.at(-1).at;
  canvas.onpointermove = e => {
    const at = first + (last - first) * (e.offsetX - left) / (w - left - 8);
    show(rows.reduce((a,b) => Math.abs(a.at-at) < Math.abs(b.at-at) ? a : b));
  };
  ctx.strokeStyle = '#e6eef2';
  ctx.textAlign = 'right';
  for (let i = 0; i <= 4; ++i) {
    const y = bottom - i * (bottom - 10) / 4;
    ctx.fillText(num(i * max / 4, unit), left - 10, y + 4);
    ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(w - 8, y); ctx.stroke();
  }
  ctx.textAlign = 'left';
  ctx.fillText(clock(first), left, h - 3);
  ctx.textAlign = 'right';
  if (last > first) ctx.fillText(clock(last), w - 8, h - 3);
  ctx.strokeStyle = ctx.fillStyle = '#008878';
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  let pen = false;
  ctx.beginPath();
  for (const r of rows) {
    if (!Number.isFinite(r[series])) { pen = false; continue; }
    const x = left + (w - left - 8) * (last === first ? .5 : (r.at - first) / (last - first));
    const y = bottom - r[series] * (bottom - 10) / max;
    if (pen) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
    if (!pen || r === rows.at(-1)) ctx.fillRect(x-2, y-2, 4, 4);
    pen = true;
  }
  ctx.stroke();
}
new ResizeObserver(draw).observe($('plot'));

function loadConfig() {
  const c = data.config;
  revision = c.revision;
  dirty = false;
  for (const key of fields) $(key).value = c[key];
  $('automatic').checked = c.automatic;
  $('mail').checked = c.mail;
}
const fleet = () => data.mode === 'fleet';
const managedAllowed = () => fleet() && data.measured && data.adjustable && !data.capacity.auto;
function mailOnly() {
  return $('mail').checked!==data.config.mail &&
    $('automatic').checked===data.config.automatic &&
    fields.every(k=>$(k).valueAsNumber===data.config[k]);
}
function manualAllowed() {
  return data.online && fleet() && !data.capacity.auto && !data.config.automatic;
}
function controls() {
  const c = data.capacity, busy = posting || stale || !data.online;
  for(const field of fields) $(field).disabled=busy || !data.adjustable;
  $('mail').disabled=posting || stale || !data.mailReady;
  const changed = revision !== data.config.revision;
  $('revision').textContent = 'Rev. ' + revision;
  $('conflict').hidden = !changed;
  $('conflict').textContent = t('配置已变更，请撤销编辑并重新核对。','Settings changed. Discard edits to reload.');
  $('policy').textContent = c.auto ? t('原生自动扩容已接管。','Native autoscaling is active.') :
    !fleet() ? t('单节点模式不支持扩容。','Scaling requires fleet mode.') :
    !data.measured ? t('尚未采集主机资源，暂不能开启。','Host metrics required before enabling.') :
    t('余量不足时按需增加进程，持续空闲时排空。重启后恢复启动配置。','Grow on demand and drain idle processes. Settings reset after restart.');
  $('automatic').disabled = posting || (!managedAllowed() && !$('automatic').checked);
  $('save').disabled = posting || stale || changed || !dirty ||
    (!mailOnly() && (busy || ($('automatic').checked && !managedAllowed())));
  $('discard').disabled = posting || !dirty;
  $('fleet').textContent = `${t('期望','Desired')} ${num(c.desiredNodes)} · ${t('建议','Recommended')} ${num(c.recommendedNodes)} · ${t('上限','Max')} ${num(c.maxNodes)}`;
  $('gate').textContent = manualAllowed() ? t('手动模式 · 提交前需要确认','Manual mode · Confirmation required') :
    t('仅在线集群可用，需关闭托管及原生自动扩容。','Requires an online fleet with both autoscalers off.');
  const max=data.adjustable ? Math.min(c.maxNodes,c.desiredNodes+(c.canGrow?1:0),data.nodes.length+1) : c.maxNodes;
  if (manualAllowed() && data.adjustable) $('gate').textContent = c.canGrow ?
    t('单次可增加一个进程。','Add at most one process per sample.') :
    t('等待主机资源恢复或下次采样。仍可缩容。','Growth paused until fresh headroom. Draining is available.');
  $('target').max = max;
  $('target').disabled = busy || !manualAllowed();
  const target = $('target').valueAsNumber;
  $('adjust').disabled = $('target').disabled || !Number.isInteger(target) ||
    target < 1 || target > max || target === c.desiredNodes;
  badge('mailStatus', data.mailReady ? t('就绪','Ready') : t('未就绪','Not ready'), data.mailReady ? 'good' : 'warn');
  $('testMail').disabled = posting || stale || !data.mailReady;
}
function render() {
  const states = {
    ok:[t('正常','Healthy'),'good'], pressure:[t('资源紧张','Pressure'),'warn'],
    limited:[t('受限','Limited'),'warn'], unavailable:[t('不可用','Unavailable'),'bad'],
    warming:[t('预热中','Warming'),'']
  };
  const mode = data.cluster ? t('服务运行','Operations') : data.mesh ? t('本机进程池','Local fleet') : fleet() ? t('集群','Fleet') : t('单节点','Single node');
  document.querySelector('.title h1').textContent = editing ? $('settings').textContent :
    mode + t('概览',' overview');
  badge('status', ...states[stale ? 'unavailable' : data.status]);
  $('fresh').textContent = [data.online && !stale ? t('在线','Online') : t('离线','Offline'),
    stamp(data.now), t('采样距今 ','Sample age ') + num(data.ageMs,' ms'), t('每 3 秒刷新','Refresh 3 s')].join(' · ');
  $('reason').textContent = data.reason;
  $('reason').hidden = !data.reason;
  $('overview').hidden = editing;
  $('manage').hidden = !editing;
  for (const b of nav.children) {
    if (editing === (b.id === 'settings')) b.setAttribute('aria-current','page');
    else b.removeAttribute('aria-current');
  }
  if (!dirty && revision !== data.config.revision) loadConfig();
  controls();
  if (!editing) overview();
}
$('config').oninput = () => { dirty = true; controls(); };
$('target').oninput = controls;
$('discard').onclick = () => { loadConfig(); controls(); notice(); };
$('home').onclick = () => { editing = false; render(); };
$('settings').onclick = () => { editing = true; render(); };

// Serialize writes and discard any pre-write poll still in flight.
let session;
function signedIn(yes) {
  $('login').hidden = yes;
  nav.hidden = $('logout').hidden = $('dashboard').hidden = !yes;
  if (yes) return;
  session=undefined;
  dialog.close();
  pending = data = revision = undefined;
  editing = dirty = stale = false;
  for (const id of ['config','scale','login']) $(id).reset();
  showHosts(null);
  for (const id of ['nodes','events','resources','stats']) $(id).replaceChildren();
  const plot=$('plot');
  plot.getContext('2d').clearRect(0,0,plot.width,plot.height);
  for(const id of ['reason','fresh','count','fleet','detail']) $(id).textContent='';
  $('password').focus();
}

async function request(route, body, signal) {
  const options = { cache:'no-store', credentials:'same-origin', redirect:'error', signal };
  if (body) {
    options.method = 'POST';
    options.headers = { 'Content-Type':'application/json', 'X-EGS-Console':'1' };
    options.body = JSON.stringify(body);
  }
  if (session) options.headers = {...options.headers, Authorization:'Bearer '+session};
  const res = await fetch('/api/' + route, options);
  if (res.status !== 200) {
    const reply = await res.json().catch(() => ({}));
    throw { status:res.status, code:reply?.error };
  }
  if (route==='login') session=(await res.json()).token;
  if (!body) return res.json();
}
function failure(err) {
  if (err.status === 401) signedIn(false);
  const message = err.status ? t('请求失败','Request failed') + ' · ' + (err.code || err.status) :
    t('无法连接控制台，数据可能已过期。','Console unreachable. Data may be stale.');
  notice(message, true);
}
async function poll() {
  if (posting || reading) return;
  const token = new AbortController();
  reading = token;
  const timer = setTimeout(() => token.abort(), 8000);
  try {
    const next = await request('overview', null, token.signal);
    if (reading !== token) return;
    if (stale && $('notice').className === 'error') notice();
    stale = false;
    data = next;
    signedIn(true);
    render();
  } catch (e) {
    if (reading !== token) return;
    if (!data) {
      signedIn(false);
      if (e.status === 401) return;
    }
    failure(e);
    if (data) { stale = true; render(); }
  } finally {
    clearTimeout(timer);
    if (reading === token) reading = null;
  }
}

function lock(value) {
  posting = value;
  for (const item of document.querySelectorAll('input,form button,#logout,#testMail,#refresh,#drain')) {
    item.disabled = value;
  }
  if (data) controls();
  else if (!value) $('password').focus();
}
async function post(route, body) {
  if (posting) return;
  reading?.abort();
  reading = null;
  lock(true);
  notice();
  try {
    await request(route, body, AbortSignal.timeout(route==='scale'?35000:18000));
    if (route === 'logout') { signedIn(false); return; }
    if (route === 'config'||route==='mail') { revision = undefined; dirty = false; }
    if (route === 'scale') $('scale').reset();
    if (route !== 'login') notice(t('请求已成功提交。','Request accepted.'));
    if (data) stale = true;
  } catch (err) {
    if(route==='logout'){
      signedIn(false);
      notice(t('本地已退出，服务端注销未确认。','Signed out locally. Server logout unconfirmed.'),true);
      return;
    }
    failure(err);
    if (!data) return;
  } finally { lock(false); }
  await poll();
}
$('login').onsubmit = e => {
  e.preventDefault();
  post('login', { password:$('password').value });
  $('password').value = '';
};
$('logout').onclick = () => post('logout', {});
$('refresh').onclick = poll;
$('config').onsubmit = e => {
  e.preventDefault();
  if ($('save').disabled) return;
  if (mailOnly()) return post('mail',{revision,mail:$('mail').checked});
  const values = { revision, automatic:$('automatic').checked, mail:$('mail').checked };
  for (const key of fields) values[key] = $(key).valueAsNumber;
  post('config', values);
};

// Confirm a snapshot, never substitute a newer revision after a poll.
$('scale').onsubmit = e => {
  e.preventDefault();
  if ($('adjust').disabled) return;
  const nodes = $('target').valueAsNumber;
  const from = data.capacity.desiredNodes;
  pending = { nodes, from, revision:data.config.revision };
  $('prompt').textContent = t('确认调整节点规模？','Confirm node change?');
  $('detail').textContent = t('期望节点数','Desired nodes') + '  ' + from + ' → ' + nodes;
  dialog.showModal();
};
$('testMail').onclick = () => {
  pending = { mail:true };
  $('prompt').textContent = t('确认发送测试邮件？','Send test email?');
  $('detail').textContent = document.querySelector('#manage article p').textContent;
  dialog.showModal();
};
$('drain').onclick = () => {
  const c = data?.cluster;
  if (posting || stale || !data?.online || !c?.canDrain) return;
  pending = { hostId:c.hostId, revision:c.drainRevision, draining:!c.draining };
  $('prompt').textContent = c.draining ? t('恢复本机接收新房？','Accept new rooms here?') :
    t('暂停向本机分配新房？','Drain this host?');
  $('detail').textContent = c.hostId + ' · ' + (c.draining ?
    t('本机将重新参与分配，仍受资源和进程限额保护。','Resume placement within the host resource and process limits.') :
    t('保留已有房间和重连。停机前请撤下入口流量，核对房间、租约、预订与中转连接都已清零。','Existing rooms and rejoining players stay. Remove ingress traffic and check rooms, leases, bookings and relays before shutdown.'));
  dialog.showModal();
};
$('cancel').onclick = () => dialog.close();
$('confirm').onclick = () => {
  dialog.close();
  if (!data || posting || stale) return;
  if (pending.hostId && data.online && data.cluster?.canDrain && pending.hostId === data.cluster.hostId &&
      pending.revision === data.cluster.drainRevision && pending.draining !== data.cluster.draining)
    return post('host-drain', pending);
  const { mail, nodes, from, revision } = pending;
  if (mail && data.mailReady) return post('test-mail', {});
  if (!mail && manualAllowed() && from === data.capacity.desiredNodes &&
      revision === data.config.revision && Number.isInteger(nodes) && nodes >= 1 &&
      nodes <= data.capacity.maxNodes) return post('scale', { revision, nodes });
  notice(t('状态已变化，请重新确认。','State changed. Review again.'), true);
};
language();
signedIn(false);
setInterval(() => { if (data) poll(); }, 3000);
