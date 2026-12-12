// SPDX-License-Identifier: Apache-2.0
export function hint(view) {
  if (view.phase === 'finished') {
    if (view.winner === 'team') return '配合成功！球已进入目标区';
    return view.winner === view.seat ? '恭喜你，赢下本局！' : view.winner.slice(1) + ' 号玩家赢下本局';
  }
  if (view.phase === 'waiting') {
    return view.actions.includes('start') ? '你是房主，准备好就开始吧' : '等待房主开始游戏';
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

const navy = 0x102954;
const cyan = 0x65eddf;
const gold = 0xffda58;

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
      draw = initial.game === 'buzzer' ? quiz(g) : court(g, initial);
      draw(initial);
    },
    onError
  });
  return {
    update(view) { draw(view); game.invalidate(); },
    dispose() { return game.dispose(); }
  };
}
