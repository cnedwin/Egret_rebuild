// SPDX-License-Identifier: Apache-2.0
/**
 * What the creator is told of what the AI did: which AI wrote the game and why an earlier one did not, what Wing saw
 * when it played the game, and the plan's steps.
 */
import { withoutResume } from './agent-environment.mjs';
import { balanceLine, testsLine } from './game-tests.mjs';
import { readinessLine } from './commercial-readiness.mjs';
import { reviewLine } from './game-review.mjs';
import { consistencyLine } from './game-quality.mjs';
import { heroesLine } from './model-heroes.mjs';
import { feelIsThin } from './playtest.mjs';
import { uiPart } from './ui-design.mjs';
import { readStudioPlan } from './game-studio.mjs';
import { readCard, titledPlan, unstopped } from './step-cards.mjs';

/** How the creator is told who writes in the studio: a local agent by its name, a model by its provider. */
export function writerName(cli) {
  return cli.kind === 'model' ? cli.name : '本机 ' + cli.name;
}

/** What the creator is told when a later AI wrote what an earlier one could not; empty otherwise. */
export function fallbackNotice(written) {
  // An agent left out because it said a while ago that it is not logged in is not reported again.
  const tried = (written.attempts || []).filter(attempt => attempt.ran || !attempt.signedOut);
  if (!written.parsed || !tried.length) return '';
  const reasons = tried
    .map(attempt => `${attempt.name}：${withoutResume(attempt.detail).replace(/。$/, '')}`)
    .join('；');
  const remembered = tried.some(attempt => attempt.ran && attempt.signedOut)
    ? '接下来半小时，Wing 会先用其他 AI，不再每次先试没有登录的那个；登录后在「AI 模型中心」保存一次设置，就会立即再用它。'
    : '';
  return `ℹ️ ${reasons}。这次由${written.engineUsed}编写。${remembered}`;
}

/** What Wing saw when it played a changed game, as a line of the reply; empty when it did not play it. */
export function playtestLine(playtests = []) {
  if (!playtests.length) return '';
  const played = playtests.filter(round => !round.skipped);
  if (played.length && playtests.at(-1).skipped) return `- **试玩**：当前版本待复测（${playtests.at(-1).skipped}）`;
  if (!played.length) return `- **试玩**：跳过（${playtests[0].skipped}）`;
  const last = played.at(-1);
  const shown = played.filter(round => !round.checkOnly).length;
  const seen = last.bootError
    ? `游戏没有启动（${last.bootError}）`
    : last.errors?.length
      ? `页面报错 ${last.errors.length} 条，第一条是「${String(last.errors[0]).slice(0, 100)}」`
      : '没有发现报错';
  const after = last.checkOnly
    ? 'AI 看过截图后又改了一次，Wing 再试玩了改后的版本：'
    : last.fixed
      ? '；AI 看过截图后又改了一次，改后的版本没有再试玩'
      : last.takenBack
        ? '；AI 看过截图后去改，没有改成，已放回修改前的样子'
        : '';
  const line = last.checkOnly
    ? `- **试玩**：Wing 在浏览器里试玩并截图 ${shown} 轮，${after}${seen}`
    : `- **试玩**：Wing 在浏览器里试玩并截图 ${shown} 轮，最后一轮${seen}${after}`;
  return [line, selfPlayLine(last), feelLine(last), artLine(last), journeyLine(last)].filter(Boolean).join('\n');
}

/**
 * How the game answered its player while it played itself, as the creator reads it: feedback effects and sounds a
 * minute and how much of the screen moved, marked when that is little; empty without a self-play.
 */
export function feelLine(playtest) {
  const feel = playtest?.autoplay?.feel;
  if (!feel) return '';
  const moved =
    typeof feel.moved === 'number'
      ? `半秒内画面有 ${Math.round(feel.moved * 1000) / 10}% 在动`
      : '画面变化未测（自动试玩已经结束）';
  return `- **手感**：自动试玩时每分钟 ${feel.perMinute.feedback} 次动效、${feel.perMinute.sounds} 个音效，${moved}${
    feelIsThin(feel) ? '（偏少，已告诉 AI）' : ''
  }`;
}

/**
 * What a player's walk through the game found, as the creator reads it: the screens and those with errors, whether
 * Escape pauses, words left in Chinese once the game is in English, and Continue after a save. Empty without a walk.
 */
