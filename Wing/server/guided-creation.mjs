// SPDX-License-Identifier: Apache-2.0
// Guided creation: a creator settles a new game step by step before it is written. The AI writes a design document,
// then offers art styles, versions of the main character and of the other main characters, ways the core play could
// work and directions for the music. The creator picks one of each, may add words or pictures to any step, and the
// game is then written from what was settled, the chosen pictures and music included.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { creatorChoices } from './agent-orchestrator.mjs';
import { decodePngToRgba } from './atlas-baker.mjs';
import { BRIEF_FILE, DESIGN_DOC_FILE, referenceFiles } from './design-folder.mjs';
import { attachedPictures, briefMarkdown, pastDrafts, remove } from './game-brief.mjs';
import { renderScoreWav } from './score-synth.mjs';

/** The steps of a guided creation, in order. */
export const GUIDED_STEPS = ['doc', 'style', 'hero', 'cast', 'mode', 'music'];

/** The steps whose options a creator picks from, and those whose options are pictures. */
const OPTION_STEPS = ['style', 'hero', 'cast', 'mode', 'music'];
const PICTURE_STEPS = ['style', 'hero', 'cast'];

/** How many options a step asks for, and the fewest an answer may give. */
const OPTION_COUNTS = { style: [5, 3], hero: [3, 2], cast: [3, 2], mode: [5, 2], music: [3, 2] };

/** The steps a step's options depend on: choosing again in one sends its dependents back to be offered anew. */
const DEPENDENTS = {
  doc: OPTION_STEPS,
  style: ['hero', 'cast', 'music'],
  hero: ['cast'],
  cast: [],
  mode: ['music'],
  music: []
};

/** What the creator is told a step's AI is doing. */
const STEP_LABELS = {
  doc: '写游戏设定文档',
  style: '构思 5 种美术风格并画出样图',
  hero: '设计 3 版主角并画出设定图',
  cast: '设计其他主要角色并画出 3 版设定图',
  mode: '构思 3 到 5 种核心玩法',
  music: '构思 3 种音乐风格并谱写试听小样'
};

/** The most reference pictures one request carries. */
const MOST_REFERENCES = 6;

/** A request a guided creation cannot carry out, with the HTTP status and the code the workbench is answered with. */
export class GuidedError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'GuidedError';
    this.status = status;
    this.code = code;
  }
}

const text = (value, most) =>
  String(value ?? '')
    .trim()
    .slice(0, most);

/** An SVG an AI drew, kept only as shapes: no script, event handler, outside link or embedded document. */
export function cleanSvg(svg) {
  const found = /<svg[\s\S]*<\/svg>/i.exec(String(svg ?? ''));
  if (!found) return null;
  return found[0]
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/\s(?:xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '');
}

/** Whether a PNG has a transparent background, read from its corners and the middles of its edges. */
export function hasTransparentEdges(file) {
  if (path.extname(file).toLowerCase() !== '.png') return false;
  try {
    const { width, height, rgba } = decodePngToRgba(fs.readFileSync(file));
    const points = [
      [0, 0],
      [width - 1, 0],
      [0, height - 1],
      [width - 1, height - 1],
      [Math.floor(width / 2), 0],
      [0, Math.floor(height / 2)],
      [width - 1, Math.floor(height / 2)],
      [Math.floor(width / 2), height - 1]
    ];
    return points.every(([x, y]) => rgba[(y * width + x) * 4 + 3] < 16);
  } catch {
    return false;
  }
}

/**
 * The drafts of guided creations, one folder each under `root`: `draft.json` and the files of its options. The AI
 * work is done by `orchestrator`; pictures and music come from what the AI made, a configured model in `byok`, or
 * Wing's own synthesizer for music.
 */
export class GuidedCreation {
  constructor({ root, orchestrator, byok }) {
    this.root = root;
    this.orchestrator = orchestrator;
    this.byok = byok;
    this.busy = new Set();
  }

  folder(id) {
    if (!/^g-[0-9a-f]{12}$/.test(String(id))) throw new GuidedError(404, 'GUIDED_NOT_FOUND', '找不到这次分步创作');
    return path.join(this.root, id);
  }

  filesDir(id) {
    return path.join(this.folder(id), 'files');
  }

