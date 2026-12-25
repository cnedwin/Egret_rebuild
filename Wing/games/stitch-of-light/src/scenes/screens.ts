import { rigActor, type Rig } from './puppet-rig.ts';
import { billRods, lining, salute } from './performer.ts';
import { bill, casting, trefoils } from './playbill.ts';
import type { PlayButton, PlayGame, PlayText } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { actLabel, content,ultimateOf } from '../data.ts';
import { rows } from '../content.ts';
import { bestStarsTotal } from '../ratings.ts';
import { talentStats } from '../talents.ts';
import { sealRow } from './seals.ts';
import { morningCity } from './city.ts';
import { paperGlyph } from './paper-glyph.ts';
import { music } from '../audio.ts';
import { bindCredits } from '../credits.ts';
import { changeSet, smallPrint } from './curtain-art.ts';
import { currentLevel, restore, selectHero, snapshot, startRun, state } from '../state.ts';
import { band, board, box, button, cream, gold, ink, label, lampColor, lampLight, line, mark, notice, page, passage, puppet, rim, sidebar, stage,
  theme, told, troupeName, wine } from './chrome.ts';
import { paperUi } from './paper-ui.ts';
import { sceneCards } from './scene-cards.ts';
import { onScreen, safeEdges } from './screen-fit.ts';
export { theme } from './chrome.ts';

interface Bilingual { nameZh: string; nameEn: string }
type SceneUpdate = (seconds: number) => void;
let updateScene: SceneUpdate = () => {};
let navigating = false;
export let finaleVisible = false;
let talentReturn = 'map';
type Cue = 'cast' | 'map' | 'talents' | 'back' | 'enter' | 'forward';
let controls: Partial<Record<Cue, () => void>> = {};
let mapChoice = '';
let draftHero = '';
let stampedReceipt: typeof state.lastRating = null;
export function menuControl(cue: Cue) {
  const action = controls[cue];
  if (navigating || !action) return false;
  action();
  return true;
}
const localized = (w: WingContext, row: Bilingual) => w.language === 'en' ? row.nameEn : row.nameZh;
const savedSlot = (w: WingContext) => w.autoplay ? 'preview' : 'auto';
const heroIndex = () => Math.max(0, content.heroes.findIndex(h => h.id === state.heroId));

function go(w: WingContext, scene: string, ready?: Promise<void>) {
  if (navigating) return;
  navigating = true;
  const change = () => w.scenes.goto(scene);
  void (ready ? ready.then(change,change) : change()).finally(() => { navigating = false; });
}

export function saveGame(w: WingContext): boolean {
  const saved = w.progress.save(savedSlot(w), snapshot());
  if (!saved) w.ui.toast(w.text('saveError'));
  return saved;
}

export function setupPause(w: WingContext, game: PlayGame) {
  w.pause.items([{ text: w.text('saveExit'), leave: true, tap() {
    if (!saveGame(w)) return;
    w.pause.close();
    go(w, 'title');
  } }]);
  // Wing mounts its pause button after this scene's setup, 48 by 48 in the layer of the controls. It moves to the page of
  // the stage, so that it goes out of focus with it, and wears a board, a seal and a word. Its touch area grows with it.
  game.after(0, () => {
    if (w.scenes.current !== 'level') return;
    for (let i = 0; i < game.ui.numChildren; i++) {
      const button = game.ui.getChildAt(i) as PlayButton;
      if (button.label?.text !== 'II') continue;
      const size = theme.height.secondary, scale = size / 48;
      page(game).addChild(button);
      button.scaleX = button.scaleY = scale;
      const face = game.sprite(g => board(g, -size / 2, -size / 2, size, size, 16), button);
      face.scaleX = face.scaleY = 1 / scale;
      paperGlyph(game, w, face, 'ui-marks', 6, 0, -11, 38);
      label(game, w.text('pauseStage'), 0, 22, theme.font.caption, cream, 'center', false, face);
      button.label.visible = false;
      onScreen(() => {
        const { right, top } = safeEdges(game);
        button.x = right - 14 - size / 2; button.y = top + 12 + size / 2;
      });
      return;
    }
  });
}

function openCurtain(game: PlayGame, w: WingContext) {
  const place=currentLevel().place;
  go(w,'level',changeSet(game,w,place==='place-drying'?'stage-back':place));
}

function resume(game: PlayGame, w: WingContext) {
  if (navigating) return;
  const saved = w.progress.load(savedSlot(w));
  if (saved && restore(saved)) {
    if(state.outcome==='playing') openCurtain(game,w);
    else go(w,'result');
  }
}