export function journeyLine(playtest) {
  const journey = playtest?.journey;
  if (!journey || journey.skipped) return '';
  const screens = journey.screens || [];
  const failing = screens.filter(screen => screen.errors?.length).length;
  const parts = [
    screens.length ? `走过 ${screens.length} 个画面${failing ? `（${failing} 个打开时报错）` : ''}` : '',
    journey.pause?.tried
      ? journey.pause.opened
        ? journey.pause.held
          ? 'Esc 能暂停'
          : '暂停时游戏没有停下'
        : 'Esc 不能暂停'
      : '',
    journey.language?.to === 'en'
      ? journey.language.left?.length
        ? `切到英文后还有 ${journey.language.left.length} 处中文`
        : '切到英文后没有残留中文'
      : '',
    journey.front?.slots?.length
      ? journey.front.items?.includes('继续') || journey.front.items?.includes('Continue')
        ? '有存档时标题页能“继续”'
        : '有存档但标题页没有“继续”'
      : '自动试玩没有存档',
    screens.some(screen => screen.reach)
      ? (() => {
          const silent = screens.filter(screen => screen.reach && !screen.reach.controls).length;
          const reached = screens.reduce((sum, screen) => sum + (screen.reach?.controls ?? 0), 0);
          return `读屏软件能按到 ${reached} 个控件${silent ? `（${silent} 个画面一个也按不到）` : ''}`;
        })()
      : '',
    screens.some(screen => screen.ui)
      ? uiPart(screens.map(screen => ({ scene: screen.id, findings: screen.ui ?? [] })))
      : '',
    journey.phone?.fps !== null && journey.phone?.fps !== undefined
      ? `手机尺寸已截图，处理器慢 ${journey.phone.slowdown} 倍时每秒 ${journey.phone.fps} 帧${journey.phone.fps < 30 ? '（会卡顿）' : ''}`
      : ''
  ].filter(Boolean);
  return parts.length ? `- **全流程**：${parts.join('，')}` : '';
}

/**
 * Which of the art slots a playtest saw shows its picture or model, and which still shows a plain stand-in; empty
 * when it saw none.
 */
export function artLine(playtest) {
  const art = playtest?.art;
  if (!art?.shown) return '';
  const left = art.standIns || [];
  return left.length
    ? `- **美术**：试玩中出现的 ${art.shown} 个美术槽位里，${left.length} 个还是占位方块（${left.slice(0, 5).join('、')}${left.length > 5 ? ' 等' : ''}）`
    : `- **美术**：试玩中出现的 ${art.shown} 个美术槽位都显示了图片或模型`;
}

/**
 * What the last playtest saw while the game played itself (`wing.autoplay`): whether it reached an end, and each
 * system of the plan with a check, as seen at work or not. Empty when the game was not let play itself.
 */
export function selfPlayLine(playtest) {
  const autoplay = playtest?.autoplay;
  if (!autoplay) return '';
  const end = autoplay.bootError ? '没有启动' : autoplay.ended ? '打到了结局' : `${autoplay.seconds} 秒内没有打到结局`;
  const systems = (playtest.systems || [])
    .map(system =>
      system.later
        ? `⏳ ${system.name}`
        : `${system.ok ? '✅' : '❌'} ${system.name}${system.ok ? '' : `（${system.saw}）`}`
    )
    .join('  ');
  return [
    `- **自动试玩**：游戏自己玩了约 ${autoplay.seconds} 秒，${end}${autoplay.errors?.length ? `，页面报错 ${autoplay.errors.length} 条` : ''}`,
    systems ? `- **系统检查**：${systems}` : ''
  ]
    .filter(Boolean)
    .join('\n');
}

const PHASE_NAMES = { plan: '规划', build: '搭建', fix: '修改', review: '评审' };

/**
 * What the reply says the agent worked with, phase by phase, as the agent's own records say (`worked`, from
 * `workedSummary`): `规划 gpt-6.2-astra · xhigh · 搭建 … (6 轮)`. Empty when nothing was recorded. The creator had no way
 * to tell that every game was written by an older model at the lowest effort.
 */
