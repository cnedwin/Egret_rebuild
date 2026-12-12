// SPDX-License-Identifier: Apache-2.0
export const questPalette = 'ocean';
export function hint(view) {
  if (view.phase === 'finished') {
    if (view.winner === 'team') return '配合成功！球已进入目标区';
    if (view.winner === 'teamA' || view.winner === 'teamB') {
      const winner = view.winner.slice(-1) + ' 队赢下本局';
      return view.teams[view.seat] === view.winner ? '你所在的 ' + winner : winner;
    }
    return view.winner === view.seat ? '恭喜你，赢下本局！' : view.winner.slice(1) + ' 号玩家赢下本局';
  }
  if (view.phase === 'waiting') {
    return view.actions.includes('start') ? '你是房主，准备好就开始吧' : '等待房主开始游戏';
  }
  if (view.game === 'quest') {
    const supply = view.energy === null ? '观战中' : '体力 ' + view.energy + ' / 9';
    return supply + (view.actions.includes('choose') ? ' · 请选择行动' : ' · 等待 ' + view.turn.slice(1) + ' 号玩家');
  }
  if (view.game === 'firefly') {
    if (view.actions.includes('light')) return '轮到你了，点按数量或按数字键 ' + view.choices.join('、');
    return (view.seat === 'spectator' ? '观战中 · ' : '') + '等待 ' + view.turn.slice(1) + ' 号玩家点亮';
  }
  if (view.seat === 'spectator') return '观战中 · 仅查看本局进展';
  if (view.game === 'dribble') return '按住方向键或 WASD 移动，松开停止';
  if (view.actions.includes('answer')) return '抢到啦！请选择答案';
  if (view.holder) return view.holder.slice(1) + ' 号玩家正在答题';
  if (!view.actions.includes('buzz')) return '本题已锁定，请等下一题';
  return view.lastChoice != null ? '答错了，还可以重新抢答' : '按空格或点按抢答，获得答题权';
}

// Opposite directions cancel. Releasing one input never cancels a second key or finger.
export function createSteering(send) {
  const down = new Map();
  let x = 0;
  let y = 0;
  function sync() {
    const held = new Set(down.values());
    const horizontal = Number(held.has('right')) - Number(held.has('left'));
    const vertical = Number(held.has('down')) - Number(held.has('up'));
    if (horizontal !== x || vertical !== y) {
      x = horizontal;
      y = vertical;
      send({ x, y });
    }
  }
  return {
    press(id, direction) { down.set(id, direction); sync(); },
    release(id) { down.delete(id); sync(); },
    reset() { down.clear(); sync(); }
  };
}

export function projectPoint({ x, y }) {
  return { x: 36 + 648 * x / 1000, y: 36 + 288 * y / 1000 };
}

// An editable visual preset. It does not change the game rules or the replay.
export const fireflyPalette = 'lagoon';

const skies = {
  lagoon: { night: 0x071a37, dusk: 0x217682, hill: 0x11405c, reeds: 0x062334, wing: 0x74f3de, glow: 0xffdc65 },
  violet: { night: 0x211740, dusk: 0x9c5483, hill: 0x503868, reeds: 0x251f45, wing: 0xe3c2ff, glow: 0xffb866 }
};

// A serpentine path uses the same start and direction across the 5–48 light boards.
export function fireflyPath(length) {
  const rows = Math.ceil(length / 12);
  const columns = Math.ceil(length / rows);
  const radius = Math.min(22, 204 / columns, 64 / rows);
  return Array.from({ length }, (_, i) => {
    const row = Math.floor(i / columns);
    const col = row % 2 ? columns - 1 - i % columns : i % columns;
    const x = 65 + 590 * col / (columns - 1);
    const y = rows === 1 ? 185 - 32 * Math.sin(col * 1.4)
      : 92 + 178 * row / (rows - 1) + 6 * Math.sin(col * 1.3);
    return { x, y, radius };
  });
}