function openRun(game: PlayGame, w: WingContext, heroId: string, levelId: string) {
  if (navigating) return;
  const ordinal = content.levels.findIndex(row => row.id === levelId);
  if (ordinal < 0 || (ordinal > 0 && !state.clearedIds.includes(content.levels[ordinal - 1].id))) return;
  draftHero = heroId;
  startRun(heroId, state, levelId);
  saveGame(w);
  w.commercial.track('level_start', { level: ordinal + 1, levelId, hero: heroId, seconds: 0, score: 0 });
  openCurtain(game,w);
}

const confirm = (g: PlayGame) => g.keys.pressed('enter', 'space', 'pad:a');

function nextLevel() {
  const current = content.levels.findIndex(l => l.id === state.levelId);
  return current >= 0 ? content.levels[current + 1] : undefined;
}
function advanceResult(game: PlayGame,w: WingContext) {
  if (state.outcome === 'lost') { openRun(game,w, state.heroId, state.levelId); return; }
  const next = nextLevel();
  if (next) { mapChoice = next.id; go(w, 'map'); }
  else go(w, 'end',changeSet(game,w,'ending-city'));
}
const cancel = (g: PlayGame) => g.keys.pressed('escape', 'backspace', 'pad:b');
const horizontal = (g: PlayGame) => +g.keys.pressed('right', 'd', 'pad:right') - +g.keys.pressed('left', 'a', 'pad:left');
const vertical = (g: PlayGame) => +g.keys.pressed('down', 's', 'pad:down') - +g.keys.pressed('up', 'w', 'pad:up');
const wrap = (i: number, count: number) => (i % count + count) % count;

/** A tab/shoulder press takes focus from the cast or the map to its bottom actions.
 * The action remains available through its original named touch target. */
function actionStrip(game: PlayGame, actions: {x: number; y: number; width: number; run: () => void}[]) {
  const marker = game.sprite(undefined, page(game));
  let index = -1;
  function move(step: number) {
    index = index < 0 ? 0 : wrap(index + step, actions.length);
    const item = actions[index];
    marker.x = item.x; marker.y = item.y;
    marker.graphics.clear().lineStyle(3, cream, 1).moveTo(-item.width / 2 + 10, -21)
      .lineTo(-item.width / 2 + 5, -21).lineTo(-item.width / 2 + 5, 21).lineTo(-item.width / 2 + 10, 21)
      .moveTo(item.width / 2 - 10, 21).lineTo(item.width / 2 - 5, 21).lineTo(item.width / 2 - 5, -21)
      .lineTo(item.width / 2 - 10, -21);
    game.sfx.play('select');
  }
  return () => {
    if (game.keys.pressed('tab', 'pad:r1')) { move(1); return true; }
    if (game.keys.pressed('pad:l1')) { move(-1); return true; }
    if (index < 0) return false;
    const dx = horizontal(game);
    if (dx) { move(dx); return true; }
    if (confirm(game)) { game.sfx.play('click'); actions[index].run(); return true; }
    if (cancel(game) || vertical(game)) { index = -1; marker.graphics.clear(); return true; }
    return false;
  };
}