  load(id) {
    const file = path.join(this.folder(id), 'draft.json');
    if (!fs.existsSync(file))
      throw new GuidedError(404, 'GUIDED_NOT_FOUND', '找不到这次分步创作，它可能已经生成了游戏或被放弃');
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  }

  save(draft) {
    draft.updatedAt = new Date().toISOString();
    fs.writeFileSync(path.join(this.folder(draft.id), 'draft.json'), JSON.stringify(draft, null, 2) + '\n', 'utf8');
  }

  /** The path of a file of a draft, or null when it has no such file. */
  file(id, name) {
    if (!/^[\w.-]+$/.test(String(name))) return null;
    const file = path.join(this.filesDir(id), name);
    return fs.existsSync(file) && fs.statSync(file).isFile() ? file : null;
  }

  /** The steps a draft skips: the other characters when the design document has none. */
  skipped(draft) {
    return draft.doc && !draft.doc.others.length ? ['cast'] : [];
  }

  /** A draft as the workbench shows it: each file as a URL, and what is still to settle. */
  view(draft) {
    const url = name => (name ? `/api/guided/${draft.id}/files/${encodeURIComponent(name)}` : null);
    const option = item => ({
      ...item,
      ...(item.image ? { imageUrl: url(item.image) } : {}),
      ...(item.audio ? { audioUrl: url(item.audio) } : {})
    });
    const skipped = this.skipped(draft);
    const steps = Object.fromEntries(
      OPTION_STEPS.map(step => {
        const state = draft.steps[step];
        return [step, { ...state, options: state.options.map(option), uploads: state.uploads.map(option) }];
      })
    );
    const missing = [
      !draft.steps.doc.confirmed && 'doc',
      ...OPTION_STEPS.filter(step => !skipped.includes(step) && !draft.steps[step].picked)
    ].filter(Boolean);
    return {
      id: draft.id,
      brief: draft.brief,
      choices: draft.choices,
      doc: draft.doc,
      docConfirmed: draft.steps.doc.confirmed,
      docNotes: draft.steps.doc.notes,
      docUnseen: Boolean(draft.steps.doc.unseen),
      docUploads: draft.steps.doc.uploads.map(option),
      briefUploads: draft.briefUploads.map(option),
      steps,
      skipped,
      missing,
      ready: missing.length === 0
    };
  }

  get(id) {
    return this.view(this.load(id));
  }

  /** Starts a guided creation from the creator's description and writes its design document. */
  async start({ brief, attachments = [], choices = {} }) {
    const described = text(brief, 4000);
    if (!described) throw new GuidedError(400, 'PROMPT_EMPTY', '请输入一句话游戏灵感');
    fs.mkdirSync(this.root, { recursive: true });
    const id = `g-${crypto.randomBytes(6).toString('hex')}`;
    fs.mkdirSync(this.filesDir(id), { recursive: true });
    const picked = creatorChoices(choices);
    const draft = {
      id,
      brief: described,
      choices: {
        dimension: picked.dimension,
        orientation: picked.orientation,
        animation: picked.animation,
        build: picked.build,
        ...(picked.egs ? { egs: true } : {})
      },
      briefUploads: [],
      doc: null,
      steps: {
        doc: { confirmed: false, notes: '', uploads: [], round: 0 },
        ...Object.fromEntries(
          OPTION_STEPS.map(step => [step, { options: [], picked: null, notes: '', uploads: [], round: 0 }])
        )
      },
      createdAt: new Date().toISOString()
    };
    let written;
    try {
      draft.briefUploads = this.keepPictures(draft, 'brief', attachments);
      this.save(draft);
      written = await this.generate(id, 'doc', {});
    } catch (error) {
      // A creation whose document was never written has nothing to come back to.
      this.discard(id);
      throw error;
    }
    this.prune();
    return written;
  }

  /** Writes the pictures among attachments into a draft's files and returns them as options the creator may pick. */
  keepPictures(draft, step, attachments) {
    const kept = [];
    const list = step === 'brief' ? draft.briefUploads : draft.steps[step].uploads;
    for (const picture of attachedPictures(attachments)) {
      const index = list.length + kept.length + 1;
      const name = `${step}-upload-${index}${picture.ext}`;
      fs.writeFileSync(path.join(this.filesDir(draft.id), name), picture.bytes);
      const desc = picture.name || '参考图';
      kept.push({ id: `${step}-upload-${index}`, name: '我上传的图', desc, image: name, upload: true });
    }
    return kept;
  }