export function workedLine(worked = []) {
  if (!worked.length) return '';
  const parts = worked.map(
    entry =>
      `${PHASE_NAMES[entry.phase] || entry.phase} ${entry.model || '默认模型'} · ${entry.effort || '默认强度'}${
        entry.turns > 1 ? `（${entry.turns} 轮）` : ''
      }${entry.receipt === 'requested' ? '（请求值，实际未确认）' : entry.receipt === 'model-only' ? '（强度未确认）' : ''}`
  );
  return `- **模型与思考强度**：${parts.join('；')}`;
}

/**
 * What the reply says of a game an agent wrote in its folder: its `modules` and the pictures it drew, or that its code
 * draws every picture. A game drawn in code had been told its art was in `assets/`.
 */
export function studioProjectLine(modules, slots = []) {
  const drawn = slots.filter(slot => ['sprite2d', 'spine2d'].includes(slot.kind) && (slot.url || slot.file)).length;
  return `- **工程**：AI 在自己的工作区里写成 ${modules} 个模块，${
    drawn ? `画了 ${drawn} 张图，在 \`assets/\` 里，登记为可替换的槽位` : '画面全部由代码绘制，没有图片素材'
  }`;
}

/**
 * What the game's design document holds, from `designSummary`, and that the steps still to come of its plan (`record`)
 * are built to it; empty when the game has none.
 */
export function designLine(design, record = null) {
  if (!design) return '';
  return `- **设计文档**：\`design.md\` 写了 ${design.sections} 节，美术 ${design.art} 项、声音 ${design.sounds} 项、验收 ${design.checks} 条${
    nextMilestone(record) >= 0 ? '，之后每一步都按它来做' : ''
  }`;
}

/** At most how many model slots of a new 3D game the cloud 3D service makes at once (`fillModelSlots`). */
export const MODELS_MADE_AT_ONCE = 8;

/** At most how many lines of a game's characters the voice service says at once (`fillVoiceSlots`). */
export const VOICE_LINES_AT_ONCE = 40;

/** Whether a slot is a character's line with words to say and no voice yet. */
export function waitsForVoice(slot) {
  return slot?.kind === 'audio_voice' && Boolean(String(slot.line ?? '').trim()) && !slot.url && !slot.file;
}

/**
 * What the reply says of a game's lines that have no voice yet: that `service` (`elevenlabs` or `minimax`) speaks
 * them next, or that they are shown as text until the creator sets one up. Empty when there are none.
 */
export function voiceLinesLine(slots = [], service = null) {
  const waiting = slots.filter(waitsForVoice).length;
  if (!waiting) return '';
  return service
    ? `- **配音**：${waiting} 句台词，接下来用 ${service === 'elevenlabs' ? 'ElevenLabs' : 'MiniMax'} 配音${
        waiting > VOICE_LINES_AT_ONCE ? `（先配前 ${VOICE_LINES_AT_ONCE} 句）` : ''
      }`
    : `- **配音**：${waiting} 句台词还没有声音，游戏里以文字显示；在「AI 模型中心」配置 ElevenLabs 或 MiniMax 后，可以为它们配音`;
}

/** Whether a slot is a 3D model slot that has no model yet: neither one made for it nor one given by its address. */
export function waitsForModel(slot) {
  return slot?.kind === 'model3d' && !slot.glbUrl && !/\.(?:glb|gltf)(?:$|\?)/i.test(String(slot.url || ''));
}

/**
 * Words of a model slot's name that say it is a figure: a person, an animal or a creature. An English word stands
 * apart from letters around it, so that `torch` is no orc and `shelf` no elf.
 */
const FIGURE_WORDS = [
  /人|兵|将|帅|卒|侠|骑|弓手|法师|术士|刺客|僧|武士|勇士|英雄|角色|兽|怪|妖|魔|鬼|精灵|龙|狼|虎|豹|熊|狐|马|牛|羊|猪|狗|犬|猫|鸟|鹰|蛇|蛛/,
  /(?<![a-z])(?:knight|soldier|warrior|hero|character|creature|monster|beast|dragon|wolf|wolves|tiger|bear|fox|horse|dog|cat|bird|eagle|archer|mage|wizard|witch|villager|person|people|king|queen|princess|prince|goblin|orc|elf|elves|zombie|skeleton|robot|ninja|samurai|pirate|guard|infantry|cavalry|army|armies|troop|enemy|enemies|player|npc|unit)(?:e?s)?(?![a-z])/i
];