function title(game: PlayGame, w: WingContext) {
  stage(game, w);
  music(game, 'overture');
  const en = w.language === 'en';
  const first = w.text('title');
  const titleWords = en ? first.split(' ') : [...first];
  const halves = [titleWords.slice(0, 2), titleWords.slice(2)].map(p => p.join(en ? ' ' : ''));
  if (en) {
    const company = label(game,w.text('company'),150,105,21,gold,'center');
    company.scaleX = Math.min(1,210/Math.max(1,company.width));
  } else troupeName(game,w,103);
  line(game, 65, 128, 236);
  // The title is lit from behind: the glow follows the letters, and one filter holds both lines.
  const crest = game.sprite(undefined, page(game));
  label(game, halves[0], 147, en ? 168 : 181, en ? 46 : 74, cream, 'center', true, crest);
  label(game, halves[1], 150, en ? 228 : 255, en ? 45 : 74, cream, 'center', true, crest);
  crest.renderEffect = { glow: { color: 0xff8a2b, blur: 14, strength: 1.5, alpha: .95 } };
  // The lead's entrance line, between the title and the rule below it.
  const quote = passage(game, w, '', 149, 322, 236, 64, theme.font.caption, cream, { lineSpacing: 1 });
  const voices = rows<{id: string; zh: string; en: string}>(w, 'voices');
  line(game, 77, 356, 221);
  const sceneName = label(game, '', 149, 378, en ? 17 : 19, gold, 'center');

  // The lamp behind the silk stays lit as the player changes actors. Its light is added to the cloth, so the weave shows
  // through; the casts move before it on separate rods, and all three silhouettes are replaceable artwork.
  const lamp = lampLight(game, page(game), 596, 236, 300, 235, .46, lampColor);
  const flame = lampLight(game, page(game), 596, 228, 150, 150, .42, 0xffd2b0);
  // Keep the original stencil untouched. The low shadow and control rods
  // follow each carriage, while its touch target stays on the destination peg.
  const rods = content.heroes.map(() => game.sprite(g => {
    g.beginFill(0x7b2c10,.13).drawEllipse(-109,145,214,12).endFill();
  }, page(game)));
  const motes = game.reducedMotion ? [] : Array.from({length:18}, (_,i) => {
    const r = i%3 ? 1 : 1.7;
    return game.sprite(g => g.beginFill(cream).drawEllipse(-r,-r,r*2,r*1.4).endFill(),page(game));
  });
  // The light shines past the edges of the leather, as in the scenes. The three share one filter.
  const cast = game.sprite(undefined, page(game));
  cast.renderEffect = rim;
  const actors = content.heroes.map(h =>
    puppet(game, w, h.slot, 595, 244, 275, 337, localized(w, h), undefined, cast));
  const plates=rows<Rig>(w,'rigs');
  const greetings=actors.map((p,i)=>{
    const rig=plates.find(row=>row.id===content.heroes[i].slot);
    const steer=billRods(game,rods[i],rig?.style==='weight');
    steer();
    if(!rig || game.reducedMotion)return;
    const fit=rigActor(game,w,p.actor,rig,275,337,true);
    if(rig.style==='weight')lining(game,fit);
    return {fit,rig,steer};
  });
  // The art travels on rods. Its three touch areas stay on separate pegs during the tween.
  const pegs = [597, 792, 402];
  const picks = content.heroes.map((hero,i) => {
    const hit = game.sprite(g => g.beginFill(ink,.001).drawRect(-83,-100,166,200).endFill(),page(game));
    hit.y = 255;
    game.onTap(hit, () => choose(i,true), { name: localized(w,hero) });
    return hit;
  });
  let selected = Math.max(0, content.heroes.findIndex(h => h.id === (draftHero || state.heroId)));
  const tabs = content.heroes.map(() => label(game, '', 0, 0, 18, ink, 'center', true));
  const bow = bill(game,w);
  const stats = label(game, '', 317, 405, 20, ink, 'left', true);
  const move = label(game, '', 317, 428, 19, wine);
  casting(game,w,direction=>choose(selected+direction,true));
  const foot = 361;
  let elapsed = 0;
  let entrance = 0;
  function choose(index: number, animate: boolean) {
    entrance = animate ? .42 : 0;
    selected = wrap(index, actors.length);
    const h = content.heroes[selected];
    draftHero = h.id;
    if (!state.levelId) selectHero(h.id);
    if (animate) {
      game.sfx.play('select');
    }
    actors.forEach((pu, i) => {
      const ordering = wrap(i - selected, actors.length);
      // The top scrollwork hangs below the proscenium. Leave room for the largest headdress and lifted sleeve.
      const scale = ordering === 0 ? .85 : .54;
      rods[i].visible = pu.frame.visible = tabs[i].visible = ordering < 3;
      const x = pegs[ordering % 3];
      picks[i].visible = ordering < 3;
      picks[i].x = x;
      const standingLine = foot - (ordering === 0 ? 0 : 25);
      const y = standingLine - 168 * scale;
      const target = { x, y, scaleX: scale, scaleY: scale, alpha: ordering === 0 ? 1 : .73 };
      if (animate && !game.reducedMotion) game.tween(pu.frame).to(target, .20, 'quadOut');
      else Object.assign(pu.frame, target);
      Object.assign(rods[i],{x:pu.frame.x,y:pu.frame.y,scaleX:pu.frame.scaleX,
        scaleY:pu.frame.scaleY,alpha:pu.frame.alpha});
      tabs[i].text = localized(w, content.heroes[i]);
      tabs[i].x = x;
      tabs[i].y = standingLine + 13;
      tabs[i].alpha = ordering === 0 ? 1 : .72;
    });
    w.act(actors[selected].actor, animate ? 'attack' : 'idle');
    const attributes = talentStats(h.id, bestStarsTotal(state));
    stats.text = w.text('heroInfo', { hp: attributes.hp, speed: attributes.speed });
    move.text = w.text('heroMove', { name: localized(w,ultimateOf(h.ultimateId)) });
    stats.scaleX = Math.min(1,342/Math.max(1,stats.width));
    move.scaleX = Math.min(1,342/Math.max(1,move.width));
    const voice = voices.find(row => row.id === 'voice-' + h.id + '-enter');
    const words = voice ? (en ? voice.en : voice.zh) : '';
    quote.set({ text: words });
  }
  choose(selected, false);
  line(game, 310, 388, 886, ink, .35);
  const stored = w.autoplay ? null : w.progress.load<ReturnType<typeof snapshot>>('auto');
  const savedHeroId = stored?.run?.heroId;
  const canContinue = () => !!savedHeroId && content.heroes[selected].id === savedHeroId;
  const begin = () => {
    if (canContinue()) resume(game, w);
    else openRun(game,w, content.heroes[selected].id, content.levels[0].id);
  };
  const actionName = () => w.text(canContinue() ? 'continueShow' : 'start');
  const playbillLine = () => w.text('stageTag', {
    act:actLabel(canContinue() ? currentLevel() : content.levels[0],w.language),
    name: localized(w, canContinue() ? currentLevel() : content.levels[0])
  });
  sceneName.text = playbillLine();
  let primary: ReturnType<typeof button> | undefined;
  band(game, 449, 'foot');
  game.sprite(g=>{
    for(const x of [233,436,637]) {
      g.lineStyle(1,gold,.54).moveTo(x,476).lineTo(x+6,487).lineTo(x,498)
        .lineTo(x-6,487).lineTo(x,476);
      g.beginFill(gold,.82).drawCircle(x,487,1.8).endFill();
    }
  },page(game));
  passage(game, w, w.text('openingGoal'), 149, 414, 258, 56, theme.font.caption);
  // The light under the key of the show: the one place of the title to go to.
  const call = lampLight(game, page(game), 803, 489, 210, 84, .8, 0xffa52e);
  controls = { cast: () => choose(selected + 1, true), map: () => go(w, 'map'), enter: begin };
  const strip = actionStrip(game, [
    { x: 803, y: 489, width: 246, run: begin },
    { x: 131, y: 487, width: 154, run: () => go(w, 'map') }
  ]);
  game.after(0, () => {
    if (w.scenes.current !== 'title') return;
    button(game, w, w.text('map'), 131, 487, 154, () => go(w, 'map'));
    primary = button(game, w, actionName(), 803, 489, 246, begin, true);
    trefoils(game,primary);
    for (const [x, words, open] of [[336, en ? 'Settings' : '设置', w.settings.open], [536, en ? 'Credits' : '制作人员', w.credits]] as const)
      w.ui.button(words, { x, y: 487, width: 166, role: 'text', size: theme.font.caption, layer: page(game) },
        () => { game.sfx.play('click'); open(); });
  });
  updateScene = dt => {
    elapsed += dt;
    if (strip()) return;
    const dx = horizontal(game);
    if (dx) choose(selected + dx, true);
    if (primary && primary.text !== actionName()) primary.text = actionName();
    const line = playbillLine();
    if (sceneName.text !== line) sceneName.text = line;
    actors.forEach((p, i) => {
      const greeting=greetings[i];
      const bow = !game.reducedMotion && i===selected ? Math.sin(entrance/.42*Math.PI) : 0;
      greeting?.fit.update(elapsed,bow>.015);
      if (game.reducedMotion) return;
      if (greeting?.fit.matched) salute(greeting.fit,greeting.rig,greeting.fit.active?bow:0);
      const step = Math.floor(elapsed * 14) / 14;
      const whole=greeting?.fit.active?0:bow;
      p.actor.rotation = Math.sin(step * 1.6 + i * .74) * (i === selected ? .85 : .35) - whole*3;
      p.actor.y = -whole*6;
      const rod = rods[i];
      rod.x=p.frame.x; rod.y=p.frame.y;
      rod.scaleX=p.frame.scaleX; rod.scaleY=p.frame.scaleY;
      rod.alpha=p.frame.alpha; rod.rotation=p.actor.rotation*.48;
      greeting?.steer(greeting.fit);
    });
    entrance = Math.max(0,entrance-dt);
    bow(entrance);
    if (!game.reducedMotion) {
      lamp.alpha=.87+.08*Math.sin(elapsed*2.3)+.04*Math.sin(elapsed*5.6);
      flame.alpha=.82+.12*Math.sin(elapsed*3.1+1)+.06*Math.sin(elapsed*7.7);
      call.alpha=.75+.25*Math.sin(elapsed*2.6);
    }
    motes.forEach((m,i)=>{
      const u=(elapsed*(.064+.012*(i%3))+i*.383)%1;
      m.x=306+(i*127)%562+Math.sin(u*6+i)*10;
      m.y=347-u*256;
      m.alpha=Math.sin(u*Math.PI)*.72;
    });
    if (confirm(game)) begin();
    else if (game.keys.pressed('m', 'pad:y')) go(w, 'map');
    else if (game.keys.pressed('g', 'pad:start')) w.settings.open();
    else if (game.keys.pressed('c', 'pad:x')) w.credits();
  };
}