  /** Adds the creator's own pictures to a step; in a picture step each may be picked like an option. */
  upload(id, step, attachments) {
    this.checkStep(step);
    const draft = this.load(id);
    const kept = this.keepPictures(draft, step, attachments);
    if (!kept.length) throw new GuidedError(400, 'GUIDED_UPLOAD_EMPTY', '没有收到图片：请上传 PNG、JPG 或 WebP');
    draft.steps[step].uploads.push(...kept);
    this.save(draft);
    return this.view(draft);
  }

  checkStep(step) {
    if (!GUIDED_STEPS.includes(step)) throw new GuidedError(400, 'GUIDED_STEP_INVALID', `没有这一步：${step}`);
  }

  /** Why a step cannot be offered yet: an earlier step is not settled. Null when it can. */
  notReady(draft, step) {
    if (step === 'doc') return null;
    if (!draft.doc || !draft.steps.doc.confirmed) return '请先确认游戏设定文档';
    if (this.skipped(draft).includes(step)) return '这款游戏没有其他主要角色，这一步已跳过';
    for (const earlier of OPTION_STEPS.slice(0, OPTION_STEPS.indexOf(step))) {
      if (!this.skipped(draft).includes(earlier) && !draft.steps[earlier].picked) {
        return '请先完成前面的步骤';
      }
    }
    return null;
  }

  /** Sends the steps that depend on `step` back to be offered anew, and removes the files of their options. */
  resetDependents(draft, step) {
    for (const dependent of DEPENDENTS[step]) {
      const state = draft.steps[dependent];
      this.removeOptionFiles(draft, state.options);
      state.options = [];
      state.picked = null;
    }
  }

  removeOptionFiles(draft, options) {
    for (const option of options) {
      for (const name of [option.image, option.audio]) {
        if (name) fs.rmSync(path.join(this.filesDir(draft.id), name), { force: true });
      }
    }
  }

  /** The chosen option of a step, an upload of the creator's included; null when none is chosen. */
  chosen(draft, step) {
    const state = draft.steps[step];
    if (!state?.picked) return null;
    return [...state.options, ...state.uploads].find(option => option.id === state.picked) || null;
  }

  /** The reference pictures a step's request carries: what the creator chose so far and attached to it. */
  references(draft, step) {
    const files = option => (option?.image ? [path.join(this.filesDir(draft.id), option.image)] : []);
    const own = (step === 'doc' ? draft.steps.doc.uploads : draft.steps[step]?.uploads || []).flatMap(files);
    const brief = draft.briefUploads.flatMap(files);
    const chosen = names => names.flatMap(name => files(this.chosen(draft, name)));
    const byStep = {
      doc: [...brief, ...own],
      style: [...brief, ...own],
      hero: [...chosen(['style']), ...own, ...brief],
      cast: [...chosen(['style', 'hero']), ...own, ...brief],
      mode: own,
      music: own,
      build: [...chosen(['style', 'hero', 'cast']), ...brief]
    };
    return byStep[step].slice(0, MOST_REFERENCES);
  }

  /** What was settled before a step, as the request for it states it. */
  settledFor(draft, step) {
    const picked = creatorChoices(draft.choices);
    const lines = [`创作者的一句话描述：\n${draft.brief}`];
    if (picked.prompt) lines.push(picked.prompt);
    if (draft.briefUploads.length) lines.push(`创作者在描述时附上了 ${draft.briefUploads.length} 张参考图（已附上）。`);
    if (step !== 'doc' && draft.doc) lines.push(`【游戏设定文档】《${draft.doc.title}》\n${draft.doc.text}`);
    const style = this.chosen(draft, 'style');
    if (style && ['hero', 'cast', 'music', 'build'].includes(step)) {
      lines.push(
        `【已选定的美术风格】${style.name}：${style.desc}${style.palette?.length ? `；配色 ${style.palette.join(' ')}` : ''}（样图已附上）`
      );
    }
    const hero = this.chosen(draft, 'hero');
    if (hero && ['cast', 'build'].includes(step))
      lines.push(`【已选定的主角】${hero.name}：${hero.desc}（设定图已附上）`);
    const cast = this.chosen(draft, 'cast');
    if (cast && step === 'build') lines.push(`【已选定的其他主要角色】${cast.name}：${cast.desc}（设定图已附上）`);
    const mode = this.chosen(draft, 'mode');
    if (mode && ['music', 'build'].includes(step)) {
      lines.push(
        `【已选定的核心玩法】${mode.name}：${mode.desc}\n规则：${mode.rules || ''}\n操作：${mode.controls || ''}`
      );
    }
    const music = this.chosen(draft, 'music');
    if (music && step === 'build') lines.push(`【已选定的背景音乐】${music.name}：${music.desc}`);
    return lines.join('\n\n');
  }

