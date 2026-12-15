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
  if (animation === 'frames') return '';
  const task = characterInstructions(brief).join('，');
  // Reuse guide routing. An actor can also be given a sequence of beats
  // without a format, clip name or the word "animation".
  const actorBeat =
    /角色|人物|主角|敌人|怪物|\b(?:hero|actor|character|enemy)\b/i.test(task) &&
    /蓄力|冲刺|起跳|腾空|落地|受击|\b(?:dash|jump|land|flinch)(?:es|s|ing)?\b/i.test(task);
  if (animation !== 'bones' && animation !== 'spine' && !actorBeat && !motionGuide(task.replace(noRig, ''), mode))
    return '';

  const review =
    '先在游戏实际尺寸和镜头下记录原表现。按规则时钟把输入、预备、接触、收势和中断接到实际状态，命中与伤害由规则决定。用同输入对比接触前、中、后的不同姿态，提前 1/60 秒也可能仍是停帧，沿规则步回查到上个不同姿态。检查轮廓、脚底、握点、事件次数和循环接缝，针对最明显的问题改一处再复播。测单人和拥挤场景帧耗时，先简化远景。未实测的注明未验证。';
  if (mode === '3d')
    return (
      '先查 GLB/glTF 的骨骼与动作名。移动 wing.slot3d 角色触发行走，单次动作只在进入状态时调用 wing.act，同帧冲突按玩法定优先级。只在片段未控制的关节追加姿态。静态模型用可动部件或另行绑定，界面独立处理。' +
      review
    );
  if (animation === 'spine')
    return (
      '保留已有 Spine 4.3 资产及其独立播放器。wing.slot2d 的待机与移动自动切换，仅在单次动作开始时按片段原名调用 wing.act 一次，不用龙骨专属控制。默认 RSDK 原生导出需要另配入口。' +
      review
    );
  const extras = '可在主角槽 actions 数组补充 wave、jump、cheer、die、nod。';
  if (animation === 'bones') return extras + review;
  const flat = '单张原画不拆分时围绕脚底支点转动整图，独立道具绕握点运动。';
  if (animation === 'static' || noRig.test(brief)) return '不申请自动绑骨。' + flat + review;
  return (
    '保留已有原画与骨架，已有 Spine 4.3 沿用其播放器。新主角在 slots 数组给 wing.slot2d 对应槽写 "motion":"bones" 或 "motion":"static"，不要把这些字段传给游戏 API。' +
    flat +
    '此时选 static。多动作、局部叠加、表情和换装优先白鹭龙骨。自动绑骨仅用手脚分开的透明正面人形 PNG，其他用已有分层或手绘动画，不用默认人形替换非人形。' +
    extras +
    '待机移动自动切换，单次动作用 wing.act，仅对白鹭龙骨查 wing.setAnimationLayers 和实际骨骼名。' +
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