function mapScreen(game: PlayGame, w: WingContext) {
  stage(game, w);
  music(game, 'overture');
  const bill = content.levels;
  // Once all nine are cleared, the curtain call's button stands over the company's name (its foot at y 96).
  const canRevisit = bill.every(row => state.clearedIds.includes(row.id));
  sidebar(game, w, w.text('map'), [
    ...told(w, 'starTotal', { n: bestStarsTotal(state), m: bill.length * 3 }, gold), '\n',
    ...told(w, 'completion', { n: state.clearedIds.length, m: bill.length }, gold)
  ], canRevisit ? 97 : 0);
  let index = 0;
  let enterButton: ReturnType<typeof button> | undefined;
  function availability(i: number) {
    const row = bill[i];
    if (state.clearedIds.includes(row.id)) return 'cleared';
    if (i === 0 || state.clearedIds.includes(bill[i - 1].id)) return 'available';
    return row.act !== bill[i - 1].act ? 'needActBoss' : 'needPrevious';
  }
  const isOpen = (i: number) => availability(i) === 'available' || availability(i) === 'cleared';
  const record = (row: typeof bill[number]) =>
    ({ best: state.bestStars[row.id] ?? 0, wicks: state.wickBook[row.id]?.length ?? 0, max: row.wicks.length });
  const cards = sceneCards(game, w, bill.map((row, i) => ({
    name: localized(w, row), act: row.act === bill[i - 1]?.act ? '' : actLabel(row, w.language),
    // The first alley hangs its drying rack before the common cloth of the stage; every other place is its own cloth.
    print: row.place === 'place-drying' ? 'stage-back' : row.place,
    open: isOpen(i), stars: state.bestStars[row.id] ?? 0,
    wicks: row.wicks.map(wick => !!state.wickBook[row.id]?.includes(wick.id)),
    spoken: localized(w, row) + ' · ' + w.text(availability(i)) + (isOpen(i) ? ' · ' + w.text('stageRecord', record(row)) : '')
  })), -1, i => { select(i); game.sfx.play('select'); if (!isOpen(i)) notice(game, w, w.text(availability(i)), 239); });
  // The frame of the window that the cards scroll in, and under it what was won in the chosen scene, or what opens it.
  for (const y of [87, 391]) line(game, 291, y, 893, wine, .7);
  const standing = passage(game, w, '', 500, 407, 420, 30, theme.font.caption, ink, { maxLines: 1 });
  function select(i: number, seconds = .25) {
    index = wrap(i, bill.length);
    const row = bill[index], status = availability(index);
    mapChoice = row.id;
    cards.selected = index;
    cards.scrollToItem(index, game.reducedMotion ? 0 : seconds, 'center');
    const known = content.secrets.some(s => s.levelId === row.id && state.discoveredIds.includes(s.id));
    standing.set({ text: [{ text: localized(w, row) + '   ', bold: true },
      ...(isOpen(index) ? told(w, 'stageRecord', record(row), mark) : [{ text: w.text(status), color: mark, bold: true }]),
      ...(known ? [{ text: '   ' + w.text('foundRoute'), color: 0x2f5a3c, bold: true }] : [])] });
    if (enterButton) {
      enterButton.text = w.text(status === 'cleared' ? 'replay' : 'enter');
      if (isOpen(index)) enterButton.enable();
      else enterButton.disable(w.text(status));
    }
  }
  function enter() {
    if (isOpen(index)) openRun(game,w, draftHero || content.heroes[heroIndex()].id, bill[index].id);
    else notice(game, w, w.text(availability(index)), 239);
  }
  const initial = mapChoice || content.levels.find(l => !state.clearedIds.includes(l.id))?.id || currentLevel().id;
  let hero = Math.max(0, content.heroes.findIndex(h => h.id === (draftHero || state.heroId)));
  const castName = () => w.text('leadChoice', { name: localized(w, content.heroes[hero]) });
  function changeCast() {
    hero = wrap(hero + 1, content.heroes.length);
    draftHero = content.heroes[hero].id;
    if (!state.levelId) selectHero(draftHero);
    castButton.text = castName();
  }
  const actions = [enter, () => { talentReturn = 'map'; go(w, 'talents'); }, () => go(w, 'title')];
  const moveFocus = (offset: number) => { select(index + offset); game.sfx.play('select'); };
  controls = { cast: changeCast, enter, talents: actions[1], back: actions[2] };
  const y = 468, call = lampLight(game, page(game), 806, y, 180, 78, .8, 0xffa52e);
  // The cast button is wide enough for the longest lead in English, "Lead · Tassel Needle".
  const castButton = button(game, w, castName(), 421, y, 234, changeCast);
  enterButton = button(game, w, w.text(availability(index) === 'cleared' ? 'replay' : 'enter'), 806, y, 200, enter, true);
  select(Math.max(0, bill.findIndex(row => row.id === initial)), 0);
  button(game, w, w.text('talents'), 617, y, 138, actions[1]);
  button(game, w, w.text('back'), 151, y, 154, actions[2]);
  const revisit=()=>go(w,'end',changeSet(game,w,'ending-city'));
  if(canRevisit) button(game,w,w.text('end'),149,58,176,revisit);
  const strip = actionStrip(game, [
    ...(canRevisit ? [{x:149,y:58,width:176,run:revisit}] : []),
    { x: 806, y, width: 200, run: enter }, { x: 617, y, width: 138, run: actions[1] },
    { x: 421, y, width: 234, run: changeCast }, { x: 151, y, width: 154, run: actions[2] }
  ]);
  let elapsed = 0;
  updateScene = dt => {
    elapsed += dt;
    call.visible = isOpen(index);
    if (!game.reducedMotion) call.alpha = .75 + .25 * Math.sin(elapsed * 2.6);
    if (strip()) return;
    const dx = horizontal(game), dy = vertical(game);
    if (dx || dy) moveFocus(dx + dy * 3);
    if (confirm(game)) enter();
    else if (cancel(game)) actions[2]();
    else if (game.keys.pressed('t', 'pad:y')) actions[1]();
    else if (game.keys.pressed('h', 'pad:x')) { game.sfx.play('select'); changeCast(); }
  };
}

