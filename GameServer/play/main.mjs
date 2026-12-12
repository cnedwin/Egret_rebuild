// SPDX-License-Identifier: Apache-2.0
import { createGameClient, RoomEvent } from '../client/index.mjs';
import { createBoard, createSteering, fireflyPalette, questPalette, hint } from './board.mjs';

const $ = id => document.getElementById(id);
const query = new URLSearchParams(location.search);
const game = query.get('game');
const roomId = query.get('roomId');
const ticket = new URLSearchParams(location.hash.slice(1)).get('ticket');
// Keep the invitation in this tab's memory only. Neither HTTP requests nor the address bar retain it.
if (location.hash) history.replaceState(null, '', location.pathname + location.search);

const messages = {
  INVALID_TICKET: '试玩地址无效或已过期，请重新获取。',
  NOT_YOUR_TURN: '还没轮到你，请等对方点亮。',
  REPEATED_COUNT: '请选择与上一步不同的数量。',
  INVALID_COUNT: '请按剩余数量重新选择。',
  INVALID_JOIN: '房间信息无效，请检查试玩地址。',
  INVALID_VERSION: '客户端和服务端协议版本不一致。',
  ROOM_FULL: '房间已满，请稍后重试。',
  ROOM_CONNECT_TIMEOUT: '连接超时，请确认服务已启动。',
  SESSION_REPLACED: '这个席位已在其他窗口登录。',
  NEED_PLAYERS: '开局人数不足，请邀请更多玩家进入房间。',
  BUZZ_TAKEN: '其他玩家先抢到了。',
  LOCKED: '本题已锁定，请等下一题。',
  NOT_HOLDER: '请先抢答。',
  EXPIRED: '本题已超时。',
  STALE_TURN: '对局已更新，请重试。',
  STALE_EPOCH: '房间已恢复，请重试。',
  ROOM_RECEIPT_TIMEOUT: '未收到回执，请以最新画面为准。'
};
const statuses = { connecting: '连接中', ready: '已连接', disconnected: '已断开', reconnecting: '重连中' };
const directions = {
  ArrowLeft: 'left', ArrowUp: 'up', ArrowRight: 'right', ArrowDown: 'down',
  KeyA: 'left', KeyW: 'up', KeyD: 'right', KeyS: 'down'
};
const quest = game === 'quest';
const quiz = game === 'buzzer';
const relay = game === 'firefly';
const lights = [...$('lights').children];
const choices = [...$('choices').children];
const pad = [...$('pad').children];
const participants = new Map();
const client = createGameClient({ url: (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/v1/socket' });
let room;
let board;
let busy = false;
let deadline;
let timer;
let failed = false;

function setText(element, value) {
  if (element.textContent !== String(value)) element.textContent = value;
}

function showError(code) {
  $('error').hidden = !code;
  if (code) setText($('error'), messages[code] ?? '操作失败，请确认连接后重试。');
}

function updateStatus(state) {
  document.body.dataset.state = state;
  setText($('status'), statuses[state]);
  $('connection').hidden = false;
  $('connection').textContent = state === 'disconnected' ? '重新连接' : '断开连接';
  $('connection').disabled = state === 'connecting';
  if (state !== 'ready') {
    releaseInputs();
    clearInterval(timer);
  }
  showError();
  if (room) updateActions(room.snapshot.view);
}

function allowed(type) {
  return room?.state === 'ready' && room.snapshot.seat !== 'spectator' && room.snapshot.view.actions.includes(type);
}

function updateActions(view) {
  const playing = view.phase === 'playing';
  const viewer = view.seat === 'spectator';
  $('start').hidden = !view.actions.includes('start');
  $('start').disabled = busy || !allowed('start');
  $('choices').hidden = quest ? !view.choices.length : !quiz || !playing;
  if (quest) {
    choices.forEach((button, i) => {
      const option = view.choices.find(move => move.choice === i);
      button.hidden = !option;
      button.disabled = busy || !option || !allowed('choose');
      setText(button.querySelector('span'), option?.label ?? '');
      setText(button.querySelector('small'), option
        ? String.fromCharCode(65 + i) + ' · +' + option.points + ' 分 · 体力 ' + (option.energy >= 0 ? '+' : '') + option.energy
        : '');
    });
  }
  $('buzz').hidden = !quiz || !playing || viewer;
  $('buzz').disabled = busy || !allowed('buzz');
  $('pad').hidden = game !== 'dribble' || !playing || viewer;
  for (const key of pad) key.disabled = !allowed('move');
  if (relay) {
    $('relay').hidden = view.phase === 'waiting';
    $('lights').hidden = !playing || viewer;
    const previous = view.lastCount === null ? '' : '上一步点亮 ' + view.lastCount + ' 只 · ';
    setText($('progress'), playing ? previous + '还剩 ' + (view.length - view.lit) + ' 只' : '全部点亮');
    for (const button of lights) {
      const count = Number(button.dataset.count);
      button.hidden = count > view.maxStep;
      button.disabled = busy || !allowed('light') || !view.choices.includes(count);
    }
  }
  if (quiz && playing) {
    choices.forEach((button, i) => {
      button.disabled = busy || !allowed('answer');
      button.classList.toggle('wrong', view.lastChoice === i);
      setText(button.querySelector('span'), view.choices[i]);
    });
  }
  setText($('hint'), room.state === 'ready' ? hint(view) : '连接已中断，恢复后可继续游戏');
}

// Keep only the most recent unsent direction. A full send queue must
// not silently lose a neutral input when the pointer or key is released.
let pendingDirection;
let sendingDirection = false;
async function steer(direction) {
  pendingDirection = direction;
  if (sendingDirection) return;
  sendingDirection = true;
  try {
    while (pendingDirection && allowed('move')) {
      const current = pendingDirection;
      pendingDirection = undefined;
      try {
        const receipt = await room.setDirection(current.x, current.y);
        if (!receipt.accepted) {
          if (receipt.error === 'STALE_TURN') {
            pendingDirection ??= current;
            await new Promise(resolve => setTimeout(resolve, 50));
          } else showError(receipt.error);
        }
      } catch (error) {
        if (room.state !== 'ready') break;
        if (error.code !== 'ROOM_SEND_QUEUE_FULL' && error.code !== 'ROOM_RECEIPT_TIMEOUT') {
          showError(error.code);
          break;
        }
        pendingDirection ??= current;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    }
  } finally {
    sendingDirection = false;
  }
}

async function command(type, payload) {
  const move = type === 'move';
  if (!allowed(type) || (!move && busy)) return;
  if (!move) {
    busy = true;
    updateActions(room.snapshot.view);
  }
  showError();
  try {
    if (move) return steer(payload);
    const receipt = await room.sendCommand(type, payload);
    if (!receipt.accepted && room.state === 'ready') showError(receipt.error);
  } catch (error) {
    if (room.state === 'ready') showError(error.code);
  } finally {
    if (!move) {
      busy = false;
      updateActions(room.snapshot.view);
    }
  }
}

const steering = createSteering(({ x, y }) => {
  const held = { left: x < 0, right: x > 0, up: y < 0, down: y > 0 };
  for (const key of pad) key.classList.toggle('held', held[key.dataset.direction]);
  void command('move', { x, y });
});

function releaseInputs() {
  steering.reset();
}

function light(count) {
  if (allowed('light') && room.snapshot.view.choices.includes(count)) void command('light', { count });
}

function setupInput() {
  for (const button of lights) button.onclick = () => light(Number(button.dataset.count));
  $('start').onclick = () => command('start');
  $('buzz').onclick = () => command('buzz');
  choices.forEach((button, choice) => { button.onclick = () => command(quest ? 'choose' : 'answer', { choice }); });
  for (const key of pad) {
    key.onpointerdown = event => {
      if (!allowed('move') || event.button !== 0) return;
      key.setPointerCapture(event.pointerId);
      steering.press(event.pointerId, key.dataset.direction);
    };
    key.onpointerup = key.onpointercancel = key.onlostpointercapture = event => steering.release(event.pointerId);
    key.oncontextmenu = event => event.preventDefault();
  }
  window.addEventListener('keydown', event => {
    if (event.altKey || event.metaKey || event.ctrlKey || event.isComposing) return;
    const { code } = event;
    if (relay && /^(Digit|Numpad)[1-4]$/.test(code) && allowed('light')) {
      event.preventDefault();
      if (!event.repeat) light(Number(code.at(-1)));
    } else if (directions[code] && allowed('move')) {
      event.preventDefault();
      if (!event.repeat) steering.press(code, directions[code]);
    } else if (code === 'Space' && allowed('buzz') && event.target !== $('connection')) {
      event.preventDefault();
      if (!event.repeat) void command('buzz');
    } else if (!event.repeat && allowed('choose') && /^Key[A-D]$/.test(code)) {
      choices[code.charCodeAt(3) - 65].click();
    } else if (!event.repeat && allowed('answer') && /^Key[A-D]$/.test(code)) {
      void command('answer', { choice: code.charCodeAt(3) - 65 });
    }
  });
  window.addEventListener('keyup', event => steering.release(event.code));
  window.addEventListener('blur', releaseInputs);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseInputs(); });
}

function scoreboard(view) {
  if (view.teamScores) {
    setText($('teamA'), view.teamScores.teamA);
    setText($('teamB'), view.teamScores.teamB);
  }
  for (const [seat, row] of participants) {
    const bot = view.bots.includes(seat);
    const won = view.winner === seat || (view.teams && view.winner === view.teams[seat]);
    const active = !!won || (view.phase === 'playing' && (view.holder === seat || view.turn === seat));
    row.classList.toggle('current', view.seat === seat);
    row.classList.toggle('active', active);
    const icon = bot ? '#bot' : '#player';
    const image = row.querySelector('use');
    if (image.getAttribute('href') !== icon) image.setAttribute('href', icon);
    const description = bot ? '机器人' : seat === 'p1' ? '房主' : '玩家';
    const current = won ? '冠军' : quest ? '行动中' : relay ? '轮到点亮' : '答题中';
    const team = view.teams?.[seat];
    setText(row.querySelector('small'), (team ? team.slice(-1) + ' 队 · ' : '') + (active ? current : description));
    if (quiz || quest) setText(row.querySelector('b'), view.scores[seat]);
  }
}

function updateClock() {
  const seconds = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
  setText($('clock'), seconds + ' 秒');
  $('clock').classList.toggle('urgent', seconds <= 3);
  if (!seconds) clearInterval(timer);
}

function render({ view, epoch, seq, serverNowMs }) {
  document.body.dataset.phase = view.phase;
  setText($('revision'), epoch + ' · ' + seq);
  if (quiz) {
    const playing = view.phase === 'playing';
    setText($('round'), playing ? '第 ' + view.round + ' 题' : view.phase === 'waiting' ? '等待开局' : '本局结束');
    setText($('question'), playing ? view.question : view.phase === 'waiting' ? '准备抢答' : '本局结束');
    clearInterval(timer);
    if (playing) {
      deadline = performance.now() + Math.max(0, view.deadlineMs - (serverNowMs ?? view.nowMs));
      timer = setInterval(updateClock, 200);
      updateClock();
    } else {
      $('clock').classList.remove('urgent');
      setText($('clock'), '目标 ' + view.targetScore + ' 分');
    }
  } else if (quest) {
    setText($('round'), view.phase === 'waiting' ? '等待开局' : view.phase === 'finished' ? '本局结束' :
      '第 ' + view.round + ' / ' + view.turnLimit + ' 回合');
    setText($('clock'), '目标 ' + view.targetScore + ' 分');
    setText($('question'), view.scene);
  } else if (relay) {
    const phase = view.phase === 'playing' ? '第 ' + view.round + ' 回合' : view.phase === 'waiting' ? '等待开局' : '本局结束';
    setText($('round'), phase);
    setText($('clock'), '已点亮 ' + view.lit + ' / ' + view.length);
    setText($('question'), '还剩 ' + (view.length - view.lit) + ' 只萤火虫');
  } else {
    setText($('round'), view.phase === 'playing' ? '运球中' : view.phase === 'waiting' ? '等待开局' : '挑战成功');
    setText($('clock'), (view.tick / 20).toFixed(1) + ' 秒');
    for (const [id, point] of [['flag', view.goal], ['ball', view.ball]]) {
      $(id).style.left = point.x / 10 + '%';
      $(id).style.top = point.y / 10 + '%';
    }
    if (view.phase === 'finished') releaseInputs();
  }
  if (board) {
    try { board.update(view); } catch { fallback(); }
  }
  scoreboard(view);
  updateActions(view);
}

function fallback() {
  failed = true;
  $('scene').classList.remove('egret');
  void board?.dispose();
  board = undefined;
}

async function drawBoard() {
  try {
    const result = await createBoard(document.querySelector('canvas'), room.snapshot.view, fallback);
    if (failed || client.isDisposed) return void result.dispose();
    board = result;
    board.update(room.snapshot.view);
    $('scene').classList.add('egret');
  } catch { fallback(); }
}

function enter() {
  const { seat, view } = room.snapshot;
  document.body.dataset.game = game;
  document.body.dataset.seat = seat;
  // JSON object order is not seat order (p10 may precede p2).
  const seats = quiz || quest ? Object.keys(view.scores).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))) : ['p1', 'p2'];
  const quizTitle = view.teams ? (seats.length / 2) + 'v' + (seats.length / 2) + ' 抢答'
    : seats.length === 4 ? '四人抢答' : seats.length + ' 人抢答';
  const title = quest ? view.title : quiz ? quizTitle : relay ? '萤火接力' : '协作运球';
  document.title = title + ' · 白鹭联机试玩';
  $('title').textContent = title;
  if (quest) {
    document.body.dataset.palette = questPalette;
    $('intro').textContent = '轮流选择行动，先得 ' + view.targetScore + ' 分获胜。'
      + view.turnLimit + ' 回合后按分数排名，同分时座次靠前者胜。';
  } else if (relay) {
    document.body.dataset.palette = fireflyPalette;
    $('intro').textContent = '每回合点亮 1–' + view.maxStep + ' 只，点亮最后一只的人' + (view.misere ? '输。' : '赢。')
      + (view.noRepeat ? '不能与上一步同数，只剩一只时除外。' : '');
  } else $('intro').textContent = quiz ? '先抢答，再选答案。答对一题得一分。' : '两人合力，把球送到金色旗帜下。';
  if (view.teams) $('intro').textContent = '答对一题为本队加一分，先得 ' + view.targetScore + ' 分的队伍获胜。';
  $('sideTitle').textContent = view.teams ? '队员得分' : quiz || quest ? '本局得分' : relay ? '接力玩家' : '本局队友';
  $('teams').hidden = !view.teams;
  $('players').classList.toggle('compact', seats.length > 4 || !!view.teams);
  $('role').textContent = seat === 'spectator' ? '观众' : seat.slice(1) + ' 号玩家' + (seat === 'p1' ? ' · 房主' : '');
  $('roomId').textContent = roomId;
  $('field').hidden = game !== 'dribble';
  for (const id of seats) {
    const row = $('participant').content.firstElementChild.cloneNode(true);
    row.dataset.player = id;
    if (view.teams) row.dataset.team = view.teams[id];
    row.querySelector('strong').textContent = id.slice(1) + ' 号' + (id === seat ? ' · 我' : '');
    participants.set(id, row);
    $('players').append(row);
  }
  $('welcome').hidden = true;
  $('match').hidden = false;
  setupInput();
  room.on(RoomEvent.ERROR, event => { showError(event.payload.code); });
  room.on(RoomEvent.STATE_CHANGE, event => {
    updateStatus(event.payload);
    if (event.payload === 'ready' && allowed('move')) void command('move', { x: 0, y: 0 });
  });
  room.on(RoomEvent.CHANGE, event => { render(event.payload); });
  updateStatus(room.state);
  render(room.snapshot);
  void drawBoard();
}