  /** How a writer of `kind` makes the pictures of a picture step: Codex draws them; others write SVG, or a model does. */
  pictureRule(kind, viewBox) {
    if (kind === 'codex') {
      return "Draw the pictures yourself with your image generation tool, one per option and in the order of the options, before you answer; give the tool each option's imagePrompt. Do not run commands or write files to make them: Wing collects the pictures you draw.";
    }
    if (this.byok.imageProviderAvailable()) {
      return 'Wing draws each picture from its imagePrompt with a picture model, so make every imagePrompt complete on its own.';
    }
    return `Also draw each picture yourself as a complete, self-contained SVG in the option's "svg" field: viewBox "${viewBox}", shapes and gradients only, no text, no script, no external links.`;
  }

  /** The request a writer of `kind` answers for a step. */
  prompt(draft, step, kind) {
    const choices = creatorChoices(draft.choices);
    const portrait = choices.orientation === 'portrait';
    const sceneBox = portrait ? '0 0 400 600' : '0 0 600 400';
    const state = step === 'doc' ? draft.steps.doc : draft.steps[step];
    const requests = {
      doc: [
        "This is step 1 of a guided creation: write the game design document for the creator's idea. The finished game is a small web game written with Egret Engine 7 in one sitting, so keep it buildable at that scale.",
        'Stay faithful to the description: keep its theme, its core play and every system it names, and fill in what it leaves open.',
        draft.doc
          ? `The creator read the current document and asks for changes; rewrite it with them and keep the rest.\n【当前设定文档】《${draft.doc.title}》\n${draft.doc.text}`
          : '',
        'Answer with ONE JSON code block: {"title": "游戏名，不超过 12 个字", "doc": "设定文档（Markdown）", "hero": {"name": "主角名", "desc": "一句话"}, "others": [{"name": "角色名", "desc": "一句话"}]}',
        'The document is in Chinese, 500 to 1000 characters, with these sections in order: ## 一句话卖点, ## 世界观与基调, ## 核心玩法循环, ## 操作, ## 成长与目标, ## 角色, ## 关卡与节奏, ## 美术方向, ## 音乐与音效.',
        '"others" lists the other main characters with a look and a role of their own, such as a rival, a companion or a boss: at most 3. Leave it empty when the game has none.'
      ],
      style: [
        'Step: propose 5 clearly different art styles that could suit this game, from the expected to the bold.',
        'Answer with ONE JSON code block: {"options": [{"name": "风格名，4 到 8 个字", "desc": "一两句话：画面、色彩和笔触，以及它为什么适合这款游戏", "palette": ["#rrggbb"], "imagePrompt": "English description of the sample picture"}]} with exactly 5 options and 4 to 6 palette colours each.',
        `The sample picture of a style shows one representative moment of this game drawn in that style: the main character in its world as the game screen frames it, ${portrait ? 'portrait 2:3' : 'landscape 3:2'}${choices.dimension === '3d' ? ', as a real-time 3D game renders it' : ''}, with no text, no logo and no interface.`,
        this.pictureRule(kind, sceneBox)
      ],
      hero: [
        `Step: design 3 versions of the main character ${draft.doc?.hero?.name || ''} (${draft.doc?.hero?.desc || ''}) in the chosen art style.`,
        'Answer with ONE JSON code block: {"options": [{"name": "版本名", "desc": "外形、服装和配色，以及性格怎样体现在外形上", "imagePrompt": "English description of the picture"}]} with exactly 3 options.',
        `Each picture shows the main character alone, full body, three-quarter view, centred, in exactly the chosen art style (its sample picture is attached), ${choices.dimension === '3d' ? 'on a plain light grey background' : 'on a transparent background with no ground, shadow or scenery, since the picture may become the character in the game'}.`,
        this.pictureRule(kind, '0 0 400 400')
      ],
      cast: [
        `Step: design the game's other main characters, ${(draft.doc?.others || []).map(other => `${other.name}（${other.desc}）`).join('、')}, in the chosen art style: 3 versions.`,
        'Answer with ONE JSON code block: {"options": [{"name": "版本名", "desc": "每个角色的外形要点", "imagePrompt": "English description of the picture"}]} with exactly 3 options.',
        'Each picture shows all of them together side by side, full body, on a plain light background, in the chosen art style and at a scale that matches the chosen main character (both pictures are attached).',
        this.pictureRule(kind, '0 0 600 400')
      ],
      mode: [
        'Step: propose 3 to 5 ways the core play could work. Each is a distinct mode or variant of the core loop the design document describes, playable on its own.',
        'Answer with ONE JSON code block: {"options": [{"name": "玩法名", "desc": "一句话", "rules": "怎么玩、怎么赢、怎么输，2 到 4 句", "controls": "操作方式"}]}',
        'The first option is the core loop exactly as the design document describes it.'
      ],
      music: [
        "Step: propose 3 directions for the game's main background music, each a short loopable theme that suits the chosen art style and core play. Make the three clearly different in tempo, mood and instruments.",
        'Answer with ONE JSON code block: {"options": [{"name": "音乐风格名", "desc": "情绪、乐器与节奏，一两句话", "prompt": "English prompt for a music model", "score": SCORE}]} with exactly 3 options.',
        'SCORE is a loop Wing plays with its own synthesizer so the creator can hear it: {"bpm": 60 to 180, "bars": 4 to 8, "tracks": [{"instrument": "lead" | "pluck" | "bell" | "pad" | "strings" | "bass" | "kick" | "snare" | "hat", "volume": 0 to 1, "notes": [[startBeat, lengthBeats, "C4"]]}]}. Bars are 4/4 and beats count from 0 across the whole loop; a drum note is [startBeat]. Write a melody, chords (several pad or strings notes with the same start), a bass line and, if the style has one, a beat: 3 to 6 tracks with every note inside the loop.'
      ]
    };
    const asked = [
      text(state.notes, 2000) && `这一步创作者的补充要求：\n${state.notes}`,
      state.uploads?.length && `创作者为这一步附上了 ${state.uploads.length} 张参考图（已附上）。`
    ].filter(Boolean);
    return [this.settledFor(draft, step), ...asked, ...requests[step]].filter(Boolean).join('\n\n');
  }

