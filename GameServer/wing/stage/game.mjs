// SPDX-License-Identifier: Apache-2.0
import { parseInvitations } from './invitations.mjs';

const fragment = location.hash;
history.replaceState(null, '', location.pathname + location.search);
document.title = '白鹭联机试玩 · Wing 实时舞台';

const style = document.createElement('style');
style.textContent = `
  #egs-wing { height: 100%; display: grid; grid-template-rows: auto minmax(0, 1fr); color: #dbefef; }
  #egs-wing nav { display: flex; gap: 8px; padding: 12px; align-items: center; flex-wrap: wrap; }
  #egs-wing strong { margin-right: auto; padding-left: 6px; }
  #egs-wing select { color: inherit; background: #183347; border: 1px solid #4c7185; border-radius: 8px;
    padding: 8px; font: inherit; cursor: pointer; }
  #egs-wing button { background: #183347; border: 0; border-radius: 8px; font: inherit;
    color: inherit; padding: 9px 16px; cursor: pointer; }
  #egs-wing [aria-pressed="true"] { color: #10344b; background: #61e4cf; }
  #egs-wing section { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(min(100%, 320px), 1fr);
    overflow: auto; gap: 8px; padding: 0 8px 8px; }
  #egs-wing iframe { width: 100%; height: 100%; border: 0; border-radius: 12px; background: #eff6f7; }
  @media (max-width: 620px) {
    #egs-wing strong { width: 100%; }
    #egs-wing button { font-size: 13px; padding: 10px; flex: 1; white-space: nowrap; }
  }
`;
document.head.append(style);

const root = document.createElement('main');
root.id = 'egs-wing';
const nav = document.createElement('nav');
const title = document.createElement('strong');
title.textContent = 'Wing · 联机试玩';
nav.append(title);
const screens = document.createElement('section');
root.append(nav, screens);
document.body.append(root);

function launch(links) {
  const initial = ['p1', 'p2', 'spectator'];
  const frames = new Map();
  const extra = Object.keys(links).filter(seat => !initial.includes(seat));
  const selector = document.createElement('select');
  const label = seat => seat === 'spectator' ? '观众' : seat.slice(1) + ' 号玩家';
  function open(seat) {
    if (frames.has(seat)) return;
    const frame = document.createElement('iframe');
    frame.title = label(seat);
    frame.dataset.seat = seat;
    frame.referrerPolicy = 'no-referrer';
    frames.set(seat, frame);
    screens.append(frame);
    // Keep the per-seat secrets out of HTML attributes and the parent URL.
    frame.contentWindow.location.replace(links[seat]);
  }
  function show(seat) {
    if (seat !== 'all') open(seat);
    for (const item of nav.querySelectorAll('button')) item.setAttribute('aria-pressed', String(item.dataset.seat === seat));
    selector.value = extra.includes(seat) ? seat : '';
    // Keep a visited frame's connection and private state when switching perspectives.
    for (const [id, frame] of frames) frame.hidden = seat === 'all' ? !initial.includes(id) : id !== seat;
  }
  for (const seat of ['all', ...initial]) {
    const button = document.createElement('button');
    button.dataset.seat = seat;
    button.textContent = seat === 'all' ? (extra.length ? '1、2 号和观众' : '全部视角') : label(seat);
    button.onclick = () => show(seat);
    nav.append(button);
  }
  if (extra.length) {
    selector.setAttribute('aria-label', '切换其他玩家视角');
    const placeholder = new Option('其他玩家视角', '');
    placeholder.disabled = true;
    selector.append(placeholder);
    for (const seat of extra) selector.append(new Option(label(seat), seat));
    selector.onchange = () => show(selector.value);
    nav.append(selector);
  }
  initial.forEach(open);
  show('all');
}

if (fragment) {
  launch(parseInvitations(fragment));
  const boot = await fetch('/games-live/egs/boot.json');
  const { onlineChecks } = await boot.json();
  if (onlineChecks) title.textContent += '　体检 ' + onlineChecks + ' 项通过';
} else title.textContent = '请重新打开终端中的 Wing 试玩地址';
