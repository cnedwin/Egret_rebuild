// SPDX-License-Identifier: Apache-2.0
import { createGameClient, RoomEvent } from '../client/index.mjs';

const $ = id => document.getElementById(id);
const query = new URLSearchParams(location.search);
const roomId = query.get('roomId');
const ticket = new URLSearchParams(location.hash.slice(1)).get('ticket');
if (location.hash) history.replaceState(null, '', location.pathname + location.search);

let english = navigator.language.toLowerCase().startsWith('en');
const tr = (zh, en) => english ? en : zh;
let client, room, pending = false, problem = '';
const seats = Array.from({ length: 8 }, (_, i) => 'p' + (i + 1));
const cells = Array.from({ length: 16 }, (_, cell) => {
  const button = document.createElement('button');
  button.dataset.cell = cell;
  button.disabled = true;
  button.append(document.createElement('small'), document.createElement('strong'), document.createElement('span'));
  button.firstChild.textContent = 'ABCD'[cell % 4] + (1 + Math.floor(cell / 4));
  button.onclick = () => send('place', { cell });
  $('board').append(button);
  return button;
});
const players = seats.map(id => {
  const row = document.createElement('li');
  row.dataset.player = id;
  row.append(document.createElement('b'), document.createElement('span'), document.createElement('strong'));
  row.firstChild.textContent = id.toUpperCase();
  $('players').append(row);
  return row;
});

function allowed(action) {
  const view = room?.snapshot.view;
  return !pending && room?.state === 'ready' && view.seat !== 'spectator' &&
    !view.bots.includes(view.seat) && view.actions.includes(action);
}

function render(state = room?.state ?? document.body.dataset.state) {
  document.documentElement.lang = english ? 'en' : 'zh-CN';
  $('language').textContent = tr('EN', '中文');
  $('language').lang = tr('en', 'zh-CN');
  document.body.dataset.state = state;
  const ready = state === 'ready';
  $('connection').disabled = !client || (!ready && state !== 'disconnected');
  $('connection').textContent = ready ? tr('在线', 'Online') :
    state === 'disconnected' ? tr('重新连接', 'Reconnect') : tr('连接中', 'Connecting');
  $('connection').title = ready ? tr('断开连接', 'Disconnect') : $('connection').textContent;
  if (!room) {
    $('intro').textContent = !client ? tr('请用完整的八席试玩邀请链接进入。', 'Open a full eight-seat invitation link.') :
      state === 'disconnected' ? tr('未能加入，请重试或获取新邀请。', 'Join failed. Retry or get a new invitation.') :
      tr('正在连接星图…', 'Connecting to the star map…');
    return;
  }

  const { seat, view } = room.snapshot;
  const { phase, turn, winner, round, board, bots, choices, scores } = view;
  const waiting = phase === 'waiting', finished = phase === 'finished';
  document.body.dataset.seat = seat;
  document.body.dataset.phase = phase;
  $('intro').hidden = true;
  $('match').hidden = false;
  const role = seat === 'spectator' ? tr('观众', 'Viewer') : seat.toUpperCase();
  $('stage').textContent = role + ' / ' + (waiting ? tr('八席对局', '8 SEATS') : view.scene);
  $('prompt').textContent = !ready ? tr('等待连接', 'Not connected') :
    finished ? tr(winner.toUpperCase() + ' 获胜', winner.toUpperCase() + ' wins') :
    waiting ? tr('八人到齐后由 P1 开局', 'P1 starts with all 8 present') :
    allowed('place') ? tr('选择一格落子', 'Pick an open star') :
    tr('轮到 ' + turn.toUpperCase(), turn.toUpperCase() + ' to play');
  $('start').textContent = tr('开局', 'Start');
  $('start').hidden = !view.actions.includes('start');
  $('start').disabled = !allowed('start');
  $('count').hidden = waiting;
  $('count').textContent = String(round).padStart(2, '0') + ' / ' + view.turnLimit;
  $('role').textContent = seat === 'spectator' ? tr('观众席', 'Spectator') :
    tr('我的席位 ', 'Playing as ') + seat.toUpperCase();
  $('energy').textContent = view.energy === null ? tr('只读', 'View only') :
    tr('剩余星子 ', 'Stars left ') + view.energy;
  $('rules').textContent = tr(
    '每人落两子。每颗星计 1 分，两子相隔横二纵一或横一纵二，额外加 3 分。16 手后最高分胜，同分取座号较小者。',
    'Two picks each. Score 1 per star. Span two squares across and one up or down, or vice versa, for +3. Most points after 16 picks wins. Ties favor the lower seat number.');
  $('notice').hidden = !problem;
  $('notice').textContent = problem === 'NEED_PLAYERS' ?
    tr('还需其他玩家入座，请打开全部八个玩家视角。', 'Open all eight player seats to start.') :
    tr('操作未确认，请查看当前棋盘。', 'Move not confirmed. Check the current board.');

  cells.forEach((button, cell) => {
    const owner = board[cell], option = choices.find(entry => entry.choice === cell);
    const value = view.stars[cell];
    button.dataset.owner = owner ?? '';
    button.disabled = owner !== null || !option || !allowed('place');
    button.classList.toggle('bridge', Boolean(option && option.points > value));
    button.children[1].textContent = owner?.toUpperCase() ?? '✦'.repeat(value);
    button.lastChild.textContent = owner ? '✦'.repeat(value) : option ? '+' + option.points : '';
    const label = owner?.toUpperCase() ?? tr('空格', 'Open');
    button.setAttribute('aria-label', [button.firstChild.textContent, label,
      (option?.points ?? value) + tr(' 分', ' points')].join(' '));
  });
  players.forEach((row, i) => {
    const id = seats[i], active = !waiting && turn === id && !finished;
    row.classList.toggle('active', active || winner === id);
    const labels = [];
    if (seat === id) labels.push(tr('我', 'You'));
    if (bots.includes(id)) labels.push(tr('托管', 'Bot'));
    if (active) labels.push('◀');
    if (winner === id) labels.push('★');
    row.children[1].textContent = labels.join(' ');
    row.lastChild.textContent = scores[id];
  });
}

async function send(type, payload = {}) {
  if (!allowed(type)) return;
  if (type === 'place' && !room.snapshot.view.choices.some(option => option.choice === payload.cell)) return;
  pending = true;
  problem = '';
  render();
  try {
    const receipt = await room.sendCommand(type, payload);
    if (!receipt.accepted) problem = receipt.error || 'REFUSED';
  } catch { problem = 'UNCONFIRMED'; }
  finally { pending = false; render(); }
}

async function connect() {
  render('connecting');
  try {
    if (room) return await room.reconnect();
    room = await client.joinRoom({ roomId, game: 'quest', ticket });
    room.on(RoomEvent.CHANGE, () => { problem = ''; render(); });
    room.on(RoomEvent.STATE_CHANGE, event => render(event.payload));
    room.on(RoomEvent.ERROR, () => { problem = 'CONNECTION'; render(); });
    render();
  } catch { render('disconnected'); }
}

$('language').onclick = () => { english = !english; render(); };
$('start').onclick = () => send('start');
$('connection').onclick = () => room?.state === 'ready' ? room.disconnect() : connect();
window.addEventListener('pagehide', event => {
  if (event.persisted) room?.disconnect();
  else client?.dispose();
});
window.addEventListener('pageshow', event => { if (event.persisted && room) void connect(); });
if (roomId && ticket && query.get('game') === 'quest') {
  client = createGameClient({ url: (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/v1/socket' });
  void connect();
} else render('disconnected');
