// SPDX-License-Identifier: Apache-2.0
/** Whether two texts are about the same thing. Agents say one thing in several ways, and nobody wants to read it twice. */

/** The words of a text, with each pair of letters for the Chinese ones. What two texts have in common shows there. */
export function wordsIn(text) {
  const words = text.toLowerCase().match(/[\u4e00-\u9fff]+|[^\s\p{P}\p{S}\u4e00-\u9fff]+/gu) ?? [];
  return new Set(
    words.flatMap(word =>
      /[\u4e00-\u9fff]/.test(word)
        ? Array.from({ length: word.length - 1 }, (_, n) => word.slice(n, n + 2))
        : word.length > 3
          ? [word]
          : []
    )
  );
}

/** How much of the shorter one the other one says too, from 0 to 1. Both are sets of words. */
export const shared = (one, other) =>
  [...one].filter(word => other.has(word)).length / Math.max(1, Math.min(one.size, other.size));

/** What an owner asked for and what an agent then says that it did are told by two people, so less of it is the same. */
const OWN = 0.45,
  /** An agent may say itself that it did as somebody asked. Then no more has to be found than what that was. */
  SAYS_SO = /你要求|你的要求|照你说的|you asked/i,
  /** Whatever somebody wants otherwise, these words stand there. */
  OF_ALL = wordsIn('改成 换成 变成 改为 成了 按钮 要求 别的 不动 change changed into button instead');

/** Which of the texts in `wanted` a line tells of, if it does of any: `{ yours, wish }`. */
export function wishIn(line, wanted) {
  const own = text => wordsIn(text).difference(OF_ALL),
    words = own(line),
    [best] = wanted
      .map(wish => ({ wish, share: shared(own(wish), words) }))
      .toSorted((one, other) => other.share - one.share),
    saysSo = SAYS_SO.test(line),
    isIt = saysSo ? best?.share > 0 : best?.share >= OWN;
  return { yours: saysSo || Boolean(isIt), wish: isIt ? best.wish : undefined };
}

/** What the owner of the game asked for, in their own words, and has not taken back. */
export const wantedOf = ({ notes = [], jobs = [] }) => [
  ...notes.map(one => one.text),
  ...jobs.flatMap(one => (one.asked && !one.back ? one.asked : []))
];