/**
 * Whether the model of a slot is rigged and given moves once it is made: a slot the game declares a figure
 * (`"rig": true`), or one whose name or label says it is a person, an animal or a creature, unless it is declared
 * `"rig": false`. The service checks the model before it rigs anything, so a name read wrongly costs a check alone.
 */
export function wantsRig(slot) {
  if (slot?.kind !== 'model3d' || slot.rig === false) return false;
  // `enemyArcher` is the words `enemy` and `Archer`.
  const name = `${slot.id || ''} ${slot.label || ''}`.replace(/([a-z])([A-Z])/g, '$1 $2');
  return slot.rig === true || FIGURE_WORDS.some(words => words.test(name));
}

/** The names the reply gives the cloud 3D services, and their command-line tools. */
const MODEL_SERVICES = {
  tripo: 'Tripo',
  meshy: 'Meshy',
  hunyuan3d: '腾讯混元 3D',
  rodin: 'Rodin',
  'tripo-cli': 'Tripo CLI',
  'meshy-cli': 'Meshy CLI'
};

/** The slots of `waiting` by the names the art panel shows, as many as Wing makes at once. */
function slotNames(waiting) {
  const names = waiting.slice(0, MODELS_MADE_AT_ONCE).map(slot => {
    const name = String(slot.label || slot.id)
      .replace(/\s+/g, ' ')
      .trim();
    return `「${name.length > 24 ? name.slice(0, 24) + '…' : name}」`;
  });
  return names.join('') + (waiting.length > names.length ? '等' : '');
}

/**
 * What the reply says of a 3D game's model slots that have no model yet: which of them `service` (`tripo`, `meshy`,
 * `hunyuan3d` or `rodin`) could make, that it waits for the creator's click in the art panel, and that Tripo and Meshy
 * rig the figures among them with the moves of `wing.act`. With `automatic`, as the creator may choose in AI Center,
 * the service makes them next. Without a service they stay as the code built them. Empty when every slot has its model.
 */
export function modelSlotsLine(slots = [], service = null, { automatic = false } = {}) {
  const waiting = slots.filter(waitsForModel);
  if (!waiting.length) return '';
  const figures = waiting.filter(wantsRig).length;
  const name = MODEL_SERVICES[service] || service;
  // A command-line tool spends the creator's own credits a slot at a time, when they ask in the art panel.
  if (/-cli$/.test(String(service)))
    return `- **3D 模型**：${waiting.length} 个模型槽位现在是 AI 在代码里建的模型；已选 ${name}，为免自动扣点不会自动去做：在美术面板逐个点「生成 3D 模型」，它会照游戏里这个模型的正面和背面来做`;
  if (service && !automatic)
    return `- **3D 模型**：${waiting.length} 个模型槽位现在是 AI 在代码里建的模型：${slotNames(waiting)}。已配置 ${name}，为免自动扣点、换掉这些模型，不会自动去做：在美术面板逐个点「生成 3D 模型」，它会按描述生成${
      figures && ['tripo', 'meshy'].includes(service)
        ? `；其中 ${figures} 个是人物或动物，${name} 能绑骨骼的会再配上动作`
        : ''
    }`;
  return service
    ? `- **3D 模型**：${waiting.length} 个模型槽位，接下来用 ${name} 按描述生成其中最多 ${MODELS_MADE_AT_ONCE} 个，先做同一类东西共用的槽位${
        figures && ['tripo', 'meshy'].includes(service)
          ? `；其中 ${figures} 个是人物或动物，${name} 能绑骨骼的会再配上待机、行走、攻击、受击、倒下的动作`
          : ''
      }`
    : `- **3D 模型**：${waiting.length} 个模型槽位由游戏代码建模，可继续在导播台精修；在「AI 模型中心」选用 Tripo、Meshy、腾讯混元 3D 或 Rodin 后，可以按 AI 写的描述生成模型${
        figures ? '，用 Tripo 或 Meshy 时人物和动物还能绑上骨骼、配上动作' : ''
      }`;
}

/**
 * What the progress says once a 3D game is built or changed, when a cloud 3D service is set up and waits to be asked:
 * which slots it could make, where the creator asks for each, and where they let Wing do it unasked. Empty when no
 * slot waits.
 */
