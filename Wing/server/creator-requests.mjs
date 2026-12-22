// SPDX-License-Identifier: Apache-2.0
/**
 * What a creator asks for in words on the director's desk, where it is more than an edit: the next step of the game's
 * roadmap (`stepRequest`), in Chinese or English, with what else they say, or the whole game anew
 * (`regenerateRequest`). A question about building on, or a word against it, asks for neither. `stepAsked` says which
 * step of the roadmap is meant, and answers when there is nothing to build.
 */
import { titledPlan, titleText } from './step-cards.mjs';

/** What may stand before a request in its own clause, as in「好的，那就继续搭建吧」. */
const LEAD =
  '(?:(?:好的?|行|嗯+|可以|没问题|不错|那么?|就|请你?|麻烦你?|帮我|你|然后|接下来|现在|先|再|开始|我们|咱们|ok(?:ay)?)[\\s，,。.!！]*)*';
const TAIL = '\\s*(?:吧|了|啦|呗|哦|喔|噢|哈|呀|嘛|谢谢|[～~])*';
const NUMBER = '第\\s*(\\d+|[一二三四五六七八九十]+)\\s*步';
const BUILD = '搭(?:建|(?!建))';
const GO_ON = `(?:继续|接着)\\s*(?:${BUILD}|往下(?:做|${BUILD}))`;
/** The steps to come, in the words of one who asks for them: Wing builds them one at a time. */
const REST = '(?:\\s*(?:一步|(?:剩下|后面|接下来|余下)的?(?:全部|所有)?的?(?:步骤|内容|部分|几步)))?';
/** A question or a condition after the request:「继续搭建需要多久」and「继续搭建之前先改名字」ask for no step. */
const NOT_NOW =
  '(?!\\s*(?:之前|以前|前|了?(?:之|以)?后(?![面续边])|的话|需要|要(?:多|花|用)|会|能|可不可以|可以吗|是|吗|呢|怎么|为什么|什么|多久|多长|几|大概|估计|有没有|了吗))';
/** One of these before「继续搭建」in the same clause turns it down, or asks. */
const AGAINST = /[不别没勿停暂甭莫]|什么|怎么|多久|何时|是否|如果|要是|等|前$/;