function talentScreen(game: PlayGame, w: WingContext) {
  stage(game, w);
  music(game, 'overture');
  const total = bestStarsTotal(state);
  sidebar(game, w, w.text('talents'), told(w, 'starTotal', { n: total, m: content.levels.length * 3 }, gold));
  let index = Math.max(0, content.heroes.findIndex(h => h.id === (draftHero || state.heroId)));
  const tabWidth = Math.min(193,579/content.heroes.length);
  const tabX = (i: number) => 315 + (i+.5)*tabWidth;
  const portraits = content.heroes.map((hero, i) => {
    const x = tabX(i);
    const name = localized(w, hero);
    const tab = button(game, w, name, x, 142, tabWidth-20, () => show(i));
    // The name stands right of the portrait, on two lines where one is too narrow (Tassel Needle in English).
    (tab.sprite as typeof tab.sprite & { label?: PlayText }).label!.visible = false;
    const room = tabWidth / 2 + 14;
    passage(game, w, name, tabWidth / 2 - 14 - room / 2, 0, room, 60, theme.font.caption, cream, { bold: true, lineSpacing: 1, layer: tab.sprite });
    return w.slot2d('hero-' + hero.slot.slice(5), { layer: tab.sprite, x: -63, y: -2, width: 41, height: 57, role: 'decoration', fallbackDraw() {} });
  });
  const marker = game.sprite(g => g.lineStyle(3, wine, 1).moveTo(-63, 0).lineTo(64, 0), page(game));
  marker.y = 179;
  const pages = content.heroes.map(h => {
    const leaf = game.sprite(undefined, page(game)), values = talentStats(h.id, total);
    const talents=content.talents.filter(t => t.heroId === h.id);
    const sheets=Array.from({length:Math.ceil(talents.length/2)},()=>game.sprite(undefined,leaf));
    let sheet=0;
    function turnLeaf(delta: number) {
      sheet=wrap(sheet+delta,sheets.length);
      sheets.forEach((pane,i)=>{pane.visible=i===sheet;});
    }
    talents.forEach((t, n) => {
      const y = 238 + (n % 2) * 96, active = total >= t.stars;
      const card = game.sprite(g => g.lineStyle(1.5, active ? 0xb8791f : wine, active ? 1 : .5)
        .beginLinearGradientFill(0, y - 44, 0, y + 42, [
          { offset: 0, color: active ? 0xfff0c0 : 0xf3dcae, alpha: .94 }, { offset: 1, color: active ? 0xf7cd7a : 0xe5bf86, alpha: .94 }
        ]).drawRoundRect(319, y - 44, 566, 86, 14).endFill(), sheets[Math.floor(n/2)]);
      const emblem = w.slot2d('thread-' + t.slot.slice('thread-'.length), { layer: card, x: 366, y, width: 70, height: 70, role: 'decoration', fallbackDraw() {} });
      emblem.alpha = active ? 1 : .58;
      label(game, localized(w, t), 419, y - 19, 25, ink, 'left', true, card);
      const change = Number((t.to - t.from).toFixed(2));
      // The number it becomes is what the thread is about.
      passage(game, w, [(w.language === 'en' ? t.statEn : t.statZh) + '   ' + t.from + '  →  ', { text: String(t.to), color: mark, bold: true, size: 30 },
        { text: '   ' + (change > 0 ? '+' : '−') + Math.abs(change), color: 0x8a5312, bold: true }], 569, y + 17, 300, 40, 22, ink,
        { align: 'left', maxLines: 1, layer: card });
      const actual = t.stat === 'dodgeCooldown' ? w.text('timeValue', { n: values[t.stat] }) : values[t.stat];
      passage(game, w, [{ text: w.text(active ? 'activeThread' : 'threadGap', { n: Math.max(0, t.stars - total) }), color: active ? 0x2f5a3c : mark, bold: true },
        '\n' + w.text(active ? 'activeValue' : 'talentGate', { n: active ? actual : t.stars })],
        786, y, 170, 76, theme.font.caption, ink, { align: 'right', lineSpacing: 5, layer: card });
    });
    if (sheets.length) turnLeaf(0);
    return {leaf,turnLeaf,count:sheets.length};
  });
  const paginated=pages.some(page=>page.count>1);
  const prev=paginated && button(game,w,w.text('prevPage'),400,457,135,()=>pages[index].turnLeaf(-1));
  const next=paginated && button(game,w,w.text('nextPage'),552,457,135,()=>pages[index].turnLeaf(1));
  function show(i: number) {
    index = wrap(i, content.heroes.length);
    marker.x = tabX(index);
    if (prev && next) prev.sprite.visible=next.sprite.visible=pages[index].count>1;
    portraits.forEach((portrait, j) => { portrait.alpha = index === j ? 1 : .65; });
    pages.forEach(({leaf}, j) => { leaf.visible = j === index; });
  }
  show(index);
  controls = { back: () => go(w, talentReturn) };
  button(game, w, w.text('back'), 796, 457, 220, () => go(w, talentReturn), true);
  updateScene = () => {
    const dx = horizontal(game);
    if (dx) { show(index + dx); game.sfx.play('select'); }
    const dy=vertical(game);
    if (dy && pages[index].count>1) pages[index].turnLeaf(dy);
    if (cancel(game) || confirm(game)) go(w, talentReturn);
  };
}

