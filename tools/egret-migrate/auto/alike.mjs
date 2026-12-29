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

/** What stands in quotes in a text. */
const quotedIn = text =>
    new Set(
      [...text.matchAll(/[“「『]([^”」』]+)[”」』]|"([^"]+)"/g)].map(([, one, other]) =>
        (one ?? other).trim().toLowerCase()
      )
    ),
  /** The numbers in a text and what stands in quotes. Two changes that are told in one way differ in these. */
  marksIn = text => quotedIn(text).union(new Set(text.match(/\d+(?:\.\d+)?/g)));

/** How much two texts are alike, from 0 to 1. When each has a number or a quoted word of its own, they are two things. */
export function likeness(one, other) {
  const [mine, its] = [one, other].map(marksIn);
  return mine.isSubsetOf(its) || its.isSubsetOf(mine) ? shared(wordsIn(one), wordsIn(other)) : 0;
}

/** Whether a line says nothing that an earlier one did not say, in whatever order. Here numbers and short words count too. */
export function saysAll(earlier, line) {
  const all = text => wordsIn(text).union(new Set(text.toLowerCase().match(/[^\s\p{P}\p{S}\u4e00-\u9fff]+/gu) ?? []));
  return all(line).isSubsetOf(all(earlier));
}

/** A line and those that say the same, up to the one that says it best. `told` holds what somebody found who read them. */
export function chainOf(told = {}, line) {
  const chain = [line];
  for (let next = told[line]?.as; next !== undefined && !chain.includes(next); next = told[next]?.as) chain.push(next);
  return chain;
}

/** What an owner asked for and what an agent then says that it did are told by two people, so less of it is the same. */
const OWN = 0.45,
  /** In a wish of a few words most of them say how something is to be, and one alone what: “make the start button larger”. */
  OWN_SHORT = 0.75,
  SHORT = 10,
  /** Whoever does what somebody asked for tells of that, as long as it has anything to do with it. */
  AT_IT = 0.2,
  /** An agent may say itself that it did as somebody asked. Then no more has to be found than what that was. */
  SAYS_SO = /你要求|你的要求|照你说的|you asked/i,
  /** Whatever somebody wants otherwise, these words stand there. */
  OF_ALL = wordsIn('改成 换成 变成 改为 成了 按钮 要求 别的 不动 change changed into button instead');

/**
 * Which of the texts in `wanted` a line tells of, if it does of any: `{ yours, wish }`. `at` is the one that whoever says
 * it was at work on. What they decided besides is their own all the same.
 */
export function wishIn(line, wanted, at) {
  const own = text => wordsIn(text).difference(OF_ALL),
    words = own(line),
    saysSo = SAYS_SO.test(line),
    enough = wish => {
      if (wish !== at) return own(wish).size < SHORT ? OWN_SHORT : OWN;
      return quotedIn(wish).isDisjointFrom(quotedIn(line)) ? AT_IT : 0;
    },
    [best] = [...new Set([...(at === undefined ? [] : [at]), ...wanted])]
      .map(wish => ({ wish, share: shared(own(wish), words) }))
      .filter(({ wish, share }) => share > 0 && (saysSo || share >= enough(wish)))
      .toSorted((one, other) => other.share - one.share);
  return { yours: saysSo || Boolean(best), wish: best?.wish };
}

/**
 * What the owner of the game asked for, in their own words. What they took back is not in it, nor what could not be done,
 * nor that somebody is to do as the original does.
 */
export const wantedOf = ({ notes = [], jobs = [] }) => [
  ...notes.flatMap(one => (one.back ? [] : one.text)),
  ...jobs.flatMap(one => (one.asked && !one.back && one.status !== 'aside' ? one.asked : []))
];