  /** Why an answer for a step cannot be used; null when it can. */
  problem(step, parsed) {
    if (step === 'doc') {
      if (!text(parsed?.title, 40)) return '设定文档没有游戏名';
      if (text(parsed?.doc, 20000).length < 100) return '设定文档太短';
      return null;
    }
    const options = Array.isArray(parsed?.options) ? parsed.options.filter(option => text(option?.name, 40)) : [];
    if (options.length < OPTION_COUNTS[step][1]) return `只给出了 ${options.length} 个选项`;
    if (step === 'music' && !options.some(option => option.score || option.prompt)) return '音乐选项没有乐谱';
    return null;
  }

  /**
   * Has the AI write or rewrite a step: the design document, or a step's options, with the creator's `notes` and
   * pictures. Options of a picture step get their pictures, and music options their music, before they are shown.
   */
  async generate(id, step, { notes, attachments = [], doc } = {}) {
    this.checkStep(step);
    const draft = this.load(id);
    const blocked = this.notReady(draft, step);
    if (blocked) throw new GuidedError(409, 'GUIDED_NOT_READY', blocked);
    if (this.busy.has(id)) throw new GuidedError(409, 'GUIDED_BUSY', 'AI 还在完成上一个请求，请稍候');
    this.busy.add(id);
    try {
      const state = draft.steps[step];
      if (notes !== undefined) state.notes = text(notes, 2000);
      // A document the creator edited is rewritten from their edits.
      if (step === 'doc' && draft.doc && doc) {
        draft.doc.title = text(doc.title, 24) || draft.doc.title;
        if (text(doc.text, 20000).length >= 20) draft.doc.text = text(doc.text, 20000);
      }
      state.uploads.push(...this.keepPictures(draft, step, attachments));
      this.save(draft);
      const written = await this.orchestrator.runDesignStep({
        prompt: kind => this.prompt(draft, step, kind),
        images: this.references(draft, step),
        accept: parsed => this.problem(step, parsed),
        label: STEP_LABELS[step]
      });
      state.round += 1;
      // A model that reads only words wrote it by the words alone, whatever pictures the step goes by.
      state.unseen = Boolean(written.blind);
      if (step === 'doc') {
        const parsed = written.parsed;
        const person = value => ({ name: text(value?.name, 40), desc: text(value?.desc, 300) });
        draft.doc = {
          title: text(parsed.title, 24),
          text: text(parsed.doc, 20000),
          hero: person(parsed.hero),
          others: (Array.isArray(parsed.others) ? parsed.others : [])
            .map(person)
            .filter(other => other.name)
            .slice(0, 3),
          writer: written.engineUsed
        };
        state.confirmed = false;
        this.resetDependents(draft, 'doc');
      } else {
        this.removeOptionFiles(draft, state.options);
        state.options = await this.makeOptions(draft, step, written);
        state.picked = null;
        state.writer = written.engineUsed;
        this.resetDependents(draft, step);
      }
      this.save(draft);
      return this.view(draft);
    } finally {
      this.busy.delete(id);
    }
  }

