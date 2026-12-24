// SPDX-License-Identifier: Apache-2.0
// A walk through Love Elective of https://github.com/cnedwin/PortedGamesEgret for games.mjs: the title, the campus, a
// conversation, the wardrobe with a figure moved by bones, outfits put on one after another, and the way back. It
// presses what a player would press, by the names the game gives to a screen reader.
export const query = 'lang=zh';
/** How the measuring finds the browser game behind this one, in the page. */
export const gameOf = '() => window.loveElective?.stage.native.browser';

/** The names of what can be pressed now, in the order of the page. */
const names = player =>
  player.evaluate(() =>
    (window.loveElective?.ui.semantics.publish().nodes ?? [])
      .filter(node => !node.hidden && !node.inert && !node.disabled && node.bounds?.width > 0 && node.name)
      .map(node => `${node.role}: ${node.name}`)
  );
const placeOf = (player, start) =>
  player.evaluate(wanted => {
    const ui = window.loveElective?.ui,
      node = ui?.semantics
        .publish()
        .nodes.find(
          one =>
            !one.hidden &&
            !one.inert &&
            !one.disabled &&
            one.role !== 'group' &&
            one.bounds?.width > 0 &&
            one.name?.startsWith(wanted)
        );
    return node && ui.point(node.id);
  }, start);
/** Waits until something with this name can be pressed. */
async function find(player, start, within = 900) {
  for (let frames = 0; frames < within; frames += 4) {
    const place = await placeOf(player, start);
    if (place) return place;
    await player.step(4);
  }
  throw new Error(`Nothing is called ${start}. There is: ${(await names(player)).join(', ').slice(0, 600)}`);
}
async function press(player, start, frames = 50) {
  const { x, y } = await find(player, start);
  await player.tap(x, y);
  await player.step(frames);
}

/** Goes through a story: reads on, and takes the first answer where the story asks for one. */
async function read(player, most) {
  for (let count = 0; count < most; count++) {
    const place = (await placeOf(player, '繼續')) ?? (await placeOf(player, '略過'));
    if (!place) return;
    await player.tap(place.x, place.y);
    await player.step(40);
  }
}

export default async player => {
  await player.step(240);
  await player.shot('title');
  await press(player, '開始新學期', 90);
  await player.shot('the opening story');
  await read(player, 4);
  await player.shot('further in the story');
  await press(player, '略過', 120);
  await player.shot('the campus');
  for (const place of ['圖書館', '音樂教室', '美術教室']) {
    await press(player, place, 120);
    await player.shot('in ' + place);
    await read(player, 3);
    if (await placeOf(player, '略過')) await press(player, '略過', 90);
    await press(player, '回到校園地圖', 90);
  }
  await press(player, '宿舍', 120);
  await player.shot('the dorm');
  await press(player, '打開衣櫥', 180);
  await player.shot('the wardrobe');
  for (const move of ['試走兩步', '擺姿勢', '致意']) {
    await press(player, move, 20);
    await player.shot(move + ' begins');
    await player.step(60);
    await player.shot(move + ' goes on');
    await player.step(120);
  }
  await press(player, '白襯衫', 60);
  await player.shot('a white shirt');
  for (const view of ['放大臉部', '放大衣著', '放大鞋履', '檢視全身']) {
    await press(player, view, 90);
    await player.shot(view);
  }
  for (const drawer of ['下身', '外套', '鞋子', '襪子', '飾品', '髮型', '上衣']) {
    await press(player, drawer, 60);
    await player.shot('drawer ' + drawer);
  }
  // The figure breathes and blinks by itself for ten seconds.
  await player.step(600);
  await player.shot('at rest');
  await press(player, '印花 T 恤', 60);
  await press(player, '穿好了', 120);
  await player.shot('dressed');
};