function resultScreen(game: PlayGame, w: WingContext) {
  const won = state.outcome === 'won';
  mapChoice = (won && nextLevel()?.id) || currentLevel().id;
  stage(game, w);
  music(game, won ? 'curtain' : 'overture');
  const h = content.heroes[heroIndex()];
  const level = currentLevel(), total = bestStarsTotal(state);
  const result = won ? state.lastRating : null;
  const target = content.ratings.find(row => row.levelId === level.id)!;
  const best = state.bestStars[level.id] ?? 0;
  w.slot2d('ui-ledger',{layer:page(game),x:601,y:253,width:605,height:313,role:'decoration',fallbackDraw() {}});
  box(game,316,96,572,296,0xffe5b5,.90);
  sidebar(game, w, w.text(won ? 'resultWin' : 'resultLoss'),
    [localized(w, level) + '\n', ...told(w, 'starTotal', { n: total, m: content.levels.length * 3 }, gold)]);
  const seconds = result?.seconds ?? state.elapsed;
  const damage = result?.damage ?? state.damageTaken, wicks = result?.wicks ?? state.pickedIds.length;
  const tenths = (s: number) => (Math.ceil(s * 10) / 10).toFixed(1);
  const goals = [
    { title: 'elapsedLabel', value: w.text('timeValue', { n: tenths(seconds) }), aim: ' / ≤ ' + target.seconds,
      met: seconds <= target.seconds, deficit: w.text('nextTime', { n: tenths(Math.max(0, seconds - target.seconds)) }) },
    { title: 'damageLabel', value: String(damage), aim: ' / ≤ ' + target.damage,
      met: damage <= target.damage, deficit: w.text('nextDamage', { n: damage - target.damage }) },
    { title: 'wicksLabel', value: String(wicks), aim: ' / ' + target.wicks,
      met: wicks >= target.wicks, deficit: w.text('nextWicks', { n: target.wicks - wicks }) }
  ];
  const locationPrint = paperUi(game, w).picture({ in: page(game), x: 315, y: 100, width: 177, height: 70, alpha: .18 });
  void smallPrint(game, w, level.place).then(art => { if (!locationPrint.isDisposed) locationPrint.set({ picture: art }); });
  const cameo = puppet(game, w, h.slot, 349, 128, 64, 82, localized(w, h));
  w.act(cameo.actor, won ? 'cheer' : 'hit');
  label(game, localized(w, level), 401, 114, 26, ink, 'left', true);
  const bestLine = passage(game, w, told(w, 'sealRecord', { best, gain: result?.gained ?? 0 }, mark), 551, 148, 300, 30, theme.font.caption, wine,
    { align: 'left', maxLines: 1 });
  if (result && result.gained > 0) {
    bestLine.alpha = .55;
    game.tween(bestLine).to({ alpha: 1 }, .45, 'quadOut');
  }
  if (result) {
    sealRow(game, w, page(game), 785, 130, 55, result.stars, false, stampedReceipt !== result);
    stampedReceipt = result;
  }
  else label(game, w.text('unscored'), 876, 130, 19, wine, 'right');
  line(game, 320, 175, 879, wine, .66);
  label(game, w.text('gradeHeader'), 579, 192, 17, wine, 'center');
  goals.forEach((goal, i) => {
    const y = 224 + i * 39;
    line(game, 321, y + 19, 876, wine, .24);
    if(i<2) paperGlyph(game,w,page(game),'ui-marks',4+i,341,y,25);
    else w.slot2d('wick',{layer:page(game),x:341,y,width:23,height:26,role:'decoration',fallbackDraw() {}});
    label(game, w.text(goal.title), 362, y, 20, ink, 'left', true);
    passage(game, w, [{ text: goal.value, bold: true, size: 25, color: goal.met ? 0x2f5a3c : mark }, goal.aim], 578, y, 210, 34, theme.font.caption, ink, { maxLines: 1 });
    label(game, goal.met ? '✓' : goal.deficit, 867, y, goal.met ? 23 : 18, goal.met ? 0x385341 : 0x872e23, 'right', goal.met);
  });
  const missingCount = goals.filter(g => !g.met).length;
  const needed = result?.stars === 1 ? target.twoGoals : target.threeGoals;
  const tip = !won ? (w.language === 'en' ? level.lossEn : level.lossZh) : !result ? w.text('unscored')
    : result.stars === 3 ? w.text('allSeals') : w.text('nextSeal', { n: needed - (3 - missingCount) });
  passage(game, w, tip, 599, 345, 550, 50, theme.font.caption, wine, { bold: true, lineSpacing: 1 });
  const newlyThreaded = result ? content.talents.filter(t => total >= t.stars && total - result.gained < t.stars) : [];
  if (won) {
    const news = newlyThreaded.length
    ? w.text('newThreads', { names: newlyThreaded.map(t => localized(w, t)).join(' · ') })
    : (w.language === 'en' ? level.clearEn : level.clearZh);
    passage(game, w, news, 599, 377, 560, 44, theme.font.caption, newlyThreaded.length ? 0x2f5a3c : ink, { bold: newlyThreaded.length > 0, lineSpacing: 0 });
  }
  const retry = () => openRun(game,w, h.id, currentLevel().id);
  const forward = () => advanceResult(game,w);
  button(game, w, w.text(won ? (nextLevel() ? 'nextScene' : 'end') : 'replay'), 807, 463, 214, forward, true);
  button(game, w, w.text('map'), 598, 463, 138, () => go(w, 'map'));
  if (won) button(game, w, w.text('replay'), 398, 463, 137, retry);
  const viewTalents = () => { talentReturn = 'result'; go(w, 'talents'); };
  controls = { forward, talents: viewTalents };
  button(game, w, w.text('talents'), 149, 463, 151, viewTalents);
  const strip = actionStrip(game, [
    { x: 807, y: 463, width: 214, run: forward }, { x: 598, y: 463, width: 138, run: () => go(w, 'map') },
    ...(won ? [{ x: 398, y: 463, width: 137, run: retry }] : []), { x: 149, y: 463, width: 151, run: viewTalents }
  ]);
  updateScene = () => {
    if (strip()) return;
    if (confirm(game)) forward();
    else if (game.keys.pressed('r', 'pad:x')) retry();
    else if (game.keys.pressed('t', 'pad:y')) viewTalents();
    else if (cancel(game) || game.keys.pressed('m')) go(w, 'map');
  };
}

