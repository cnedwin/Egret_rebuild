// SPDX-License-Identifier: Apache-2.0
/** The words of the shader panels in both languages of the workbench, chosen by the language of the page. */
import type { Words } from './model';

const words = {
  studio: { zh: '材质与着色器', en: 'Materials and shaders' },
  effects: { zh: '效果', en: 'Effects' },
  mine: { zh: '这个游戏的效果', en: 'Effects of this game' },
  mineShaders: { zh: '这个游戏的着色器', en: 'Shaders of this game' },
  library: { zh: '效果库', en: 'Effect library' },
  libraryAbout: {
    zh: '点一个就加进游戏，再用到舞台的对象上。',
    en: 'Pick one to add it, then put it on an object of the stage.'
  },
  none: {
    zh: '还没有效果。从下面的效果库挑一个，或者写一句话让 AI 做。',
    en: 'No effects yet. Pick one from the library below, or describe one to the AI.'
  },
  loading: { zh: '正在读取…', en: 'Loading…' },
  retry: { zh: '重试', en: 'Try again' },
  added: { zh: '已加入', en: 'Added' },
  add: { zh: '加到游戏', en: 'Add to the game' },
  adding: { zh: '正在加入…', en: 'Adding…' },
  wish: { zh: '用一句话做一个效果', en: 'Describe an effect' },
  wishHint: { zh: '例如：角色中毒时身上泛绿光，一闪一闪', en: 'For example: a poisoned hero pulses green' },
  wishSend: { zh: '交给 AI 做', en: 'Let the AI make it' },
  blank: { zh: '空白着色器', en: 'Blank shader' },
  blankName: { zh: '文件名（小写英文）', en: 'File name (lowercase)' },
  blankBad: {
    zh: '用小写英文、数字和短横线，例如 fire-ring。',
    en: 'Use lowercase letters, digits and dashes, such as fire-ring.'
  },
  forObjects: { zh: '改颜色（材质）', en: 'Changes colors (material)' },
  forTrees: { zh: '改形状（滤镜）', en: 'Changes shape (filter)' },
  create: { zh: '新建', en: 'Create' },
  cancel: { zh: '取消', en: 'Cancel' },
  fresh: { zh: '新建着色器', en: 'New shader' },
  back: { zh: '返回效果列表', en: 'Back to the effects' },
  sample: { zh: '试看', en: 'Sample' },
  samplePicture: { zh: '试看用的图', en: 'Picture of the sample' },
  demo: {
    zh: '试看先用了建议的数值。拖动滑块后，就按滑块来画。',
    en: 'The sample starts with suggested values. Once you move a slider it follows the sliders.'
  },
  figure: { zh: '示例角色', en: 'Sample figure' },
  sampleFailed: {
    zh: '这台电脑的浏览器画不出试看，舞台不受影响。',
    en: 'This browser cannot draw the sample. The stage is not affected.'
  },
  sampleWaiting: {
    zh: '改好报错后，试看会接着更新；现在保留上一次能用的画面。',
    en: 'The sample goes on once the mistakes are fixed. Until then the last good picture stays.'
  },
  webgpuMissing: { zh: '这个浏览器没有 WebGPU', en: 'This browser has no WebGPU' },
  params: { zh: '参数', en: 'Parameters' },
  noParams: { zh: '这个效果没有可调的参数。', en: 'This effect has no parameters.' },
  reset: { zh: '恢复默认', en: 'Reset' },
  resetAll: { zh: '全部恢复默认', en: 'Reset all' },
  scopeAll: { zh: '所有用它的对象', en: 'Every object that wears it' },
  scopeOne: { zh: '只改选中的对象', en: 'Only the chosen object' },
  saved: { zh: '已保存', en: 'Saved' },
  saving: { zh: '保存中…', en: 'Saving…' },
  saveFirst: {
    zh: '新参数要先保存代码才能记住数值。',
    en: 'Save the code first to keep the values of new parameters.'
  },
  textures: { zh: '贴图', en: 'Pictures' },
  noise: { zh: '内置噪点图', en: 'Built-in noise' },
  picturesLater: {
    zh: '舞台上的对象暂时仍用内置噪点图，试看里是你选的图。',
    en: 'Objects on the stage still use the built-in noise. The sample shows the picture you chose.'
  },
  wear: { zh: '用到对象上', en: 'Put on an object' },
  chosen: { zh: '选中的对象', en: 'Chosen object' },
  noObject: { zh: '还没有选对象', en: 'No object chosen' },
  pick: { zh: '在舞台上点选', en: 'Pick on the stage' },
  picking: { zh: '点一下舞台上的对象…', en: 'Click an object on the stage…' },
  put: { zh: '用到它上面', en: 'Put it on' },
  takeOff: { zh: '取下', en: 'Take off' },
  dragHint: { zh: '也可以把卡片直接拖到舞台的对象上。', en: 'You can also drag the card onto an object of the stage.' },
  dropHere: { zh: '放到要用效果的对象上', en: 'Drop it on the object that should wear it' },
  dropPick: { zh: '请点一下要用它的对象。', en: 'Now click the object that should wear it.' },
  wornByNumber: {
    zh: '已经用上了。这个对象没有名字，是按出场次序认的，玩法改动后可能要重新用一次。想一直保留，可以让 AI 写进代码。',
    en: 'It is on. The object has no name and is known by the order it appears in, so a changed game may need it put on again. To keep it for good, ask the AI to write it into the code.'
  },
  worn: { zh: '已经用上了', en: 'It is on' },
  notSeen: {
    zh: '这个对象现在看不见，等它出现才看得出变化。',
    en: 'The object is hidden now, so nothing looks different until it appears.'
  },
  off: { zh: '已经取下', en: 'Taken off' },
  wearFailed: { zh: '没能用上', en: 'It could not be put on' },
  wearLost: {
    zh: '舞台重新开始了，刚才的效果没有留下，请再用一次。',
    en: 'The stage started anew and the effect was not kept. Please put it on again.'
  },
  cost: { zh: '画起来多费劲', en: 'What drawing it takes' },
  live: { zh: '舞台这一帧', en: 'This frame of the stage' },
  draws: { zh: '绘制次数', en: 'Draws' },
  batches: { zh: '批数', en: 'Batches' },
  copies: { zh: '复制画面', en: 'Screen copies' },
  programs: { zh: '着色程序', en: 'Programs' },
  compile: { zh: '编译耗时', en: 'Compile time' },
  gpu: { zh: '显卡耗时', en: 'GPU time' },
  frameRate: { zh: '帧率', en: 'Frame rate' },
  stageOff: {
    zh: '舞台还没有回应。游戏跑起来后这里会有数字。',
    en: 'The stage has not answered. Numbers appear once the game runs.'
  },
  targets: { zh: '各平台结果', en: 'Every platform' },
  passed: { zh: '通过', en: 'Passed' },
  failed: { zh: '没通过', en: 'Failed' },
  waiting: { zh: '等待检查', en: 'Waiting' },
  showText: { zh: '查看转换后的代码', en: 'Show the translated code' },
  copy: { zh: '复制', en: 'Copy' },
  everywhere: {
    zh: '网页、小游戏、安卓、苹果、鸿蒙和电脑上都能用。',
    en: 'Works on web, mini-games, Android, iOS, HarmonyOS and desktop.'
  },
  code: { zh: '代码', en: 'Code' },
  editCode: { zh: '编辑着色器代码', en: 'Edit shader code' },
  lineNumbers: { zh: '行号', en: 'Line numbers' },
  problems: { zh: '问题', en: 'Problems' },
  noProblems: { zh: '没有问题', en: 'No problems' },
  checking: { zh: '检查中…', en: 'Checking…' },
  checkFailed: { zh: '检查没有完成', en: 'The check did not finish' },
  save: { zh: '保存', en: 'Save' },
  saveCopy: { zh: '保存为副本', en: 'Save as a copy' },
  discard: { zh: '放弃修改', en: 'Discard' },
  discardAsk: { zh: '放弃还没保存的修改？', en: 'Discard the changes that are not saved?' },
  widen: { zh: '放大编辑', en: 'Larger editor' },
  narrow: { zh: '收回侧栏', en: 'Back to the side' },
  repair: { zh: '让 AI 修', en: 'Let the AI fix it' },
  repairAbout: { zh: '会先保存代码，再把报错发给 AI。', en: 'Saves the code, then sends the problems to the AI.' },
  hot: { zh: '舞台已换上新代码', en: 'The stage runs the new code' },
  hotUnused: {
    zh: '代码没问题。用到对象上，就能在舞台里看到。',
    en: 'The code is fine. Put it on an object to see it on the stage.'
  },
  compiling: { zh: '舞台正在换…', en: 'The stage is changing…' },
  kept: { zh: '舞台保留上一次能用的画面', en: 'The stage keeps the last picture that worked' },
  reload: {
    zh: '参数或贴图变了，要重新载入舞台才能看到。',
    en: 'Parameters or pictures changed. Reload the stage to see it.'
  },
  reloadNow: { zh: '保存并重新载入', en: 'Save and reload' },
  oneSimple: {
    zh: '这个效果现在有问题，舞台上先按没有效果来画。',
    en: 'This effect has a mistake. Objects are drawn without it for now.'
  },
  leave: { zh: '光标处无选区时，按 Shift+Tab 离开编辑区', en: 'Without a selection, Shift+Tab leaves the editor' },
  noModules: {
    zh: '这个旧项目要先转换为 TypeScript 工程，才能加效果。请在更多菜单里选「查看和编辑源码」。',
    en: 'This older project has to become a TypeScript project first. Choose "View and edit source" in the more menu.'
  },
  noEngine: {
    zh: '这个游戏用的引擎版本还不支持自定义着色器。升级到 7.5.0 或更新的引擎后就能用。',
    en: 'The engine version of this game has no custom shaders. They work from engine 7.5.0 on.'
  },
  stage: { zh: '舞台', en: 'Stage' },
  play: { zh: '继续玩', en: 'Play' },
  unsaved: { zh: '未保存', en: 'Not saved' },
  gone: {
    zh: '这个文件已在别处删除或改名。',
    en: 'This file was removed or renamed elsewhere.'
  },
  goneDraft: {
    zh: '这个文件已在别处删除或改名。你的草稿还在：保存会重新写出这个文件，放弃则不要它。',
    en: 'This file was removed or renamed elsewhere. Your draft is still here: save it to write the file again, or discard it.'
  },
  conflict: {
    zh: '文件在别处改过了，你的草稿还在。放弃草稿就用那边的内容；保留草稿，保存时会盖掉那边的改动。',
    en: 'The file changed elsewhere, and your draft is kept. Discard it to take the other text, or keep it and save over that text.'
  },
  keepMine: { zh: '保留我的草稿', en: 'Keep my draft' },
  library3d: {
    zh: '3D 游戏里，这些效果只用在界面和 2D 图片上。',
    en: 'In a 3D game these effects are for the interface and 2D pictures.'
  }
} satisfies Record<string, Words>;

export type TextKey = keyof typeof words;
export const english = () => typeof document !== 'undefined' && document.documentElement.lang.startsWith('en');
export const t = (key: TextKey) => words[key][english() ? 'en' : 'zh'];
export const say = (pair: Words | string | undefined) =>
  typeof pair === 'string' ? pair : pair ? pair[english() ? 'en' : 'zh'] || pair.zh || pair.en : '';