  /** A step's options from an answer: each with its picture or music, made as far as can be. */
  async makeOptions(draft, step, written) {
    const [most] = OPTION_COUNTS[step];
    const answered = written.parsed.options.filter(option => text(option?.name, 40)).slice(0, most);
    const options = [];
    for (const [index, item] of answered.entries()) {
      const id = `${step}-${draft.steps[step].round}-${index + 1}`;
      const option = { id, name: text(item.name, 40), desc: text(item.desc, 400) };
      if (step === 'style' && Array.isArray(item.palette)) {
        option.palette = item.palette.filter(color => /^#[0-9a-f]{6}$/i.test(String(color))).slice(0, 6);
      }
      if (step === 'mode') Object.assign(option, { rules: text(item.rules, 600), controls: text(item.controls, 200) });
      if (PICTURE_STEPS.includes(step)) {
        option.imagePrompt = text(item.imagePrompt, 1200);
        option.image = await this.makePicture(draft, id, item, written.pictures?.[index]);
      }
      if (step === 'music') {
        option.prompt = text(item.prompt, 600);
        option.audio = await this.makeMusic(draft, id, item);
      }
      options.push(option);
    }
    return options;
  }

  /** The picture of an option: the one its writer drew, one a picture model draws, or the SVG its writer wrote. */
  async makePicture(draft, id, item, drawn) {
    const dir = this.filesDir(draft.id);
    if (drawn && fs.existsSync(drawn)) {
      const name = id + (path.extname(drawn).toLowerCase() || '.png');
      fs.copyFileSync(drawn, path.join(dir, name));
      return name;
    }
    if (this.byok.imageProviderAvailable() && text(item.imagePrompt, 1200)) {
      try {
        const made = await this.byok.generateSlotAsset({
          slotId: id,
          label: text(item.name, 40),
          kind: 'sprite2d',
          prompt: text(item.imagePrompt, 1200),
          projectDir: path.join(this.folder(draft.id), 'model')
        });
        const file = path.join(this.folder(draft.id), 'model', 'assets', path.basename(made.url || ''));
        if (made.url && fs.existsSync(file)) {
          const name = id + path.extname(file);
          fs.renameSync(file, path.join(dir, name));
          return name;
        }
      } catch {
        // The written SVG, if any, stands in for a picture the model could not draw.
      }
    }
    const svg = cleanSvg(item.svg);
    if (svg) {
      const name = `${id}.svg`;
      fs.writeFileSync(path.join(dir, name), svg, 'utf8');
      return name;
    }
    return null;
  }

  /** The music of an option: composed by a configured music model, or the option's score played by Wing. */
  async makeMusic(draft, id, item) {
    const dir = this.filesDir(draft.id);
    if (this.byok.musicProviderAvailable() && text(item.prompt, 600)) {
      try {
        const made = await this.byok.generateSlotAsset({
          slotId: id,
          label: text(item.name, 40),
          kind: 'audio_bgm',
          prompt: text(item.prompt, 600),
          projectDir: path.join(this.folder(draft.id), 'model'),
          providerOverride: 'minimax'
        });
        const file = path.join(this.folder(draft.id), 'model', 'assets', path.basename(made.url || ''));
        if (made.url && /minimax/i.test(made.provider || '') && fs.existsSync(file)) {
          const name = id + path.extname(file);
          fs.renameSync(file, path.join(dir, name));
          return name;
        }
      } catch {
        // The score, played by Wing, stands in for music the model could not compose.
      }
    }
    const wav = renderScoreWav(item.score);
    if (!wav) return null;
    const name = `${id}.wav`;
    fs.writeFileSync(path.join(dir, name), wav);
    return name;
  }

  /**
   * Settles a step: confirms the design document, with the creator's edits of its title and text, or picks an option
   * or one of the creator's pictures. Picking differently, or editing the document, sends the steps that depend on it
   * back to be offered anew.
   */
  pick(id, step, option, { doc } = {}) {
    this.checkStep(step);
    const draft = this.load(id);
    if (step === 'doc') {
      if (!draft.doc) throw new GuidedError(409, 'GUIDED_NOT_READY', '设定文档还没有写好');
      const title = text(doc?.title, 24) || draft.doc.title;
      const body = doc?.text !== undefined ? text(doc.text, 20000) : draft.doc.text;
      if (body.length < 20) throw new GuidedError(400, 'GUIDED_DOC_EMPTY', '设定文档不能是空的');
      if (title !== draft.doc.title || body !== draft.doc.text) {
        Object.assign(draft.doc, { title, text: body, edited: true });
        this.resetDependents(draft, 'doc');
      }
      draft.steps.doc.confirmed = true;
      this.save(draft);
      return this.view(draft);
    }
    const blocked = this.notReady(draft, step);
    if (blocked) throw new GuidedError(409, 'GUIDED_NOT_READY', blocked);
    const state = draft.steps[step];
    const found = [...state.options, ...state.uploads].find(item => item.id === option);
    if (!found || (found.upload && !PICTURE_STEPS.includes(step))) {
      throw new GuidedError(400, 'GUIDED_OPTION_INVALID', '没有这个选项');
    }
    if (state.picked && state.picked !== found.id) this.resetDependents(draft, step);
    state.picked = found.id;
    this.save(draft);
    return this.view(draft);
  }

  /** The design document as the game keeps it: as the creator confirmed it, and the way to play they chose after it. */
  settledDoc(draft) {
    const { name, desc, rules, controls } = this.chosen(draft, 'mode');
    const how = [rules && `- 规则：${rules}`, controls && `- 操作：${controls}`].filter(Boolean).join('\n');
    return [draft.doc.text, '## 选定的核心玩法', `**${name}**：${desc}`, how].filter(Boolean).join('\n\n');
  }

  /**
   * What was settled step by step, as the page that a game made from one brief keeps too (`briefMarkdown`): what was
   * picked in a step answers its question. Whoever builds a later milestone is told this page and not the design
   * document, so how the game is played is on it in full. `look` are the pictures that go with the game.
   */
  settledPage(draft, look) {
    const { title, text: doc, hero, others } = draft.doc;
    const questions = {
      style: '用哪种画风？',
      hero: `主角${hero.name}长什么样？`,
      cast: `其他主要角色（${others.map(other => other.name).join('、')}）长什么样？`,
      mode: '核心玩法怎么玩？',
      music: '配什么音乐？'
    };
    const asks = OPTION_STEPS.flatMap(step => {
      const picked = this.chosen(draft, step);
      if (!picked) return [];
      const { name, desc, palette, rules, controls } = picked;
      const told = [
        desc,
        palette?.length && `配色：${palette.join(' ')}`,
        rules && `规则：${rules}`,
        controls && `操作：${controls}`
      ];
      const play = told.filter(Boolean).join(' ').replace(/\s+/g, ' ');
      return [{ question: questions[step], options: [{ label: name, play }], pick: 0 }];
    });
    // The document opens with the game in a sentence, unless the creator took that out.
    const [, opening = ''] = doc.split(/^#+\s*一句话卖点\s*$/m);
    return briefMarkdown({
      title,
      words: draft.brief,
      page: { pitch: opening.split(/^#/m)[0].trim(), asks },
      answers: asks.map(() => ({ option: 0 })),
      look,
      approved: true
    });
  }

  /** Abandons a guided creation and removes its files. */
  discard(id) {
    fs.rmSync(this.folder(id), { recursive: true, force: true });
  }

  /** Removes the guided creations beyond the newest ten, but for those the AI is at work on. */
  prune() {
    pastDrafts(this.root, /^g-[0-9a-f]{12}$/, 'draft.json')
      .filter(id => !this.busy.has(id))
      .forEach(id => remove(this.folder(id)));
  }

  /**
   * Writes the game from everything settled. The design document, the chosen pictures and music go with it; when the
   * game is written, the draft is removed.
   */
  async build(id) {
    const draft = this.load(id);
    const view = this.view(draft);
    if (!view.ready) throw new GuidedError(409, 'GUIDED_NOT_READY', '还有步骤没有完成，不能生成游戏');
    if (this.busy.has(id)) throw new GuidedError(409, 'GUIDED_BUSY', 'AI 还在完成上一个请求，请稍候');
    this.busy.add(id);
    try {
      const dir = this.filesDir(id);
      const fileOf = step => {
        const name = this.chosen(draft, step)?.image || this.chosen(draft, step)?.audio;
        return name ? path.join(dir, name) : null;
      };
      const heroFile = fileOf('hero');
      const musicFile = fileOf('music');
      const transparentHero = heroFile && hasTransparentEdges(heroFile) ? heroFile : null;
      const music = this.chosen(draft, 'music');
      const lines = [
        '创作者用分步创作确定了这款游戏的设定，必须按下面的设定编写，不要换成别的题材、角色或玩法：',
        `游戏名：《${draft.doc.title}》。`,
        this.settledFor(draft, 'build'),
        '画面中的形状、配色和氛围按已选定的美术风格来；主角和其他主要角色的外形、配色按设定图来。',
        transparentHero
          ? `主角的设定图是透明背景的图，它就是游戏里的主角：把主角作为第一个槽位（kind 为 sprite2d），在代码里用 wing.slot2d 使用它。你能打开游戏的文件夹时，把 \`design/hero${path.extname(heroFile)}\` 复制进 \`assets/\` 作为这个槽位的图，要做动作就照着它画出各个姿势；打不开时这个槽位不写图，Wing 会把设定图放进去。`
          : '',
        music?.audio
          ? '背景音乐：Wing 已把选定的音乐放进 theme-bgm 槽位，游戏打开后会自动循环播放；代码里不要再播放背景音乐，也不要声明 theme-bgm 槽位。'
          : ''
      ].filter(Boolean);
      const picked = ['style', 'hero', 'cast', 'music'].flatMap(step => {
        const file = fileOf(step);
        return file ? [{ name: `${step}${path.extname(file)}`, file, step }] : [];
      });
      // The pictures the creator described the game with go with it too.
      const given = referenceFiles(draft.briefUploads.map(upload => path.join(dir, upload.image)));
      const look = [
        ...picked
          .filter(({ step }) => PICTURE_STEPS.includes(step))
          .map(({ name, step }) => ({ name: this.chosen(draft, step).name, file: name, from: step })),
        ...given.map(({ name }, index) => ({ name: draft.briefUploads[index].desc, file: name, from: 'creator' }))
      ];
      const doc = this.settledDoc(draft);
      const designFiles = [
        { name: BRIEF_FILE, text: this.settledPage(draft, look) },
        { name: DESIGN_DOC_FILE, text: `# 《${draft.doc.title}》\n\n${doc}\n` },
        ...picked.map(({ name, file }) => ({ name, file })),
        ...given
      ];
      const created = await this.orchestrator.createProjectFromSpark({
        brief: draft.brief,
        attachments: [],
        choices: draft.choices,
        guided: {
          title: draft.doc.title,
          prompt: lines.join('\n\n'),
          images: this.references(draft, 'build'),
          heroPicture: transparentHero,
          music: musicFile,
          musicName: music?.name,
          doc,
          designFiles
        }
      });
      this.discard(id);
      return created;
    } finally {
      this.busy.delete(id);
    }
  }
}
