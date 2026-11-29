// SPDX-License-Identifier: Apache-2.0
import {BOONS} from './original/rules/boons.mjs';
import {grade,tierName} from './original/rules/tiers.mjs';
import {aimPad,combatButtons,menuButtons,movePad} from './full-controls.mjs';

const titles={road:'雪夜山路',yard:'草料场',gate:'山门已开',boss:'山神庙',done:'第一回 完'};
const pageNames={help:'玩法',settings:'设置',bag:'行囊',pause:'暂停'};
const helpLines=[
  '左摇杆走位，右摇杆瞄准；松开瞄准，沿移动方向出枪。',
  '轻点出枪连击，按住蓄力；格挡迎击可弹反，再出枪反击。',
  '闪避离开预警，踏雪可突进，寒星攻远，枪意满时可施枪雨。',
  '靠近掉落物拾取，靠近火盆恢复。草料场过后一路向北。'
];
// These two original lessons refer to browser effects. Describe the warning drawn
// by the native view and keep the attack prompt inside the actual counter window.
function nativeHint(hint,game) {
  if (hint==='斜纹不可挡，闪避离开预警范围。') return '红色预警不可挡，闪避离开范围。';
  if (hint==='金环亮起，出枪接回马枪。') {
    const h=game.hero;
    return !game.cine && h.counter>0 && (h.state==='free' || h.state==='guard' || h.state==='glide')
      ? '现在出枪可接回马枪。' : undefined;
  }
  return hint;
}
export function fullHud({screen,panel,game,progress,summary,canContinue,loadout,duel,settings,speech,hint}) {
  let title='',lines=[],actions=[],stick=null,aimStick=null;
  const open=progress.open,tier=progress.tier;
  const overlay=screen!=='play' || Boolean(panel || game?.choice);
  const cinematic=!overlay && game?.cine>0;
  if (panel) {
    title=pageNames[panel];
    if (panel==='help') lines=helpLines;
    if (panel==='settings') {
      lines=['声音 '+(settings.sound?'开':'关')+'　音量 '+Math.round(settings.volume*100)];
      actions=[['sound',settings.sound?'关闭声音':'开启声音'],['quieter','音量减'],['louder','音量加']];
    }
    if (panel==='bag' && game) {
      const bag=game.bag;
      lines=['铜钱 '+game.coins+'　银 '+bag.silver+'　金创药 '+bag.salve+'　补酒 '+bag.tonic,
        '酒葫芦 '+game.hero.gourd+' / '+game.hero.maxGourd,
        '枪谱 '+(game.boons.map(id=>BOONS[id]?.name).filter(Boolean).join('、') || '暂无')];
    }
    actions.push(['back','返回']);
  } else if (screen==='title') {
    title='风雪山神庙';
    lines=['林冲提枪，自草料场上山。','第 '+tier+' 重　'+tierName(tier)+'　最高 '+open+' 重',
      '守场纪录　第 '+progress.wave+' 拨'+(progress.marks[tier]?'　最好评第 '+progress.marks[tier]:'')];
    actions=[['chapter','开始上山'],['yard','守草料场']];
    if (canContinue) actions.push(['continue','继续上回']);
    if (tier>1) actions.push(['tierDown','上一重']);
    if (tier<open) actions.push(['tierUp','下一重']);
    actions.push(['help','玩法'],['settings','设置']);
  } else if (screen==='pause') {
    title='暂停'; lines=['战斗已暂停。']; actions=[['back','继续战斗'],['bag','行囊'],['help','玩法'],['settings','设置'],['title','保存回标题']];
  } else if (screen==='result') {
    const yard=game.mode==='yard';
    title=yard?'守草料场':'第一回 完';
    lines=[yard?'守到第 '+game.wave+' 拨':'陆谦已败　第 '+game.tier+' 重'+(duel?'　再战':'　评第 '+grade(summary).mark),
      '用时 '+Math.floor(summary.time)+' 秒　倒地 '+summary.falls+'　击倒 '+summary.kills,
      '弹反 '+summary.parries+'　回马枪 '+summary.ripostes+'　受伤 '+summary.hurts];
    if (!yard && !duel && open>game.tier) actions.push(['climb','再上一重']);
    if (!yard && loadout) actions.push(['temple','再战陆谦']);
    actions.push(yard?['yard','再守一场']:['chapter','重走山路'],['title','回标题']);
  } else if (game.choice) {
    title='选读枪谱';
    lines=game.choice.options.map((id,index)=>(index+1)+'　'+BOONS[id].name+'　'+BOONS[id].text);
    actions=game.choice.options.map((id,index)=>['pick'+index,BOONS[id].name]);
  } else {
    title=game.mode==='yard'?'守草料场　第 '+game.wave+' 拨':titles[game.stage];
    if (game.mode==='chapter' && game.stage==='yard') title+='　第 '+(game.party+1)+' 拨';
    if (game.stage==='boss') title+='　陆谦　第 '+game.boss.phase+' 段';
    if (game.hero.state==='dead') title='倒在雪里';
    const message=speech || nativeHint(hint,game);
    if (message) lines=[message];
    else if (game.stage==='gate') lines=['穿过山门，向北上山。'];
    if (cinematic && game.stage==='road') title=game.time>=1.15?'风雪山神庙　第一回':'';
    if (!cinematic) { stick=movePad; aimStick=aimPad; }
  }
  const mood=screen==='title' || (game?.stage==='road' && game.cine>0)?'title':game?.stage==='boss'?'boss'+game.boss.phase:game?.stage==='done'?'end':game?.stage??'title';
  return {screen,overlay,audioPaused:screen==='pause' || Boolean(panel),title,lines,buttons:cinematic?[combatButtons[0]]:stick?combatButtons:menuButtons(actions),stick,aimStick,mood,settings};
}
