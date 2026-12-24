import { artSlot } from '../artSlot.ts';
import type { Graphics, PlayGame, PlayText, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { GearArt } from './gearArt.ts';
import { data } from '../data.ts';
import { completeMovementTutorial } from '../session.ts';
import { joystick } from '../input.ts';
import { xpNeeded } from '../rules.ts';
import { state } from '../state.ts';
import { W, H } from '../stage.ts';
import type { Reading, Readings } from './readings.ts';
import { lamplight, softSpot } from './softLight.ts';
import { edgeLayer, onStage } from './view.ts';

const paper = 0xfbeecb;
const copper = 0xf9bd61;
const glass = 0x8ef5e6;
const ink = 0x071c29;
type Run = NonNullable<typeof state.run>;

function write(label: PlayText | Reading, words: string) {
  if (label.text !== words) label.text = words;
}
/** A plate that is firm under the words and gone where it meets the open sea. */
function fade(g: Graphics, from: number, to: number, y: number, height: number, alpha = .9) {
  g.lineStyle().beginLinearGradientFill(from, 0, to, 0, [{ offset: 0, color: ink, alpha },
    { offset: .66, color: ink, alpha: alpha * .8 }, { offset: 1, color: ink, alpha: 0 }])
    .drawRect(Math.min(from, to), y, Math.abs(to - from), height).endFill();
  for (const line of [y, y + height - 1.2]) g.beginLinearGradientFill(from, 0, to, 0,
    [{ offset: 0, color: copper, alpha: .85 }, { offset: 1, color: copper, alpha: 0 }])
    .drawRect(Math.min(from, to), line, Math.abs(to - from), 1.2).endFill();
}

/** The readings of a voyage. They keep to the edges of the window, clear of a notch, and every word has a dark edge. */
export function makeFieldHud(game: PlayGame, wing: WingContext, initial: Run, art: GearArt, base: Sprite, readings: Readings) {
  const left = edgeLayer(game, wing, -1, -1, base), middle = edgeLayer(game, wing, 0, -1, base);
  const right = edgeLayer(game, wing, 1, -1, base), foot = edgeLayer(game, wing, 0, 1, base);
  const label = (words: string, x: number, y: number, size: number, color: number, layer: Sprite,
    align: 'left' | 'center' | 'right' = 'left', bold = true, family?: string) =>
    game.text(words, { layer, x, y, size, color, align, bold, ...(family && { fontFamily: family }),
      baseline: 'middle', retainLastText: true, stroke: size > 24 ? 4 : 3, strokeColor: 0x04121b });

  // Experience runs along the whole top edge of the window.
  const tide = game.sprite(undefined, base);
  game.sprite(g => {
    fade(g, 40, 330, 14, 55);
    g.beginFill(0x103f4b).lineStyle(2.4, copper).drawCircle(42, 42, 29).endFill()
      .lineStyle(1, glass, .6).drawCircle(42, 42, 25).endFill();
  }, left);
  const portrait = artSlot(wing,data.character.slot);
  if (portrait) {
    void game.image(portrait, { x: 42, y: 42, height: 48, layer: left }).catch(() => {});
  }
  label(data.character[wing.language], 82, 30, 21, paper, left);
  const hp = readings.add(left, 296, 30, 19, paper, 'right');
  const health = game.sprite(undefined, left);

  game.sprite(g => {
    g.lineStyle(1.2, copper, .8).beginLinearGradientFill(0, 9, 0, 68, [{ offset: 0, color: 0x0d2f3f, alpha: .95 },
      { offset: 1, color: ink, alpha: .84 }])
      .moveTo(356, 9).lineTo(604, 9).lineTo(588, 53).lineTo(572, 68)
      .lineTo(388, 68).lineTo(372, 53).lineTo(356, 9).endFill();
    for (const dx of [-1, 1]) {
      g.lineStyle(1, copper, .76).moveTo(480 + dx * 62, 28).lineTo(480 + dx * 96, 28).endFill();
      g.lineStyle().beginFill(copper).moveTo(480 + dx * 82, 23).lineTo(480 + dx * 87, 28)
        .lineTo(480 + dx * 82, 33).lineTo(480 + dx * 77, 28).lineTo(480 + dx * 82, 23).endFill();
    }
  }, middle);
  const time = label('', W / 2, 28, 30, 0xfff6dc, middle, 'center', true, 'monospace');
  const wave = label('', W / 2, 53, 17, copper, middle, 'center');

  game.sprite(g => fade(g, 868, 640, 12, 50), right);
  const level = label('', 858, 27, 20, glass, right, 'right');
  const xp = readings.add(right, 858, 48, 17, paper, 'right');

  // The charge of what is evolved. It hangs under the keeper, or under the health of the whale.
  const chargePanel=game.sprite(undefined,left);
  const chargeWords=label('',12,11,16,paper,chargePanel);
  let chargeKey='';
  function charges(run:Run){
    const entries=data.evolutions.filter(row=>row.chargeSeconds && run.charges[row.weapon]!==undefined);
    chargePanel.visible=entries.length>0;
    if(!entries.length)return;
    chargePanel.x=14;chargePanel.y=run.bossSpawned&&!run.bossDefeated?110:78;
    const key=entries.map(e=>e.id+Math.floor(run.charges[e.weapon]*3)).join('/');
    if(key===chargeKey)return;
    chargeKey=key;
    const g=chargePanel.graphics.clear();
    const width=entries.length===1?190:336,section=(width-20)/entries.length;
    fade(g,0,width+34,0,32,.86);
    write(chargeWords,entries.map(e=>e[wing.language]+(run.charges[e.weapon]+1e-7>=e.chargeSeconds?' ◆':'')).join('    ·    '));
    entries.forEach((e,i)=>{
      const from=12+i*section,room=section-8,ratio=Math.min(1,run.charges[e.weapon]/e.chargeSeconds);
      g.beginFill(0x3a5353).drawRoundRect(from,23,room,5,5).endFill();
      if(ratio>.02)g.beginLinearGradientFill(from,0,from+room,0,ratio>=1
        ? [{offset:0,color:0xff9a3c},{offset:1,color:0xffe9a4}]
        : [{offset:0,color:0x2b8f8c},{offset:1,color:glass}]).drawRoundRect(from,23,room*ratio,5,5).endFill();
    });
  }

  // The tools hang in one row at the foot: weapons first, then fittings, each with its rank.
  const belt = game.sprite(undefined, foot);
  const slots = new Map<string, { node: Sprite; rank: PlayText }>();
  function inventory(run:Run) {
    const rows = [
      ...Object.entries(run.owned).map(([id, rank]) => {
        const evolved = data.evolutions.find(e => e.id === run.evolved[id]);
        return { key: evolved?.id ?? id, slot: (evolved ?? data.weapons.find(e => e.id === id))?.slot, rank, kind: evolved ? 2 : 1 };
      }),
      ...Object.entries(run.passives).map(([id, rank]) =>
        ({ key: id, slot: data.passives.find(e => e.id === id)?.slot, rank, kind: 0 }))
    ].filter(row => row.slot);
    for (const { node } of slots.values()) node.visible = false;
    const gap = rows.some(row => !row.kind) ? 12 : 0, step = 41;
    let x = (step - rows.length * step - gap) / 2;
    for (const [i, row] of rows.entries()) {
      if (i && !row.kind && rows[i - 1].kind) x += gap;
      let slot = slots.get(row.key);
      if (!slot) {
        const node = game.sprite(undefined, belt);
        if (row.kind === 2) softSpot(game, node, lamplight, 38);
        game.sprite(g => {
          g.beginFill(row.kind === 2 ? 0x4b3820 : 0x0f2d3b, .92)
            .lineStyle(row.kind === 2 ? 2 : 1.2, row.kind ? copper : glass, row.kind === 2 ? 1 : .62)
            .drawRoundRect(-18, -18, 36, 36, 12).endFill();
        }, node);
        art.place(row.slot!, node, 0, 0, 29);
        slots.set(row.key, slot = { node, rank: label('', 17, 12, 17, row.kind ? 0xffe3a3 : glass, node, 'right') });
      }
      slot.node.visible = true;
      slot.node.x = x;
      write(slot.rank, row.kind === 2 ? '◆' : String(row.rank));
      x += step;
    }
    belt.x = W / 2;
    belt.y = H - 30;
  }

  const stats = game.sprite(g => fade(g, 14, 330, H - 42, 30, .84), edgeLayer(game, wing, -1, 1, base));
  label(data.map[wing.language], 25, H - 27, 17, paper, stats);
  const kills = readings.add(stats, 176, H - 27, 17, glass);
  const purse = game.sprite(g => fade(g, W - 14, W - 190, H - 42, 30, .84), edgeLayer(game, wing, 1, 1, base));
  const coins = readings.add(purse, W - 25, H - 27, 18, 0xffd98f, 'right');

  const guide = game.sprite(g => {
    for (const side of [-1, 1]) g.beginLinearGradientFill(0, 0, side * 330, 0, [{ offset: 0, color: ink, alpha: .9 },
      { offset: .6, color: ink, alpha: .74 }, { offset: 1, color: ink, alpha: 0 }])
      .drawRect(Math.min(0, side * 330), -21, 330, 42).endFill();
  }, base);
  guide.x = W / 2;
  const cue = label('', 0, 0, 21, paper, guide, 'center');
  const greeting=data.voiceLines.find(line=>line.id===initial.characterId+'-out')?.[wing.language]??'';
  const starter=data.weapons.find(w=>w.id===data.character.starter)!;
  // The stick is drawn once: under a finger only its two parts move.
  const stick = game.sprite(undefined, base);
  const rim = game.sprite(g => g.beginRadialGradientFill(0, 0, 48, [{ offset: 0, color: ink, alpha: .16 },
    { offset: 1, color: ink, alpha: .5 }]).lineStyle(1.6, glass, 0.8).drawCircle(0, 0, 48).endFill(), stick);
  const knob = game.sprite(g => g.beginRadialGradientFill(0, 0, 24, [{ offset: 0, color: 0xffe6a8 },
    { offset: .5, color: 0xf5ae48, alpha: .95 }, { offset: 1, color: 0xf5ae48, alpha: 0 }]).drawCircle(0, 0, 24).endFill(), stick);
  let oldMax = -1;
  let oldHp = -1, oldXp = -1, oldLevel = -1, oldTime = -1, oldKills = -1, oldCoins = -1;
  let gearVersion = '';
  let hints = initial.time < 6 && initial.distanceWalked < data.rules.tutorialDistance
    ? game.hints([{ action: wing.text('field.move'), key: wing.text('field.keys'),
      pad: wing.text('field.pad'), touch: wing.text('field.touch') }]) : null;
  let taught = initial.distanceWalked >= data.rules.tutorialDistance;

  /** Life and experience are drawn again only when one of them, or the window, has changed. */
  function bars(run: Run) {
    const ratio = Math.max(0, Math.min(1, run.hp / run.maxHp)), low = ratio < .3;
    const g = health.graphics.clear();
    g.beginFill(0x030d14, .92).lineStyle(1.4, copper, .75).drawRoundRect(81, 43, 215, 14, 12).endFill().lineStyle();
    if (ratio > .02) g.beginLinearGradientFill(0, 44, 0, 56, low
      ? [{ offset: 0, color: 0xffb09a }, { offset: .4, color: 0xf0573d }, { offset: 1, color: 0xa32c22 }]
      : [{ offset: 0, color: 0xffeab0 }, { offset: .4, color: 0xffb740 }, { offset: 1, color: 0xc96c1f }])
      .drawRoundRect(82.5, 44.5, Math.max(8, 212 * ratio), 11, 9).endFill();
    const { x, y, width } = game.screen, share = Math.min(1, run.xp / xpNeeded(run.level));
    const t = tide.graphics.clear().beginFill(0x04121b, .92).drawRect(x, y, width, 8).endFill();
    if (share <= 0) return;
    t.beginLinearGradientFill(x, 0, x + width * share, 0, [{ offset: 0, color: 0x14696f }, { offset: .7, color: 0x3fc9bb },
      { offset: 1, color: 0xd9fff5 }]).drawRect(x, y + 1, width * share, 5.5).endFill();
  }
  onStage(game, wing, () => { if (!base.isDisposed) bars(state.run ?? initial); });

  function update(run: Run) {
    if (run.distanceWalked >= data.rules.tutorialDistance && !taught) {
      taught = true;
    }
    if(taught)completeMovementTutorial(wing,run);
    if (hints && (taught || run.time > 9)) {
      hints.dispose();
      hints = null;
    }
    // The engine's own line of controls stands at the foot for the first steps. The readings there wait for it.
    stats.visible = belt.visible = !hints;
    guide.y = H - (hints ? 126 : 96);
    const life = Math.ceil(run.hp);
    if (oldMax !== run.maxHp || oldHp !== life || oldXp !== run.xp || oldLevel !== run.level) {
      oldMax=run.maxHp;oldHp = life; oldXp = run.xp; oldLevel = run.level;
      write(hp, wing.text('field.hp', { hp: life, max: run.maxHp }));
      hp.color = run.hp < run.maxHp * .3 ? 0xffa08a : paper;
      write(level, wing.text('field.level', { n: run.level }));
      write(xp, wing.text('field.xp', { n: run.xp, max: xpNeeded(run.level) }));
      bars(run);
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
      knob.x = held.dx; knob.y = held.dy;
      rim.scaleX = rim.scaleY = data.input.stickRadius / 48;
    }
  }
  update(initial);
  void art.ready.then(()=>{ if(base.parent){ for(const { node } of slots.values())game.remove(node);slots.clear();gearVersion='';update(initial);} });
  return { update, cover(covered:boolean){base.visible=!covered;if(covered){hints?.dispose();hints=null;}}, dim(ink:number){base.alpha=1-.83*ink;}, close() { hints?.dispose(); hints = null; } };
}