function marsh(g, sky, moonX) {
  g.beginRadialGradientFill(360, 350, 425, [
    { offset: 0, color: sky.dusk }, { offset: 1, color: sky.night }
  ]).drawRect(0, 0, 720, 360).endFill();
  for (let i = 1; i <= 60; i++) {
    g.beginFill(sky.wing, 0.25 + (i % 4) * 0.15)
      .drawCircle(i * 293 % 720, i * 137 % 260, 0.8 + i % 3 * 0.55).endFill();
  }
  // Crescent, distant hills, ripples and paired reed beds.
  g.beginFill(sky.glow, 0.09).drawCircle(moonX, 40, 39).endFill()
    .beginFill(0xffefbf).drawCircle(moonX, 40, 19).endFill()
    .beginFill(sky.night).drawCircle(moonX + 7, 35, 17).endFill()
    .beginFill(sky.hill).moveTo(0, 236).lineTo(90, 272).lineTo(182, 256)
    .lineTo(364, 311).lineTo(486, 258).lineTo(582, 282).lineTo(720, 218)
    .lineTo(720, 308).lineTo(0, 308).endFill()
    .beginFill(sky.night, 0.6).drawRect(0, 308, 720, 52).endFill();
  for (let i = 0; i < 17; i++) {
    g.beginFill(i % 3 ? sky.wing : sky.glow, 0.35)
      .drawRoundRect(90 + i * 157 % 520, 312 + i * 29 % 44, 8 + i * 13 % 36, 2, 2).endFill();
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 24; i++) {
      const x = 360 + side * (360 - 7 * i);
      const y = 360 - (120 - 4 * i) * (0.4 + i % 5 / 6);
      g.beginFill(sky.reeds).moveTo(x - 13, 360).lineTo(x + side * (i % 2 ? 14 : -25), y)
        .lineTo(x + 13, 360).endFill();
    }
  }
}

function firefly(g, { x, y, radius: r }, sky, lit) {
  if (lit) {
    g.beginFill(sky.glow, 0.09).drawCircle(x, y, r * 2.1).endFill()
      .beginFill(sky.glow, 0.28).drawCircle(x, y, r * 1.3).endFill();
  }
  for (const side of [-1, 1]) {
    g.beginFill(lit ? 0xfff4ba : sky.wing, lit ? 0.88 : 0.5)
      .drawEllipse(x + r * (side < 0 ? -1.4 : 0.15), y - r * 1.14, r * 1.25, r * 0.84).endFill();
  }
  g.beginFill(lit ? sky.glow : sky.wing).drawCircle(x, y, r).endFill()
    .beginFill(lit ? 0xfffbd4 : sky.hill).drawCircle(x, y, r * 0.85).endFill()
    .beginFill(sky.reeds).drawCircle(x, y - r * 0.95, r * 0.57).endFill();
  for (const side of [-1, 1]) {
    g.beginFill(0xffffff).drawCircle(x + side * r * 0.19, y - r, r * 0.09).endFill();
  }
}

function relay(game, initial) {
  const sky = skies[fireflyPalette];
  const path = fireflyPath(initial.length);
  game.sprite(g => {
    marsh(g, sky, path.length <= 12 ? 590 : 689);
    g.lineStyle(3, sky.wing, 0.42).moveTo(path[0].x, path[0].y);
    for (const point of path.slice(1)) g.lineTo(point.x, point.y);
    g.lineStyle();
    for (const point of path) firefly(g, point, sky, false);
  });
  const lit = path.map(point => game.sprite(g => firefly(g, point, sky, true)));
  const pointer = game.sprite(g => {
    g.beginFill(sky.glow).moveTo(-10, 0).lineTo(10, 0).lineTo(0, 10).endFill();
  });
  return view => {
    for (const [i, light] of lit.entries()) light.visible = i < view.lit;
    const next = path[view.lit];
    pointer.visible = view.phase === 'playing' && !!next;
    if (next) {
      pointer.x = next.x;
      pointer.y = next.y - next.radius * 1.6 - 16;
    }
  };
}

const navy = 0x102954;
const cyan = 0x65eddf;
const gold = 0xffda58;