export function cloudModelsNote(service, waiting = []) {
  if (!waiting.length) return '';
  const name = MODEL_SERVICES[service] || service;
  return `🧊 可以用 ${name} 做 ${waiting.length} 个模型槽位：${slotNames(waiting)}。为免自动扣点、换掉代码里建的模型，Wing 不会自己去做：在美术面板逐个点「生成 3D 模型」；想让 Wing 自动做，可在「AI 模型中心」的 3D 服务下打开「自动生成 3D 模型」`;
}

/** What the progress says of a model made for a slot: the moves it was given, or why it stays still. */
export function modelMadeLine(label, model) {
  if (model?.clips?.length)
    return `🦴「${label}」的模型绑好了骨骼，带 ${model.clips.length} 段动作：${model.clips.join('、')}`;
  if (model?.rig) return `🦴「${label}」的模型绑好了骨骼，但文件里没有动作`;
  if (model?.rigProblem) return `🧊「${label}」的模型做好了，没有绑上骨骼（${model.rigProblem}），用的是静态模型`;
  return `🧊「${label}」的模型做好了`;
}

/**
 * The circled numbers of milestones, as the reply lists them: as many as a plan holds. A plan of eight steps had its
 * last three listed as 6., 7. and 8.
 */
const STEP_MARKS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];

/**
 * What a project keeps of its plan (`plan.json`): the kind, the scale, how long it lasts, the systems, what was decided
 * for the creator and what may come later, and each milestone with its card, its systems and whether it is built. What
 * the plan does not say is not there. `built(index, milestone)` says whether a milestone is built, and
 * `failed(index)` why a milestone this build tried was not.
 */
function planRecordOf(plan, built, failed = () => '') {
  if (!plan) return null;
  return {
    kind: plan.kind,
    scale: plan.scale,
    ...(plan.minutes ? { minutes: plan.minutes } : {}),
    systems: plan.systems,
    ...(plan.decided?.length ? { decided: plan.decided } : {}),
    ...(plan.later?.length ? { later: plan.later } : {}),
    milestones: plan.milestones.map((milestone, index) => {
      const done = Boolean(built(index, milestone));
      const why = done ? '' : failed(index);
      return {
        title: milestone.title,
        build: milestone.build,
        systems: milestone.systems,
        ...readCard(milestone),
        done,
        ...(why ? { failed: why } : {})
      };
    })
  };
}

/**
 * What a project keeps of the plan of a game an agent wrote in its folder, with the milestones it built and why each
 * it tried and did not finish was not.
 */
export function planRecord(studio) {
  return planRecordOf(
    studio?.plan,
    index => studio.milestones?.[index]?.done,
    index => {
      const tried = studio.milestones?.[index];
      return tried && !tried.done ? String(tried.error || '没有完成').slice(0, 120) : '';
    }
  );
}

/**
 * The game's plan after an edit: `plan.json` as the game now has it, which the edit may have changed, with the
 * milestones built before still built and `builtTitle`, the milestone this edit built, built too. The steps the creator
 * put off (`aside`) are still there to be put back, and those they added (`added`) still known. Null without a plan.
 */
export function refreshedPlan(dir, record, builtTitle = '') {
  const previous = titledPlan(record);
  const done = new Set((previous?.milestones || []).filter(milestone => milestone.done).map(({ title }) => title));
  if (builtTitle) done.add(builtTitle);
  const read = readStudioPlan(dir);
  if (read) {
    const aside = (previous?.aside || []).filter(entry => !read.milestones.some(one => one.title === entry.title));
    return {
      ...planRecordOf(read, (index, milestone) => done.has(milestone.title)),
      ...(aside.length ? { aside } : {}),
      ...(previous?.added?.length ? { added: previous.added } : {})
    };
  }
  if (!previous) return null;
  return {
    ...previous,
    milestones: previous.milestones.map(milestone => ({ ...milestone, done: done.has(milestone.title) }))
  };
}

/** The index of the first milestone of a project's plan not yet built; -1 when there is none. */
export function nextMilestone(plan) {
  return (plan?.milestones || []).findIndex(milestone => !milestone.done);
}

/** How many of a plan's decisions, and of its ideas for later, a reply names: the roadmap holds them all. */
const MOST_TOLD = 6;

/**
 * What the reply to a new game says was decided for its creator, and what was left out of it on purpose: they find out
 * here rather than by playing. Empty for a plan that says neither.
 */
