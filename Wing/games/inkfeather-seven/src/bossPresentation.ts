import { isBossKind, type BossKind, type Content } from './content.ts';
import { localName, type Game, type Wing } from './data.ts';
import type { Enemy, Run } from './state.ts';
import type { CombatEvent } from './combat.ts';
import { music } from './sound.ts';
import { battleLayers } from './combatFeel.ts';
import { entranceFrame, presentationShot, type EntranceShot } from './bossEntrance.ts';

export type BossActor = Enemy & {kind: BossKind};

/** When fights overlap, the closest living boss owns both the health strip and the score. */
export function closestBoss(run: Run, c: Content): BossActor | undefined {
  let focus: BossActor | undefined, best = Infinity;
  for (const e of run.enemies) {
    if (!isBossKind(c, e.kind) || e.hp <= 0) continue;
    const distance = (e.x-run.x)**2 + (e.z-run.z)**2;
    if (distance < best) { focus = e as BossActor; best = distance; }
  }
  return focus;
}

/** Cues use real presentation time, independently of the deterministic 60 Hz battle clock. */
export function bossPresentation(g: Game, w: Wing, c: Content, r: Run,
  announce: (words: string, kind: 'boss', seconds: number) => void) {
  let score: BossKind | null | undefined;
  let entrance: { id: number; x: number; z: number; age: number; shot: EntranceShot } | undefined;
  // Two washes of diluted ink bleed inward from the paper edge: a wide one that thins out to nothing, and a narrow one
  // that keeps the faint tide line wet ink leaves where it dries. The central field stays open for play.
  const margin = g.sprite(p => {
    p.smoothing = 1.5;
    for (const side of [-1, 1]) {
      const edge = side < 0 ? 0 : 960;
      for (const [reach, dark, tide] of [[1.5, .54, 0], [.8, .34, .05]]) {
        const width = 118 * reach;
        p.beginLinearGradientFill(edge, 0, edge - side * width, 0, [
          { offset: 0, color: 0x0b141b, alpha: dark }, { offset: .45, color: 0x0b141b, alpha: dark * .42 },
          { offset: 1, color: 0x0b141b, alpha: tide }]).moveTo(edge, 0);
        for (let i = 0; i <= 36; i++) {
          const t = i / 36;
          const bleed = (28 + 98 * (2*t-1)**2 + 5*Math.sin(t*29+side) + 4*Math.sin(t*61-reach*4)) * reach;
          p.lineTo(edge-side*bleed, t*540);
        }
        p.lineTo(edge,540).lineTo(edge,0).endFill();
      }
    }
    p.beginFill(0x121b1c,.09).drawRect(0,0,960,540).endFill();
  },g.ui);
  margin.touchEnabled=false;
  margin.visible=false;
  g.ui.setChildIndex(margin,0);
  const layers = battleLayers(c.rules);
  let chime = 0, nextChime = 0;
  function changeScore(active: BossActor | undefined) {
    const next = active?.kind ?? null;
    if (next === score) return;
    if (next === null) music(g,'battle');
    else void g.music.play(c.bossByKind[next].score);
    score = next;
  }
  changeScore(closestBoss(r,c));
  return (dt: number, focus: BossActor | undefined, events: CombatEvent[]) => {
    changeScore(focus);
    let nearby = 0;
    for (const foe of r.enemies) {
      if (foe.hp > 0 && (foe.x-r.x)**2 + (foe.z-r.z)**2 <= c.rules.musicRadius ** 2 && ++nearby >= c.rules.musicNearby) break;
    }
    const high = layers(dt,nearby,r.combo,c.rules.comboThresholds[1]);
    // One 96 BPM arrangement stays on its beat: intensity opens its drum and
    // melody stems together. Bosses retain their own score through all waves.
    const battle = c.music.battle;
    const bossScore = focus && c.bossByKind[focus.kind].score;
    g.music.intensity = r.offers.length ? battle.choiceIntensity ?? battle.intensity :
      bossScore ? (focus?.bossPhase === 2 ? bossScore.phaseIntensity : bossScore.intensity) :
      high ? battle.highIntensity ?? battle.intensity : battle.intensity;
    for (const event of events) {
      if (!event.bossKind) continue;
      const kind = c.species[event.bossKind].behavior;
      if (event.kind === 'boss') {
        const shot = presentationShot(c.bossByKind[event.bossKind], w.autoplay);
        entrance = { id:event.id, x:event.x, z:event.z, age:0, shot };
        announce(localName(w,c.species[event.bossKind]),'boss',shot.seconds);
        g.sfx.play('boss');
      } else if (event.kind === 'bossPhase') {
        g.sfx.play('phaseCrack');
      } else if (event.kind === 'bossTell' && kind === 'reed') {
        g.sfx.play('reedBreath',{pitch:event.bossMove==='reedBack' ? 1.20 : 1});
      } else if (event.kind === 'bossTell' && event.bossMove === 'tileFan') {
        chime = 3;
        nextChime = 0;
      } else if (event.kind === 'bossStrike') {
        if (kind === 'reed') g.sfx.play('reedThud');
        else if (event.bossMove !== 'tileFan') g.sfx.play('inkBeat',{pitch:event.bossMove==='inkFan' ? 1.52 : .94});
      } else if (event.kind === 'bossKill') {
        if (kind === 'eave') chime = 0;
        g.sfx.play('bossFall');
      }
    }
    if (chime > 0 && (nextChime -= dt) <= 0) {
      g.sfx.play('tileChime',{pitch:[1.5,1.25,1][chime-1]});
      nextChime = chime === 3 ? .14 : .21;
      chime--;
    }
    if (r.outcome !== 'playing') {
      g.music.stop(.12);
      entrance=undefined;
    }
    if (!entrance) { margin.visible=false; return; }
    const actor = r.enemies.find(enemy => enemy.id === entrance!.id && enemy.hp > 0);
    const cue = entranceFrame(entrance.shot,entrance.age,Boolean(w.settings.values.calm || g.reducedMotion));
    const shot = { ...cue, x: actor?.x ?? entrance.x, z: actor?.z ?? entrance.z,
      remaining: entrance.shot.seconds - entrance.age };
    margin.x=g.screen.x; margin.y=g.screen.y;
    margin.scaleX=g.screen.width/960; margin.scaleY=g.screen.height/540;
    margin.visible=cue.ink>.001;
    margin.alpha=cue.ink;
    entrance.age+=dt;
    if (entrance.age>=entrance.shot.seconds) entrance=undefined;
    return shot;
  };
}