// The route follows the highest score. The energy row belongs to the viewer.
function quest(game) {
  const ember = questPalette === 'ember';
  const accent = ember ? 0xffaf64 : cyan;
  const base = ember ? 0x401d3c : 0x0c284b;
  game.sprite(g => {
    g.beginRadialGradientFill(370, 300, 470, [
      { offset: 0, color: ember ? 0x983833 : 0x136879 }, { offset: 1, color: base }
    ]).drawRect(0, 0, 720, 360).endFill();
    for (let i = 0; i < 48; i++) {
      g.beginFill(0xffffff, 0.24 + (i % 4) / 10).drawCircle(i * 103 % 710, i * i * 37 % 144, 1 + i % 2).endFill();
    }
    g.beginFill(gold, 0.12).drawCircle(597, 85, 56).endFill()
      .beginFill(gold).drawCircle(597, 85, 39).endFill();
    for (let i = 0; i < 10; i++) {
      const x = 83 * i;
      g.beginFill(base, 0.47).moveTo(x - 115, 210).lineTo(x, 93 + i * 37 % 64)
        .lineTo(x + 115, 210).endFill();
    }
    g.beginFill(base, 0.72).drawRect(0, 210, 720, 150).endFill();
    for (let i = 0; i <= 24; i++) {
      g.beginFill(accent, 0.6).drawCircle(72 + 24 * i, 245, i % 6 ? 2 : 6).endFill();
    }
  });
  const marker = game.sprite(g => {
    g.beginFill(accent).moveTo(-19, -9).lineTo(19, -9).lineTo(10, 1).lineTo(-10, 1).endFill()
      .beginFill(0xffffff).moveTo(0, -14).lineTo(0, -43).lineTo(16, -14).endFill()
      .beginFill(gold).moveTo(-4, -14).lineTo(-4, -34).lineTo(-16, -14).endFill();
  });
  marker.y = 245;
  const label = size => game.text('', { x: 360, y: 107, size, color: 0xffffff, align: 'center', baseline: 'middle', bold: true });
  const large = label(46);
  const small = label(21);
  const caption = game.text('', { x: 360, y: 305, size: 23, color: accent, align: 'center', baseline: 'middle', bold: true });
  return view => {
    const leader = Math.max(...Object.values(view.scores));
    marker.x = 72 + 576 * Math.min(1, leader / view.targetScore);
    const title = view.phase === 'finished' ? hint(view) : view.scene;
    large.visible = Array.from(title).length <= 10;
    small.visible = !large.visible;
    (large.visible ? large : small).text = title;
    caption.text = view.phase === 'waiting' ? '目标 ' + view.targetScore + ' 分' : '最高分 ' + leader +
      (view.energy === null ? '' : '    ·    体力 ' + view.energy + ' / 9');
  };
}