const FIRST_NAMED = new RegExp(
  `^${LEAD}(?:(?:继续|接着)\\s*)?(?:${BUILD}|做)\\s*${NUMBER}${NOT_NOW}(?:\\s*[：:]\\s*([^\\n]*))?`,
  'i'
);
const FIRST = new RegExp(
  `^${LEAD}(?:${GO_ON}\\s*(?:下一步)?|(?:继续|接着)?\\s*(?:${BUILD}|做)\\s*下一步)${NOT_NOW}${REST}${TAIL}`,
  'i'
);
/** A last clause, or a whole request, that says no more than to go on. */
const LAST = new RegExp(
  `^${LEAD}(?:(?:继续|接着)\\s*(?:往下)?\\s*(?:${BUILD}|做|来)?\\s*(?:下去)?\\s*(?:下一步)?|(?:${BUILD}|做|开始|进行)?\\s*下一步|往下(?:做|${BUILD}))${TAIL}$`,
  'i'
);
/** The same at the end of a clause that says something else first, as in「敌人太快然后继续搭建」. */
const AT_END = new RegExp(
  `^(.+?)(?:然后|再|就|那就|可以)?\\s*(?:(?:继续|接着)\\s*(?:搭建|往下做|做?下一步)|(?:搭建|做)下一步)${TAIL}$`
);
const ENGLISH =
  /(?:^|[,.;!\n]\s*)(?:(?:ok(?:ay)?|please|then|and|now|let's)[,\s]+)*(?:(?:continue|keep|go on)\s+building|(?:build|do|start)\s+the\s+next\s+step|next\s+step)(?:\s+please)?[\s.!]*$/i;
const ENGLISH_ALONE = /^(?:(?:ok(?:ay)?|please|now)[,\s]+)*(?:continue|keep going|go on|next)[\s.!]*$/i;

/** Words that only say that what is there is fine, which nobody has to be told. */
const FINE =
  /^(?:(?:好的?|行|嗯+|可以了?|没问题|没有?什么?问题|不错|很好|挺好的?|不用改?|不|要不|是的|对|就这样|我(?:觉得|看|想)|ok(?:ay)?|good|great|nice)[\s，,。.;；!！]*)+$/i;

const DIGITS = '一二三四五六七八九';
/** A number as a creator writes it, up to 99. */
const numberOf = text => {
  if (/^\d+$/.test(text)) return Number(text);
  const [tens, ones] = text.includes('十') ? text.split('十') : ['', text];
  const digit = char => DIGITS.indexOf(char) + 1;
  return (text.includes('十') ? (tens ? digit(tens) : 1) * 10 : 0) + (ones ? digit(ones) : 0);
};

const trimmed = text => text.replace(/^[\s，,。.;；：:!！、]+|[\s，,。.;；:：、]+$/g, '');

/** The step of `steps` whose title `words` open with, on its own or before a mark, and what they say after it. */
function titledIn(steps, words) {
  const text = words.replace(/^[「《“"\s]+/, '');
  for (const [at, { title }] of steps.entries()) {
    const rest = text.startsWith(title) && text.slice(title.length).replace(/^[」》”"]/, '');
    if (rest === '' || (rest && /^[\s，,。.;；：:!！]/.test(rest))) return { at, rest: trimmed(rest) };
  }
  return { at: -1, rest: words };
}

/**
 * What `prompt` says when it asks for a step of the roadmap, as「继续搭建」or「敌人太快，做下一步」does: `words`, what
 * the creator says besides, '' for none; and of a step they name (「继续搭建第 2 步：潮汐」, as the button of the roadmap
 * writes it), its `number` and its `title`. Null for any other request.
 */
export function stepRequest(prompt) {
  const text = String(prompt ?? '').trim();
  const found = (words, more = {}) => ({ words: FINE.test(trimmed(words)) ? '' : trimmed(words), ...more });
  /** Whether the clause `match` stands in asks something. */
  const asks = match =>
    /^[^，,。.;；!！\n]*(?:[?？]|[吗呢么]\s*(?:$|[，,。.;；!！\n]))/.test(text.slice(match[0].length));
  const named = FIRST_NAMED.exec(text);
  if (named && (named[2] !== undefined || !asks(named))) {
    return found(text.slice(named[0].length), { number: numberOf(named[1]), title: (named[2] ?? '').trim() });
  }
  const first = FIRST.exec(text);
  if (first && !asks(first)) return found(text.slice(first[0].length).replace(/^\s*的?时候/, ''));
  const body = text.replace(/[\s，,。.;；!！]+$/, '');
  const cut = Math.max(...[...'，,。.;；!！?？\n'].map(mark => body.lastIndexOf(mark))) + 1;
  const clause = body.slice(cut).trim();
  if (clause && LAST.test(clause)) return found(body.slice(0, cut));
  const spaced = /^(.*\S)\s+(\S+)$/s.exec(clause);
  if (spaced && LAST.test(spaced[2]) && !AGAINST.test(spaced[1])) return found(body.slice(0, cut) + spaced[1]);
  const end = AT_END.exec(clause);
  if (end && !AGAINST.test(end[1])) return found(body.slice(0, cut) + end[1]);
  if (ENGLISH_ALONE.test(text)) return found('');
  const english = ENGLISH.exec(text);
  return english &&
    !/\b(?:don't|do not|not|before|never)\b[^,.;!\n]*$/i.test(text.slice(0, english.index + english[0].length))
    ? found(text.slice(0, english.index))
    : null;
}

/** Whether the creator asks for the next step of the game's plan in words. */
export const nextStepRequest = prompt => stepRequest(prompt) !== null;

/** The creator's own words in a request for a step; all of it when the request is another. */
export const stepWords = prompt => stepRequest(prompt)?.words ?? String(prompt ?? '').trim();

/**
 * Whether the creator asks for the whole game anew, as in「重新生成这个游戏」or「重做一遍，节奏快一点」: `{ extra }`, what
 * they add, or null. A request to redo a part, as in「重新生成主角的图片」, is an edit, and so is one that goes on to
 * say not to build on yet: they speak of the step they just played.
 */
export function regenerateRequest(prompt) {
  const text = String(prompt ?? '').trim();
  const chinese =
    /^(?:请|帮我|麻烦你?)?\s*(?:(?:把|将)\s*)?(?:这个|整个|这款)?(?:游戏|作品)?\s*(?:重新生成|重新制作|重新做|重做|重写|重新写|重新编写|推倒重来|从头(?:再)?(?:做|写|生成|开始|来过?))\s*(?:一[遍下次个版])?\s*(?:这个|整个|这款)?(?:游戏|作品)?\s*(?:吧|一下)?\s*(?:$|[，,。.!！;；:：\n]\s*([\s\S]*)$)/.exec(
      text
    );
  const english =
    /^(?:please\s+)?(?:regenerate|rebuild|remake|start over)(?:\s+(?:the|this)\s+game)?\s*(?:$|[,.;:!\n]\s*([\s\S]*)$)/i.exec(
      text
    );
  const found = chinese || english;
  if (!found || /(?:别|不要|不用|先不|暂不|暂时不|不急着?)\s*(?:继续|接着|往下|做?下一步)/.test(text)) return null;
  return { extra: String(found[1] || '').trim() };
}

/**
 * Whether a request of the director's desk makes the game anew (`regenerateRequest`): only when nothing is marked on
 * the stage, picked on it or attached, which make it an edit of what they point at, and it asks for no step of the
 * roadmap, as「重做一下，第一关太难，继续搭建」does.
 */
export function regenerationOf({ prompt, marks = null, selectedEntity = null, attachments = [], milestone = null }) {
  if (Number.isInteger(milestone) || nextStepRequest(prompt)) return null;
  if (marks || selectedEntity || (Array.isArray(attachments) && attachments.length)) return null;
  return regenerateRequest(prompt);
}

/**
 * What a request of the desk comes to on the roadmap of `plan`: `{ milestone, words }`, the index of the step to build
 * and what the creator says with it; `{ prompt }`, an edit of the game with these words, when the step they speak of is
 * built; `{ answer }`, what to tell the creator when there is nothing to do; or `{}` for a request that asks for no
 * step, or a game without a roadmap. `milestone` is the index the button of a step sent, with the step's title in
 * `prompt` and what stood in the desk's field in `words`: the roadmap may have been changed in another window since, and
 * the step is known by its title. `more` tells that something is marked, picked or attached, which says as much as words.
 */
export function stepAsked(plan, { prompt, milestone = null, words = '', more = false }) {
  const steps = titledPlan(plan)?.milestones ?? [];
  const pressed = Number.isInteger(milestone);
  // A title is one line, whatever an earlier Wing let into it.
  const request = stepRequest(pressed ? String(prompt ?? '').replace(/\s+/g, ' ') : prompt);
  if (!steps.length || (!pressed && !request)) return {};
  const wanted = titleText(request?.title);
  // They may name it by its title alone:「继续搭建图鉴和收尾」.
  const opened = !pressed && !request.number ? titledIn(steps, request.words) : null;
  const titled = opened?.at ?? (wanted ? steps.findIndex(step => step.title === wanted) : -1);
  // After the number of a step stands its title, or, in the creator's own hand, what they say of it.
  const said = [
    !pressed && titled < 0 ? request.title : '',
    opened?.rest ?? (request ? request.words : String(prompt ?? '').trim()),
    String(words ?? '').trim()
  ]
    .filter(Boolean)
    .join('\n');
  const next = steps.findIndex(step => !step.done);
  const name = at => `第 ${at + 1} 步「${steps[at].title}」`;
  const then =
    next < 0 ? '路线图上的步骤都搭完了。想加内容，在路线图里加一步' : `下一步是${name(next)}，点「搭建这一步」就开始`;
  const untouched = '所以这次没有动游戏';
  if (pressed && wanted && titled < 0) {
    return { answer: `路线图已经改过，「${wanted}」不在上面了，${untouched}。${then}。` };
  }
  const at = titled >= 0 ? titled : pressed ? milestone : request.number ? request.number - 1 : next;
  if (at >= 0 && !steps[at]) {
    return { answer: `路线图一共 ${steps.length} 步，没有第 ${at + 1} 步，${untouched}。${then}。` };
  }
  if (at < 0 || steps[at].done) {
    if (said || more) return { prompt: said || String(prompt) };
    return { answer: `${at < 0 ? '' : `${name(at)}已经做好了。`}${then}，或者直接说要改什么。` };
  }
  if (!pressed && at !== next) {
    return {
      answer: `按路线图，${then}；${name(at)}排在它后面，${untouched}。想先做${name(at)}，在路线图里把它挪到前面。`
    };
  }
  return { milestone: at, words: said };
}
