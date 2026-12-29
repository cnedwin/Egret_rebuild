// SPDX-License-Identifier: Apache-2.0
/**
 * Both games in the hands of whoever watches: each in a window of the shape that it was made for, alone or side by side.
 * They come from addresses of their own, so nothing in them can use this page.
 */
const chinese = (localStorage.getItem('migrate-language') ?? navigator.language).startsWith('zh'),
  say = (en, zh) => (chinese ? zh : en),
  { title, view, engine, from, games } = await (await fetch('/play/about')).json(),
  NAMES = {
    old: say(`${from[0]}, the original`, `${from[1]} 原作`),
    new: say(`Egret ${engine}, written anew`, `白鹭 ${engine} 新作`),
    both: say('Side by side', '并排')
  },
  box = document.getElementById('games'),
  tabs = document.getElementById('tabs');

document.documentElement.lang = chinese ? 'zh-CN' : 'en';
document.title = title;
document.getElementById('title').textContent = title;
document.getElementById('back').textContent = say('‹ Workbench', '‹ 回到工作台');
document.getElementById('hint').textContent = say(
  'Many games rest while you play the other one. Click it, and it goes on.',
  '不少游戏会在你去玩另一边时自己暂停，点它一下就继续。'
);
document.documentElement.style.setProperty('--shape', `${view[0]} / ${view[1]}`);

/** What is shown: the game that the address asks for, or both. */
const chosen = () => {
  const asked = location.hash.slice(1);
  return games.includes(asked) || (asked === 'both' && games.length > 1) ? asked : games.at(-1);
};

function draw() {
  const now = chosen(),
    shown = now === 'both' ? games : games.filter(one => one === now);
  tabs.hidden = games.length < 2;
  tabs.replaceChildren(
    ...[...games, 'both'].map(name => {
      const tab = Object.assign(document.createElement('button'), {
        type: 'button',
        role: 'tab',
        textContent: NAMES[name],
        ariaSelected: String(name === now),
        onclick: () => (location.hash = name)
      });
      return tab;
    })
  );
  // A game that is shown already goes on: only what joins or leaves changes.
  for (const one of [...box.children]) if (!shown.includes(one.id)) one.remove();
  for (const name of shown) {
    if ([...box.children].some(one => one.id === name)) continue;
    const figure = Object.assign(document.createElement('figure'), { id: name }),
      frame = Object.assign(document.createElement('iframe'), {
        title: NAMES[name],
        allow: 'autoplay; fullscreen; gamepad'
      }),
      caption = Object.assign(document.createElement('figcaption'), { textContent: NAMES[name] }),
      // Nothing of a game can be seen from here, not even whether it has drawn anything yet.
      opening = Object.assign(document.createElement('small'), {
        textContent: say('Opening. It may stay dark for some seconds.', '正在打开，头几秒可能是黑的，等一下就好。')
      });
    frame.sandbox = 'allow-scripts allow-same-origin allow-forms allow-modals allow-pointer-lock';
    frame.src = `/play/${name}`;
    frame.onload = () => {
      setTimeout(() => opening.remove(), 8000);
      // It takes keys as soon as it is there.
      if (shown.length === 1) frame.focus();
    };
    caption.append(opening);
    figure.append(frame, caption);
    if (name === 'old') box.prepend(figure);
    else box.append(figure);
  }
  box.classList.toggle('both', shown.length > 1);
  document.getElementById('hint').hidden = shown.length < 2;
  if (!games.length)
    box.textContent = say('The web pages of this game are not here any more.', '这个游戏的网页版已经不在了。');
}
addEventListener('hashchange', draw);
draw();