function quiz(game) {
  game.sprite(g => {
    g.beginRadialGradientFill(360, 180, 415, [
      { offset: 0, color: 0x29589c }, { offset: 1, color: navy }
    ]).drawRect(0, 0, 720, 360).endFill();
    for (let i = 0; i < 24; i++) {
      const a = i * Math.PI / 12;
      g.beginFill(0x7ab1f7, 0.085).moveTo(360, 180)
        .lineTo(360 + Math.cos(a) * 430, 180 + Math.sin(a) * 430)
        .lineTo(360 + Math.cos(a + 0.12) * 430, 180 + Math.sin(a + 0.12) * 430)
        .endFill();
    }
    for (const [x, y, r] of [[70, 90, 14], [601, 60, 9], [640, 255, 14], [87, 234, 7], [210, 294, 10], [482, 300, 6]]) {
      g.beginFill(r > 10 ? gold : cyan).moveTo(x, y - r).lineTo(x + r / 4, y - r / 4)
        .lineTo(x + r, y).lineTo(x + r / 4, y + r / 4).lineTo(x, y + r)
        .lineTo(x - r / 4, y + r / 4).lineTo(x - r, y).lineTo(x - r / 4, y - r / 4).endFill();
    }
  });
  const badge = game.sprite(g => {
    g.beginFill(0x0b234f).drawCircle(188, 191, 79).endFill()
      .beginFill(cyan).drawCircle(188, 182, 79).endFill()
      .beginFill(0x1a3b73).drawCircle(188, 182, 69).endFill();
    for (const [offset, color] of [[10, 0xef9037], [0, gold]]) {
      g.beginFill(color).moveTo(197, 86 + offset).lineTo(239, 86 + offset)
        .lineTo(197, 163 + offset).lineTo(242, 163 + offset).lineTo(149, 276 + offset)
        .lineTo(174, 194 + offset).lineTo(139, 194 + offset).endFill();
    }
  });
  const title = game.text('', {
    x: 455, y: 151, size: 50, color: 0xffffff, align: 'center', baseline: 'middle', bold: true
  });
  const caption = game.text('', {
    x: 455, y: 219, size: 26, color: cyan, align: 'center', baseline: 'middle', bold: true
  });
  const question = game.text('', {
    x: 360, y: 180, size: 86, color: 0xffffff, align: 'center', baseline: 'middle', bold: true
  });
  return view => {
    const waiting = view.phase === 'waiting';
    const playing = view.phase === 'playing';
    title.visible = caption.visible = badge.visible = !playing;
    question.visible = playing;
    if (playing) question.text = view.question;
    else {
      title.text = waiting ? '准备抢答' : '本局结束';
      caption.text = waiting ? '率先拿到 ' + view.targetScore + ' 分获胜' : hint(view);
    }
  };
}

function court(game, initial) {
  const goal = projectPoint(initial.goal);
  const rx = initial.radius * 648 / 1000;
  const ry = initial.radius * 288 / 1000;
  game.sprite(g => {
    g.beginFill(0x136069).drawRoundRect(36, 36, 648, 288, 22).endFill();
    for (let x = 90; x < 680; x += 108) {
      g.beginFill(0x117078).drawRect(x, 36, 54, 288).endFill();
    }
    g.lineStyle(3, 0x8bded3, 0.65).drawRoundRect(36, 36, 648, 288, 22)
      .moveTo(360, 36).lineTo(360, 324).drawCircle(360, 180, 65)
      .drawRect(36, 100, 121, 160).drawRect(563, 100, 121, 160).lineStyle();
    g.beginFill(cyan, 0.25).drawCircle(goal.x, goal.y, 47).endFill()
      .beginFill(gold).drawEllipse(goal.x - rx, goal.y - ry, rx * 2, ry * 2).endFill();
    g.lineStyle(5, gold).moveTo(goal.x, goal.y).lineTo(goal.x, goal.y - 86).lineStyle()
      .beginFill(gold).moveTo(goal.x, goal.y - 88).lineTo(goal.x + 42, goal.y - 72)
      .lineTo(goal.x, goal.y - 56).endFill();
  });
  const ball = game.sprite(g => {
    g.beginFill(navy, 0.55).drawEllipse(-21, 8, 42, 16).endFill()
      .beginFill(0xffffff).drawCircle(0, 0, 19).endFill()
      .beginFill(0xff744f).drawCircle(0, 0, 15).endFill()
      .beginFill(0xffd090).drawCircle(-5, -6, 5).endFill();
  });
  return view => {
    const { x, y } = projectPoint(view.ball);
    ball.x = x;
    ball.y = y;
  };
}

/** Uses the same public Egret entry as the browser client. The server remains the sole game clock. */
export async function createBoard(canvas, initial, onError) {
  const { play } = await import('../client/engine.mjs');
  let draw;
  const game = await play({
    canvas, width: 720, height: 360, background: navy, renderMode: 'on-demand', audio: false,
    setup(g) {
      draw = initial.game === 'quest' ? quest(g) : initial.game === 'buzzer' ? quiz(g) : initial.game === 'firefly' ? relay(g, initial) : court(g, initial);
      draw(initial);
    },
    onError
  });
  return {
    update(view) { draw(view); game.invalidate(); },
    dispose() { return game.dispose(); }
  };
}