export function decidedLines(record) {
  const told = (all, said, between) =>
    all.slice(0, MOST_TOLD).map(said).join(between) +
    (all.length > MOST_TOLD ? `${between}还有 ${all.length - MOST_TOLD} 件在路线图里` : '');
  const decided = record?.decided || [];
  const later = record?.later || [];
  return [
    decided.length
      ? `- **替你定的**：${told(
          decided,
          ({ what, instead }) => `${unstopped(what)}${instead ? `（也可以：${unstopped(instead)}）` : ''}`,
          '；'
        )}。想换哪样，说一句就行`
      : '',
    later.length ? `- **这次先没做的**：${told(later, unstopped, '、')}。想要哪样，说一句就加` : ''
  ].filter(Boolean);
}

/** What Wing saw of a milestone's work, for its record (`writeStepRecord`): the lines the creator is told. */
export function stepChecks(outcome) {
  return [
    testsLine(outcome?.tests),
    balanceLine(outcome?.tests),
    playtestLine(outcome?.playtests),
    reviewLine(outcome?.review)
  ].filter(Boolean);
}

/** What a picture the creator gave to go by is, as a reply names it, by its name in the design folder without its number. */
const GIVEN_AS = {
  style: '画风参考图',
  subject: '角色或东西的参考图',
  layout: '玩法和布局的参考图',
  reference: '参考图',
  mood: '选来定感觉的画面'
};

/**
 * What became of the pictures a creator gave (`picturesInArt`) in a game with these `slots`, where they would not
 * know: a picture that was only to be gone by would block an export, or one they wanted in the game
 * is not there as they gave it. Of those that Wing put in itself (`byWing`), it says where.
 */
export function artLines(art, slots = []) {
  if (!art) return [];
  const { placed, missing, copied, byWing = false } = art;
  const slotName = slot => `「${slot.label || slot.id}」`;
  const bare = file =>
    `/${String(file ?? '')
      .replace(/[?#].*$/, '')
      .replace(/\.\w+$/, '')}`;
  const where = file => {
    const slot = slots.find(slot => bare(slot.url ?? slot.file).endsWith(bare(file)));
    return slot ? slotName(slot) : '游戏的图片';
  };
  const which = ({ number }) => (number ? `第 ${number} 张` : '');
  const told = (pictures, one) => pictures.slice(0, 3).map(one).join('，');
  const lost = !byWing
    ? '没有原样出现在游戏里，可能改过大小，也可能还没用上。试玩时看一眼，没有就说一声要放在哪'
    : slots.some(slot => slot.kind === 'sprite2d')
      ? '还没有用上。在「美术与音效」里挑一个位置，点「本地上传」放进去'
      : '还没有用上：这款游戏的画面都由代码画出来，没有放图片的位置';
  return [
    byWing && placed.length
      ? `- **要放进游戏的图**：${told(placed, picture => `${which(picture)}放在${slotName(picture.into)}里`)}。放错了地方，在「美术与音效」里换`
      : '',
    missing.length ? `- **要放进游戏的图**：${missing.map(which).join('、')}${lost}` : '',
    copied.length
      ? `- **参考图进了游戏**：你给的${told(
          copied,
          picture => `${which(picture)}${GIVEN_AS[picture.name.replace(/-\d+$/, '')]}原样用在${where(picture.art)}里`
        )}。请替换或移除副本，再保存版本或导出。要保留原图，请在「美术与音效」里手动上传它`
      : ''
  ].filter(Boolean);
}

/**
 * What the creator is told when a model that reads only words wrote from pictures of theirs; `again` is what to do for
 * them to be looked at.
 */
export const blindLine = again =>
  `- **你附的图**：这次用的模型看不了图，是只按文字做的。要照着图做，在「AI 模型中心」换一个能看图的模型，或连上 Claude Code、Codex，再${again}`;

/** How large a game is to be and the systems it is made of, as its plan says; empty lines without a plan. */
export function planFacts(record) {
  if (!record) return [];
  return [
    record.scale ? `- **规模**：${record.scale}` : '',
    record.systems?.length ? `- **系统**：${record.systems.map(system => system.name).join('、')}` : ''
  ].filter(Boolean);
}

/**
 * What the creator is asked to try of the milestone just built (`just`, its title), or, of a game made in one go, of
 * the first that says so: the one that would lose the player first. Empty when none does.
 */
