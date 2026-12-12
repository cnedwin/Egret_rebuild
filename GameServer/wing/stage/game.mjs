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
  for (const [seat, label] of Object.entries({ all: '全部视角', p1: '1 号玩家', p2: '2 号玩家', spectator: '观众' })) {
    const button = document.createElement('button');
    button.textContent = label;
    button.setAttribute('aria-pressed', String(seat === 'all'));
    button.onclick = () => {
      for (const item of nav.querySelectorAll('button')) item.setAttribute('aria-pressed', String(item === button));
      for (const frame of screens.children) frame.hidden = seat !== 'all' && frame.dataset.seat !== seat;
    };
    nav.append(button);
    if (seat === 'all') continue;
    const frame = document.createElement('iframe');
    frame.title = label;
    frame.dataset.seat = seat;
    frame.referrerPolicy = 'no-referrer';
    screens.append(frame);
    // Keep the per-seat secrets out of HTML attributes and the parent URL.
    frame.contentWindow.location.replace(links[seat]);
  }
}

if (fragment) {
  launch(parseInvitations(fragment));
  const boot = await fetch('/games-live/egs/boot.json');
  const { onlineChecks } = await boot.json();
  if (onlineChecks) title.textContent += '　体检 ' + onlineChecks + ' 项通过';
} else title.textContent = '请重新打开终端中的 Wing 试玩地址';
