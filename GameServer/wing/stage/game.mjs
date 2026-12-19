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
  #egs-wing [role="status"] { display: flex; flex-wrap: wrap; align-items: center; flex-basis: 100%;
    padding: 0 6px; font-size: 14px; gap: 6px 14px; color: #b1cddd; }
  #egs-wing [data-state="stage"] { color: #61e4cf; }
  #egs-wing [data-state="unheld"], #egs-wing [data-short="true"] { color: #ffce85; }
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

async function readBoot() {
  const response = await fetch('/games-live/egs/boot.json');
  return response.json();
}

function launch(links, { minPlayers, heldSeats }) {
  const initial = ['p1', 'p2', 'spectator'];
  const frames = new Map();
  const extra = Object.keys(links).filter(seat => !initial.includes(seat));
  const selector = document.createElement('select');
  const label = seat => seat === 'spectator' ? '观众' : seat.slice(1) + ' 号玩家';
  const roster = document.createElement('div');
  roster.setAttribute('role', 'status');
  roster.setAttribute('aria-label', '额外玩家席位');
  function updateRoster() {
    if (!extra.length) return;
    const summary = document.createElement('span');
    const labels = { stage: '已切换至舞台', held: '本地代持', unheld: '未代持' };
    let local = 2;
    const seats = extra.map(seat => {
      const state = frames.has(seat) ? 'stage' : heldSeats.includes(seat) ? 'held' : 'unheld';
      if (state !== 'unheld') local++;
      const badge = document.createElement('span');
      badge.dataset.seat = seat;
      badge.dataset.state = state;
      badge.textContent = seat + ' · ' + labels[state];
      return badge;
    });
    // Local windows are not proof of a live connection. Only the host can accept a start.
    summary.dataset.short = String(local < minPlayers);
    summary.textContent = '开局需 ' + minPlayers + ' 人 · ' + (local < minPlayers
      ? '本地还缺 ' + (minPlayers - local) + ' 席，请切换其他玩家视角加入' : '实际在线人数以服务器为准');
    roster.replaceChildren(summary, ...seats);
  }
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
    updateRoster();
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
    nav.append(selector, roster);
    // A holder may have been disconnected while this window was in the background.
    if (heldSeats.length) window.addEventListener('focus', async () => {
      try {
        heldSeats = (await readBoot()).heldSeats;
        updateRoster();
      } catch {
        roster.textContent = '无法更新本机席位，请检查试玩服务';
      }
    });
  }
  initial.forEach(open);
  show('all');
}

if (fragment) {
  const links = parseInvitations(fragment);
  const { onlineChecks, minPlayers, heldSeats } = await readBoot();
  launch(links, { minPlayers, heldSeats });
  if (onlineChecks) title.textContent += '　体检 ' + onlineChecks + ' 项通过';
} else title.textContent = '请重新启动 Wing 预览并打开新的启动页';