export function trialLine(record, just = '') {
  const built = (record?.milestones || []).filter(milestone => milestone.done);
  const { trial } = (just ? built.find(milestone => milestone.title === just) : built.find(one => one.trial)) || {};
  return trial ? `- **请你先试这一下**：${unstopped(trial)}` : '';
}

/**
 * What the reply says of a game's plan: how to take the milestone just built back when the change can be undone in one
 * go (`undo`), each milestone as built, not finished (with why) or still to come, and the next one to ask for. Empty
 * for a game without a plan.
 */
export function planLines(record, { undo = false } = {}) {
  if (!record) return [];
  const mark = index => STEP_MARKS[index] || `${index + 1}.`;
  const steps = record.milestones.map(
    (milestone, index) => `${mark(index)}${milestone.title} ${milestone.done ? '✅' : milestone.failed ? '❌' : '⏭'}`
  );
  const failed = record.milestones
    .map((milestone, index) =>
      milestone.failed && !milestone.done ? `${mark(index)}${milestone.title}（${milestone.failed}）` : ''
    )
    .filter(Boolean);
  const next = record.milestones[nextMilestone(record)];
  return [
    undo
      ? '- **不满意这一步**：在「手感与配表」最下面点「撤销上次 AI 修改」，画面、数据和路线图一起退回去。之后又改过别的就不能这样撤销了，改用同一处的「版本历史」回到上一版'
      : '',
    `- **搭建步骤**：${steps.join('  ')}`,
    failed.length ? `- **没有完成的步骤**：${failed.join('；')}。之后可以单独再搭建` : '',
    next
      ? `- **下一步**：「${next.title}」。点「搭建这一步」，或直接说「继续搭建」，哪里不对也一起说${undo ? '' : '；游戏每一步都能玩，不满意可以回滚'}`
      : ''
  ].filter(Boolean);
}

/** Lines of a card as the creator reads them in a sentence, cut short with a mark of it. */
function quotedLines(lines) {
  const text = lines.map(unstopped).join('；');
  return `“${text.length > 120 ? `${text.slice(0, 120)}…` : text}”`;
}

/**
 * What the creator is told of the plan once milestones were built (`kept`, from `holdPlan`): that a builder wrote itself
 * how to tell that its milestone is done, which the plan had left out; the later cards it put right, with how the first
 * two whose conditions changed read before and now; then what it wanted changed that Wing did not take. The one who builds had been able to make a milestone easier to pass without a word; and a card written
 * with one field more had been told as steps put in another order. What it broke of the file, or of what is built,
 * changed nothing and asks nothing of the creator: only the agent hears of that.
 */
export function keptLines(kept) {
  const cards = kept?.cards || [];
  const putBack = kept?.putBack || [];
  const refused = kept?.refused;
  const own = kept?.own || [];
  return [
    own.length
      ? `- **怎样才算好**：计划里没写${own.map(title => `「${title}」`).join('')}的，是 AI 动手前自己定的，路线图里能看`
      : '',
    cards.length
      ? [
          `- **后面的步骤**：照现在的游戏改了${cards.map(card => `「${card.title}」`).join('')}的说明，路线图里能看`,
          ...cards
            .filter(card => card.was.length)
            .slice(0, 2)
            .map(({ title, was, now }) =>
              now.length
                ? `「${title}」怎样才算好，把${quotedLines(was)}改成了${quotedLines(now)}`
                : `「${title}」怎样才算好，去掉了${quotedLines(was)}`
            )
        ].join('。')
      : '',
    putBack.includes('pass')
      ? `- **怎样才算好**：AI 想${
          refused?.was.length
            ? `把「${refused.title}」的${quotedLines(refused.was)}${refused.now.length ? `改成${quotedLines(refused.now)}` : '去掉'}`
            : '改掉这一步的说法'
        }，Wing 没有收，仍按原来的查`
      : '',
    putBack.includes('steps') ? '- **计划**：AI 想改步骤的次序或数目，Wing 没有收。要增减步骤，在路线图里改' : '',
    putBack.includes('size') ? '- **计划**：AI 想改这款游戏的规模或时长，Wing 没有收' : '',
    putBack.includes('agreement') ? '- **计划**：AI 想改游戏类型、开工约定或系统检查，Wing 已保留原计划' : ''
  ].filter(Boolean);
}

