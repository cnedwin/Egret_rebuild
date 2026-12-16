import { type Play3DGame, type PlayThing3D } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import type { Content } from './content.ts';
import type { CombatEvent } from './rules.ts';
import type { Run } from './state.ts';
import { groundInk } from './groundInk.ts';
import { crowdView } from './crowdView.ts';
import { heroGesture, impactFor, strikeWindows } from './combatFeel.ts';
import { damageInk } from './damageInk.ts';
import { inkFlowers } from './inkFlowers.ts';
import { wingMotionView } from './wingMotionView.ts';
import { threatView } from './threatView.ts';
import { growthView } from './growthView.ts';
import { weaponView } from './weaponView.ts';
import { prepareSkyMark } from './skyMark.ts';
type Game = Play3DGame;
type Wing = WingContext<Game>;
export function combatView(g: Game, w: Wing, c: Content, run: Run, hero: PlayThing3D) {
  const calm = () => w.settings.values.calm || g.reducedMotion;
  const impactStrength = () => Math.max(0, w.tune<number>('impactStrength'));
  const crowd = crowdView(g,w,c,run);
  const threats = threatView(g,w,c,run);
  const motion = wingMotionView(g,w,c,run,hero);
  const gesture = heroGesture(c.weapons[c.characters[run.characterId].weapon].behavior === 'dart');
  const growth = growthView(g,w,c,run,hero);
  const weapons = weaponView(g,w,c,run);
  const ink = groundInk(g,w,run);
  let displayTime = 0, wallTime = 0, preparingFinale = false;
  const windows = strikeWindows(c.rules.hitWindowSeconds), flowers = inkFlowers(g,w,c);
  function readMarksAndActors() {
    ink.draw();
    crowd.draw(displayTime);
  }
  const digits = damageInk(g,w,c);
  return {
    ink,
    hideNumbers: digits.hide,
    hasMoyuRig: () => Boolean(motion.ringSocket()),
    finishImpact(dt:number,realDt:number) {
      displayTime+=dt;
      wallTime+=realDt;
      flowers.draw(dt,wallTime);
      crowd.draw(displayTime);
    },
    metrics() { return { ...crowd.metrics(), ...growth.metrics(), activeDamageLabels: digits.count }; },
    sample() { motion.sample(); weapons.sample(); },
    draw(dt: number, events: CombatEvent[], realDt = dt) {
      displayTime += dt;
      wallTime += realDt;
      if (!preparingFinale && run.tick >= c.bosses[0].second * c.rules.ticksPerSecond) {
        preparingFinale = true;
        void prepareSkyMark(w);
      }
      digits.advance(realDt);
      // On fast-forward, coalesce the presentation for one frame. The simulation still resolves every hit.
      const action = gesture(events, displayTime);
      if (action) w.act(hero, action);
      for (const e of events) {
        crowd.event(e, displayTime);
        motion.event(e, events);
        threats.event(e);
        growth.event(e);
        weapons.event(e);
        switch (e.kind) {
          case 'riposte':
          case 'hit':
            windows.hit(e,wallTime);
            break;
          case 'kill':
            flowers.bloom(e, Boolean(e.bossKind));
            break;
          case 'hurt':
            windows.hit(e,wallTime);
            digits.show(e, true);
            g.sfx.play('hurt');
            w.emitEvent('miss', w.text('arenaHp', { hp: run.hp, max: run.maxHp }));
            break;
        }
      }
      windows.flush(wallTime, event => digits.show(event,false), (amount, contact) => {
        if (contact.kind === 'riposte') {
          // Hold the silhouette without moving the lane under the player's thumb.
          g.hitStop(calm() ? c.rules.calmFreezeSeconds : c.impacts.at(-1)!.freeze);
          return;
        }
        const { shake, freeze } = impactFor(amount, calm(), c);
        if (shake > 0) g.shake(shake * impactStrength(), w.tune<number>('impactShakeSeconds'));
        g.hitStop(freeze);
        if (contact.kind === 'hit') motion.contact(contact);
      });
      flowers.draw(dt,wallTime);
      motion.draw(dt,displayTime);
      growth.draw(dt, motion.ringSocket());
      weapons.draw(dt);
      readMarksAndActors();
      threats.draw(dt);
    }
  };
}
