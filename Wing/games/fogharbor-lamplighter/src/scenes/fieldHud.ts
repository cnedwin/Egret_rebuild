import { artSlot } from '../artSlot.ts';
import type { PlayGame, PlayText, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { GearArt } from './gearArt.ts';
import { data } from '../data.ts';
import { completeMovementTutorial } from '../session.ts';
import { joystick } from '../input.ts';
import { xpNeeded } from '../rules.ts';
import { state } from '../state.ts';
import { W, H } from '../stage.ts';

const paper = 0xf4e6c2;
const copper = 0xd3a361;
const glass = 0x9edbcd;
const ink = 0x0b1b22;
type Run = NonNullable<typeof state.run>;

function write(label: PlayText, words: string) {
  if (label.text !== words) label.text = words;
}

export function makeFieldHud(game: PlayGame, wing: WingContext, initial: Run, art:GearArt) {
  const base = game.sprite(undefined, game.ui);
  const label = (words: string, x: number, y: number, size: number, color = paper,
    align: 'left' | 'center' | 'right' = 'left', family = 'sans-serif', layer = base) =>
    game.text(words, { layer, x, y, size:Math.max(size,21), color, align, fontFamily: family,
      baseline: 'middle', retainLastText: true });

  game.sprite(g => {
    // Cut corners, oxidised edges and engraved dividers imitate a brass tide instrument.
    g.beginFill(ink, 0.96).lineStyle(1, copper, 0.58)
      .moveTo(12, 13).lineTo(289, 13).lineTo(281, 54).lineTo(271, 54)
      .lineTo(267, 76).lineTo(65, 76).lineTo(59, 66).lineTo(12, 66).lineTo(12, 13).endFill();
    g.beginFill(0x22383a).lineStyle(1, copper, 0.8).drawCircle(39, 39, 21).endFill();
    g.lineStyle(1, copper, 0.23).moveTo(66, 33).lineTo(229, 33).endFill();
    g.beginFill(ink, 0.96).lineStyle(1, copper, 0.65)
      .moveTo(358, 9).lineTo(602, 9).lineTo(595, 53).lineTo(587, 64)
      .lineTo(373, 64).lineTo(365, 53).lineTo(358, 9).endFill();
    g.lineStyle(1, copper, 0.5).moveTo(426, 13).lineTo(534, 13).endFill();
    g.lineStyle(1, copper, 0.45).moveTo(431, 40).lineTo(529, 40).endFill();
    for (const x of [422, 538]) g.beginFill(copper).lineStyle().drawCircle(x, 14, 1.3).endFill();
    g.beginFill(ink, 0.91).lineStyle(1, copper, 0.4)
      .moveTo(729, 13).lineTo(865, 13).lineTo(865, 60).lineTo(739, 60)
      .lineTo(729, 50).lineTo(729, 13).endFill();
    g.beginFill(ink, 0.9).lineStyle().drawRect(0, 0, 868, 6).endFill();
  }, base);
  const portrait = artSlot(wing,data.character.slot);
  if (portrait) {
    void game.image(portrait, { x: 39, y: 42, height: 41, layer: base }).catch(() => {});
  }
  label(data.character[wing.language], 69, 24, 16);
  const hp = label('', 272, 24, 17, paper, 'right', 'monospace');
  const belt=new Map<string,Sprite>();
  const ranks=new Map<string,PlayText>();
  function inventory(run:Run) {
    for(const [group,owned] of [run.owned,run.passives].entries()) {
      Object.entries(owned).forEach(([id,rank],i)=>{
        const evolved=!group && data.evolutions.find(e=>e.id===run.evolved[id]);
        const key=evolved?evolved.id:id;
        if(evolved && belt.get(id))belt.get(id)!.visible=false;
        let slot=belt.get(key);
        if(!slot) {
          const entry=evolved || data.upgrades.find(e=>e.id===id);
          if (!entry) return;
          slot=game.sprite(undefined,base);
          art.place(entry.slot,slot,0,0,18);
          belt.set(key,slot);
          ranks.set(key,label('',7,4,10,group?glass:paper,'left','monospace',slot));
        }
        slot.x=73+(group*data.rules.weaponSlots+i)*26;slot.y=62;
        write(ranks.get(key)!,evolved?'◆':String(rank));
      });
    }
  }
  const chargePanel=game.sprite(undefined,base);
  const chargeWords=label('',11,10,12,paper,'left','sans-serif',chargePanel);
  let chargeKey='';
  function charges(run:Run){
    const entries=data.evolutions.filter(row=>row.chargeSeconds && run.charges[row.weapon]!==undefined);
    chargePanel.visible=entries.length>0;
    if(!entries.length)return;
    chargePanel.x=14;chargePanel.y=run.bossSpawned&&!run.bossDefeated?111:81;
    const key=entries.map(e=>e.id+Math.floor(run.charges[e.weapon]*3)).join('/');
    if(key===chargeKey)return;
    chargeKey=key;
    const g=chargePanel.graphics.clear();
    const width=entries.length===1?184:328,section=(width-16)/entries.length;
    g.lineStyle(1,0x927b54,.7).beginFill(ink,.93).moveTo(0,0).lineTo(width,0)
      .lineTo(width-5,26).lineTo(5,26).lineTo(0,0).endFill();
    chargeWords.text=entries.map(e=>e[wing.language]+(run.charges[e.weapon]+1e-7>=e.chargeSeconds?' ◆':'')).join('    ·    ');
    entries.forEach((e,i)=>{
      const left=8+i*section,ratio=Math.min(1,run.charges[e.weapon]/e.chargeSeconds);
      g.lineStyle().beginFill(0x394d4b).drawRect(left,19,section-4,3).endFill()
        .beginFill(ratio>=1?0xffd47e:glass).drawRect(left,19,(section-4)*ratio,3).endFill();
    });
  }
  const level = label('', 854, 25, 14, glass, 'right');
  const xp = label('', 854, 46, 13, paper, 'right');
  const time = label('', W / 2, 27, 25, paper, 'center', 'monospace');
  const wave = label('', W / 2, 50, 11, copper, 'center');
  const bars = game.sprite(undefined, base);
  const stats = game.sprite(g => {
    g.beginFill(ink, 0.86).lineStyle(1, copper, 0.38)
      .moveTo(14, H - 38).lineTo(312, H - 38).lineTo(302, H - 12)
      .lineTo(14, H - 12).lineTo(14, H - 38).endFill();
    g.lineStyle(1, copper, 0.45).moveTo(192, H - 33).lineTo(192, H - 17).endFill();
  }, base);
  label(data.map[wing.language], 24, H - 25, 13, paper, 'left', 'serif', stats);
  const kills = label('', 201, H - 25, 12, glass, 'left', 'sans-serif', stats);
  const purse = game.sprite(g => {
    g.beginFill(ink,0.88).lineStyle(1,copper,0.38)
      .drawRoundRect(-117,-13,117,26,4).endFill();
  },base);
  purse.x = W - 15; purse.y = H - 25;
  const coins = label('',-10,0,13,copper,'right','sans-serif',purse);
  const guide = game.sprite(g => {
    g.beginFill(ink, 0.88).drawRoundRect(-310,-16,620,32,6).endFill();
  }, base);
  guide.x = W / 2;
  guide.y = H - 84;
  const cue = label('', 0, 0, 14, paper, 'center', 'sans-serif', guide);
  const greeting=data.voiceLines.find(line=>line.id===initial.characterId+'-out')?.[wing.language]??'';
  const starter=data.weapons.find(w=>w.id===data.character.starter)!;
  const stick = game.sprite(undefined, base);
  let oldHp = -1, oldXp = -1, oldLevel = -1, oldTime = -1, oldKills = -1, oldCoins = -1;
  let gearVersion = '';
  let hints = initial.time < 6 && initial.distanceWalked < data.rules.tutorialDistance
    ? game.hints([{ action: wing.text('field.move'), key: wing.text('field.keys'),
      pad: wing.text('field.pad'), touch: wing.text('field.touch') }]) : null;
  let taught = initial.distanceWalked >= data.rules.tutorialDistance;

  function update(run: Run) {
    if (run.distanceWalked >= data.rules.tutorialDistance && !taught) {
      taught = true;
    }
    if(taught)completeMovementTutorial(wing,run);
    if (hints && (taught || run.time > 9)) {
      hints.dispose();
      hints = null;
    }
    stats.visible = !hints;
    const health = Math.ceil(run.hp);
    if (oldHp !== health || oldXp !== run.xp || oldLevel !== run.level) {
      oldHp = health; oldXp = run.xp; oldLevel = run.level;
      const target = xpNeeded(run.level);
      write(hp, wing.text('field.hp', { hp: health, max: run.maxHp }));
      write(level, wing.text('field.level', { n: run.level }));
      write(xp, wing.text('field.xp', { n: run.xp, max: target }));
      const g = bars.graphics.clear();
      g.beginFill(0x374441).drawRect(69, 39, 159, 7).endFill();
      const ratio = Math.max(0, run.hp / run.maxHp);
      if (ratio > 0) g.beginFill(ratio < 0.3 ? 0xef785f : 0xd8a95a)
        .drawRect(69, 39, 159 * ratio, 7).endFill();
      g.lineStyle(1, ink, 0.85);
      for (let x = 1; x < 10; x++) g.moveTo(69 + x * 15.9, 39).lineTo(69 + x * 15.9,46);
      g.endFill().lineStyle();
      if (run.xp > 0) g.beginFill(glass).drawRect(0, 1, 868 * Math.min(1,run.xp / target), 3).endFill();
    }
    const seconds = Math.max(0, Math.ceil(data.rules.duration - run.time));
    if (oldTime !== seconds) {
      oldTime = seconds;
      write(time, wing.text('field.time', { m: String(Math.floor(seconds / 60)).padStart(2,'0'),
        s: String(seconds % 60).padStart(2,'0') }));
      write(wave, wing.text('field.wave', { n: run.wave, name:data.waves[run.wave-1][wing.language] }));
    }
    if (oldKills !== run.kills) {
      oldKills = run.kills;
      write(kills, wing.text('field.kills', { n: run.kills }));
    }
    if (oldCoins !== run.coins) {
      oldCoins = run.coins;
      purse.visible = run.coins > 0;
      write(coins,wing.text('field.coins',{ n: run.coins }));
    }
    charges(run);
    const version=JSON.stringify([run.owned,run.passives,run.evolved]);
    if (gearVersion!==version) {gearVersion=version;inventory(run);}
    const message = run.reviveProtectionLeft>0 ? wing.text('rescueShield',{seconds:Math.ceil(run.reviveProtectionLeft)}) :
      run.time < 1.65 ? greeting :
      run.time < 8 && run.kills === 0 ? wing.text('field.auto',{name:starter[wing.language]}) :
      run.time < 12 && run.level === 1 && run.xp === 0 && run.gems.length ? wing.text('field.pickup') : '';
    guide.visible = !!message;
    if (message) write(cue, message);
    const held = joystick();
    stick.visible = held.active;
    if (held.active) {
      stick.x = held.x; stick.y = held.y;
      const g = stick.graphics.clear().beginFill(ink, 0.30).lineStyle(1.4, glass, 0.78)
        .drawCircle(0,0,data.input.stickRadius).endFill();
      g.beginFill(glass,0.35).lineStyle(1,copper,0.8).drawCircle(held.dx,held.dy,13).endFill();
    }
  }
  update(initial);
  void art.ready.then(()=>{ if(base.parent){ for(const slot of belt.values())game.remove(slot);belt.clear();ranks.clear();gearVersion='';update(initial);} });
  return { update, cover(covered:boolean){base.visible=!covered;if(covered){hints?.dispose();hints=null;}}, dim(ink:number){base.alpha=1-.83*ink;}, close() { hints?.dispose(); hints = null; } };
}