/**
 * What was left unchecked of a game or a milestone for the way it was written: by a model reached by its API
 * (`model`), which Wing cannot ask to review a game, or in patches of the modules (`patch`), which are checked as code
 * and not played, and leave the cards of later milestones as they were. With `off`, the creator has an agent that would
 * be, and turned off its working in a folder of its own. '' for an agent that worked in its own folder.
 */
export function uncheckedLine(writing, { off = false } = {}) {
  const more = off ? '在「AI 模型中心」勾上「工作区」才会做' : '在「AI 模型中心」连上 Claude Code 或 Codex 才会做';
  if (writing === 'model') return `- **独立评审**：没有做。当前使用模型 API，${more}`;
  if (writing === 'patch') {
    return `- **没有做的检查**：这一步是用补丁写的，没有试玩，也没有独立评审，后面几步的说明没有跟着改。${more}`;
  }
  return '';
}

/**
 * What the creator is told of an edit an agent made on a copy of the game: what the agent says changed, then what
 * Wing did and saw, which the agent cannot report.
 */
export function studioEditReply(edit) {
  const [said, ...later] = edit.answers || [];
  // An earlier milestone had brought all of this one: the reply says so by its number, and here only what the agent adds
  // and, of the last milestone, what the checks of the whole game came to.
  if (edit.already) {
    const added = String(said ?? '').replace(/^\s*前面已经做好[\s，,。.;；:：]*/, '');
    const checks = [
      ...stepChecks(edit),
      !edit.review && uncheckedLine(edit.unchecked),
      readinessLine(edit.readiness, { complete: edit.complete }),
      edit.lengthNote,
      edit.lazyNote,
      ...keptLines(edit.kept)
    ];
    return [added, checks.filter(Boolean).join('\n')].filter(Boolean).join('\n\n');
  }
  if (edit.unchanged) {
    return `ℹ️ ${edit.engineUsed.replace(/(?<=[\w)])$/, ' ')}看过游戏后没有改动任何文件，所以没有生成新版本。${said ? `它的回复：${said}` : ''}`;
  }
  const engine = !edit.engineChecked
    ? ''
    : edit.engineProblems?.length
      ? `- **引擎检查**：还有 ${edit.engineProblems.length} 处调用与引擎接口不符（见上方）`
      : '- **引擎检查**：按白鹭引擎 7 的类型声明检查通过';
  const words = [said || '已按你的要求修改。', ...later.map(line => `试玩后又改了：${line}`)].join('\n');
  const played = (edit.playtests || []).some(round => !round.skipped);
  const facts = [
    `- **改动**：${edit.engineUsed.replace(/(?<=[\w)])$/, ' ')}在游戏的副本里改了 ${edit.changed.length} 个文件，检查${played ? '和试玩' : ''}之后放回游戏（见下方）`,
    engine,
    testsLine(edit.tests),
    balanceLine(edit.tests),
    readinessLine(edit.readiness, { complete: edit.complete }),
    edit.releaseNote || '',
    // What a milestone changed of the game besides what it was asked for, and of the plan.
    edit.changedContent ? `- **原有内容也变了**：${edit.changedContent}。不想变的，说一句就改回来` : '',
    edit.lengthNote || '',
    edit.lazyNote || '',
    edit.blind ? blindLine('说一遍') : '',
    ...artLines(edit.art, edit.slots),
    ...keptLines(edit.kept),
    heroesLine(edit.heroes),
    reviewLine(edit.review) || uncheckedLine(edit.unchecked),
    consistencyLine(edit.consistency),
    playtestLine(edit.playtests)
  ]
    .filter(Boolean)
    .join('\n');
  return `${words}\n\n${facts}`;
}

/**
 * What of an edit the creator had changed as well while the AI worked (`yours` of `applyStudioEdit`), as the reply says
 * it: the AI's own numbers and pictures for them are not in the game.
 */
export function yoursLine(yours) {
  const named = yours.slice(0, MOST_TOLD).map(name => `「${name}」`);
  const more = yours.length > MOST_TOLD ? `等 ${yours.length} 处` : '';
  return `✋ AI 改动期间你也改过${named.join('')}${more}，按你改的留下了，AI 给它们的改动没有用上。`;
}