async function endScreen(game: PlayGame, w: WingContext) {
  controls = {};
  music(game, 'curtain');
  const map = () => go(w, 'map'), home = () => go(w, 'title');
  if (content.levels.every(row => state.clearedIds.includes(row.id))) {
    updateScene = await morningCity(game, w, map, home);
    finaleVisible = true;
    return;
  }
  // A direct visit before the final curtain opens on the next playable scene.
  mapChoice=content.levels.find(row=>!state.clearedIds.includes(row.id))!.id;
  game.after(0,map);
}

export function registerScreens(w: WingContext) {
  finaleVisible = false;
  bindCredits(w);
  const step = (seconds: number) => { if (!navigating) updateScene(seconds); };
  // `customControls`: the title draws its own Settings and Credits, in the rail with its other keys.
  w.scenes.register('title', { label: w.text('title'), pause: false, front: { customControls: true, resume }, setup: title, update: step });
  w.scenes.register('map', { label: w.text('map'), pause: false, setup: mapScreen, update: step });
  w.scenes.register('talents', { label: w.text('talents'), pause: false, setup: talentScreen, update: step });
  w.scenes.register('result', { label: w.text('resultWin'), pause: false, setup: resultScreen, update: step });
  w.scenes.register('end', { label: w.text('end'), pause: false, setup: endScreen, update: step });
}
