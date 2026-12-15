// SPDX-License-Identifier: Apache-2.0
// A writer may request a local rig for a playable lead. The writer cannot opt the
// creator into the Spine runtime, an image service or a replacement for their art.
import fs from 'node:fs';
import { characterInstructions } from './creation-format.mjs';
import { motionGuide } from './engine-knowledge.mjs';
import { slotCalls, slotReached } from './play-preview.mjs';
import { projectFile, validSegment } from './project-modules.mjs';
import { WING_ACTIONS } from './motionforge-character.mjs';

const noRig =
  /(?:不要|不想|不能|不得|不|无需|请勿|勿|别|禁止|禁用|避免)\s*(?:再|继续)?\s*(?:使用|采用|用)?\s*(?:白鹭)?(?:龙骨|骨骼|绑定|dragon\s*bones|egret bones)|\b(?:without|no|avoid|skip|do not use|don't use|never use)\s+(?:a |an )?(?:rig(?:ging)?|skelet\w*|bones|dragonbones|egret bones)\b/i;

// These directions travel with the writing task, including the first turn
// before there is a character to inspect. No extra model round is necessary.
export function motionDirection(mode, animation, brief) {
  const review =
    '在游戏实际镜头比较预备、接触、跟随、收势和循环接缝。验证脚底锁定、事件对时与中断。用同镜头的单人、拥挤场景测帧耗时；优先简化远景和次要角色，保留轮廓、时钟与玩法事件。没测到的注明未验证。';
  if (mode === '3d')
    return (
      '优先读取 GLB/glTF 自带的骨骼和真实动作名，使用 wing.slot3d 和 wing.act。静态模型没有可假定的片段。缺少动作时按构造层级设计关节动作或提供可绑定模型。界面独立处理。' +
      review
    );
  if (animation === 'static' || animation === 'frames') return '';
  if (animation === 'spine')
    return '遵守指定的 Spine 4.3 格式，不使用龙骨专属控制。默认 RSDK 原生导出需要另配入口。' + review;
  if (animation === 'bones')
    return '仅在指定的主角槽声明动作。可在 actions 数组补充 wave、jump、cheer、die、nod。' + review;
  if (noRig.test(brief)) return '保留创作者指定的非骨骼表现，不申请自动绑骨。';
  return (
    '按实际玩法为主角选择表现方式。在 slots 数组里给 wing.slot2d 对应的主角写 "motion":"bones" 或 "motion":"static"，不要把这些字段传给游戏 API。多动作、局部叠加、表情和换装优先白鹭龙骨。单张图、简单补间、像素逐帧、图标和远景无需绑骨。保留已选原画。自动绑骨可用单张透明正面人形 PNG，手脚分开。不适合时用已有分层或手绘动画，不要用默认人形替换非人形角色。可在角色槽 actions 数组补充 wave、jump、cheer、die、nod。待机移动自动切换，单次动作用 wing.act，局部叠加查 wing.setAnimationLayers，按实际角色指南核实动作名。' +
    review
  );
}

const decoration =
  /(?:^|[-_ ])(?:bg|background|sky|wall|floor|map|icon|logo|button|badge|emblem|portrait|hud|ui|panel|cover|card|banner|effect|fx|shadow)(?:$|[-_ ])|图标|背景|按钮|头像|标志|封面|弹窗|徽章/i;
const player = /(?:^|[-_ ])(?:hero|player|avatar|protagonist|lead|heroine|character)(?:$|[-_ ])|主角|玩家|主人公/i;

/** Pick a slot the game actually instantiates. Ties between unrelated actors
 * are left to the writer, so changing the order of the art does not pick a rig. */
export function motionLead(slots, code, explicit = false) {
  const calls = slotCalls(code).filter(c => c.call === 'slot2d');
  let best,
    rank = 0,
    tied = false;
  for (const s of slots) {
    if (!['sprite2d', 'spine2d'].includes(s.kind) || typeof s.id !== 'string' || !validSegment(s.id)) continue;
    if (!calls.some(c => slotReached(s.id, c))) continue;
    const label = s.id + ' ' + (s.label ?? '');
    if (decoration.test(label)) continue;
    const score = player.test(label)
      ? s.motion === 'bones'
        ? 5
        : 4
      : s.motion === 'bones'
        ? 3
        : s.kind === 'spine2d'
          ? 2
          : 1;
    if (score > rank) {
      best = s;
      rank = score;
      tied = false;
    } else if (score === rank) tied = true;
  }
  return tied || (rank === 1 && !explicit) ? undefined : best;
}

const extras = new Map([
  ['wave', /招手|挥手|\bwav(?:e|ing)\b/i],
  ['jump', /跳跃|起跳|\bjump\b/i],
  ['cheer', /欢呼|庆祝|\bcheer\b/i],
  ['die', /倒地|死亡|\bdeath\b/i],
  ['nod', /点头|\bnod\b/i]
]);
export function characterActions(lead, brief) {
  const asked = Array.isArray(lead.actions) ? lead.actions.slice(0, 8) : [];
  return [
    ...WING_ACTIONS,
    ...[...extras].filter(([name, word]) => asked.includes(name) || word.test(brief)).map(([name]) => name)
  ];
}

export function autoBones(lead, brief) {
  const task = characterInstructions(brief).join('，');
  if (
    !lead ||
    lead.motion === 'static' ||
    noRig.test(brief) ||
    /序列帧|逐帧(?:绘制|动画)|静态(?:图|立绘)|\bsprite sheet\b/i.test(task)
  )
    return false;
  // Comparing formats or mentioning an existing rig is a guide question, not a request to bind a new one.
  const actions = task.replace(/龙骨|dragon\s*bones|egret bones|spine(?:2d)?/gi, '');
  return lead.motion === 'bones' || motionGuide(actions, '2d') === 'wing-bones';
}

/** Use a local transparent portrait only. No URL fetch, arbitrary model-supplied
 * path, alternate reference image or execution of project code is needed. */
export async function bindPortrait(options, url) {
  const prefix = '/games-live/' + options.projectId + '/assets/';
  const name = typeof url === 'string' && url.startsWith(prefix) ? url.slice(prefix.length) : '';
  if (!name || !/\.png$/i.test(name) || !name.split('/').every(validSegment))
    throw Error('请提供本工程内的透明角色 PNG。');
  const file = projectFile(options.projectDir, 'assets/' + name);
  if (!file || fs.statSync(file).size > 12 * 1024 * 1024) throw Error('请检查角色 PNG 的来源和大小。');
  const { generateArtworkCharacter } = await import('./bones-artwork.mjs');
  return generateArtworkCharacter(options, [
    { path: 'source/character.png', data: fs.readFileSync(file).toString('base64') }
  ]);
}