async function connect() {
  try {
    if (room) await room.reconnect();
    else {
      updateStatus('connecting');
      room = await client.joinRoom({ roomId, game, ticket });
      enter();
    }
  } catch (error) {
    if (client.isDisposed || room) return;
    updateStatus('disconnected');
    $('welcomeTitle').textContent = '无法加入房间';
    $('welcomeText').textContent = messages[error.code] ?? '请检查服务状态和试玩地址。';
  }
}

$('connection').onclick = () => {
  if (!room || room.state === 'disconnected') void connect();
  else {
    releaseInputs();
    room.disconnect();
  }
};

window.addEventListener('pagehide', event => {
  releaseInputs();
  clearInterval(timer);
  if (event.persisted && room) room.disconnect();
  else {
    client.dispose();
    void board?.dispose();
  }
});
window.addEventListener('pageshow', event => { if (event.persisted && room) void connect(); });

if (ticket && roomId && (quiz || relay || quest || game === 'dribble')) void connect();
else {
  updateStatus('disconnected');
  $('connection').hidden = true;
  $('welcomeTitle').textContent = '请使用试玩地址进入';
  $('welcomeText').textContent = '在终端启动 EGS 服务，把 1 号、2 号玩家和观众的完整地址分别放到不同窗口打开。';
}
