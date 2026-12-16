import { rigActor, type Rig } from './puppet-rig.ts';
import { billRods, lining, salute } from './performer.ts';
import { bill, casting, trefoils } from './playbill.ts';
import type { PlayButton, PlayGame, PlayText } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { actLabel, content,ultimateOf } from '../data.ts';
import { rows } from '../content.ts';
import { bestStarsTotal } from '../ratings.ts';
import { talentStats } from '../talents.ts';
import { sealRow, wickSockets } from './seals.ts';
import { morningCity } from './city.ts';
import { paperGlyph } from './paper-glyph.ts';
import { music } from '../audio.ts';
import { bindCredits } from '../credits.ts';
import { prepareCurtain } from './curtain-art.ts';
import { currentLevel, restore, selectHero, snapshot, startRun, state } from '../state.ts';
import { box, button, cream, gold, ink, label, line, printLines, puppet, sidebar, stage, theme, troupeName, wine } from './chrome.ts';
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
  // Wing mounts its pause control after this scene's setup. Scale the original
  // button so its pointer geometry, artwork and accessible bounds stay together.
  game.after(0, () => {
    if (w.scenes.current !== 'level') return;
    for (let i = 0; i < game.ui.numChildren; i++) {
      const button = game.ui.getChildAt(i) as PlayButton;
      if (button.label?.text !== 'II') continue;
      button.label.text = w.text('pauseStage');
      button.label.size = 15;
      const bounds = button.getBounds();
      const scale = Math.max(1, theme.height.secondary / Math.min(bounds.width, bounds.height));
      button.scaleX = button.scaleY = scale;
      // Rasterize the caption at its displayed size while keeping the original touch target.
      button.label.size = 15 * scale;
      button.label.scaleX = button.label.scaleY = 1 / scale;
      button.x = Math.min(960, game.safe.x + game.safe.width) - 10 - bounds.width * scale / 2;
      button.y = Math.max(0, game.safe.y) + 10 + bounds.height * scale / 2;
    }
  });
}

function openCurtain(game: PlayGame, w: WingContext) {
  const place=currentLevel().place;
  go(w,'level',prepareCurtain(game,w,place==='place-drying'?'stage-back':place));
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
  else go(w, 'end',prepareCurtain(game,w,'ending-city'));
}
const cancel = (g: PlayGame) => g.keys.pressed('escape', 'backspace', 'pad:b');
const horizontal = (g: PlayGame) => +g.keys.pressed('right', 'd', 'pad:right') - +g.keys.pressed('left', 'a', 'pad:left');
const vertical = (g: PlayGame) => +g.keys.pressed('down', 's', 'pad:down') - +g.keys.pressed('up', 'w', 'pad:up');
const wrap = (i: number, count: number) => (i % count + count) % count;

/** A tab/shoulder press takes focus from the cast or the map to its bottom actions.
 * The action remains available through its original named touch target. */
function actionStrip(game: PlayGame, actions: {x: number; y: number; width: number; run: () => void}[]) {
  const marker = game.sprite(undefined, game.ui);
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
  label(game, halves[0], 147, en ? 168 : 181, en ? 46 : 74, cream, 'center', true);
  label(game, halves[1], 150, en ? 228 : 255, en ? 45 : 74, cream, 'center', true);
  // The lead's entrance line: up to three lines between the title and the rule below it.
  const quote = [0, 1, 2].map(() => label(game, '', 149, 316, 17, cream, 'center'));
  const voices = rows<{id: string; zh: string; en: string}>(w, 'voices');
  line(game, 77, 356, 221);
  const sceneName = label(game, '', 149, 378, en ? 17 : 19, gold, 'center');

  // The silk stays lit as the player changes actors. The casts move on separate rods;
  // the light ellipse is an effect and all three silhouettes are replaceable artwork.
  const lamp = game.sprite(g => g.beginRadialGradientFill(596, 252, 195, [
    { offset: 0, color: 0xfff5c4, alpha: .68 }, { offset: .62, color: 0xffeeb4, alpha: .30 },
    { offset: 1, color: 0xffdc8f, alpha: 0 }
  ], 204).drawEllipse(397, 45, 398, 417).endFill(), game.ui);
  // Keep the original stencil untouched. The low shadow and control rods
  // follow each carriage, while its touch target stays on the destination peg.
  const rods = content.heroes.map(() => game.sprite(g => {
    g.beginFill(0x7b2c10,.13).drawEllipse(-109,145,214,12).endFill();
  }, game.ui));
  const motes = game.reducedMotion ? [] : Array.from({length:18}, (_,i) => {
    const r = i%3 ? 1 : 1.7;
    return game.sprite(g => g.beginFill(cream).drawEllipse(-r,-r,r*2,r*1.4).endFill(),game.ui);
  });
  const actors = content.heroes.map(h =>
    puppet(game, w, h.slot, 595, 244, 275, 337, localized(w, h)));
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
    const hit = game.sprite(g => g.beginFill(ink,.001).drawRect(-83,-100,166,200).endFill(),game.ui);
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
    const parts = printLines(game,words,232,17), shown = Math.min(parts.length, quote.length);
    quote.forEach((printed, i) => {
      printed.text = i < shown - 1 ? parts[i] : i === shown - 1 ? parts.slice(i).join(' ') : '';
      printed.y = (en ? 306 : 316) + (i - (shown - 1) / 2) * 22;
    });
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
  box(game, 0, 449, 960, 91, 0x300f11, .95);
  line(game, 0, 450, 960, gold, .7);
  line(game, 222, 529, 654, gold, .53);
  game.sprite(g=>{
    for(const x of [233,436,637]) {
      g.lineStyle(1,gold,.54).moveTo(x,476).lineTo(x+6,487).lineTo(x,498)
        .lineTo(x-6,487).lineTo(x,476);
      g.beginFill(gold,.82).drawCircle(x,487,1.8).endFill();
    }
  },game.ui);
  const goal = printLines(game,w.text('openingGoal'),245,21);
  goal.forEach((words,i)=>label(game,words,149,415+(i-(goal.length-1)/2)*23,21,cream,'center'));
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
    // Wing installs the localized front row after scene setup. The cast-aware primary
    // resumes its draft. Keep Settings and Credits as secondary actions on the rail.
    const native: PlayButton[] = [];
    for (let i = 0; i < game.ui.numChildren; i++) {
      const item = game.ui.getChildAt(i) as PlayButton;
      if (item.y === 513 && item.label?.text) native.push(item);
    }
    if (native.length < 2) return;
    const [settings, credits] = native.slice(-2).map(item => item.label.text);
    for (const item of native) game.remove(item);
    w.ui.button(settings, { x: 336, y: 487, width: 166, role: 'text', size: theme.font.caption },
      () => { game.sfx.play('click'); w.settings.open(); });
    w.ui.button(credits, { x: 536, y: 487, width: 166, role: 'text', size: theme.font.caption },
      () => { game.sfx.play('click'); w.credits(); });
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
    if (!game.reducedMotion) lamp.alpha=.87+.08*Math.sin(elapsed*2.3)+.04*Math.sin(elapsed*5.6);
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
  const total = bestStarsTotal(state);
  // Once all nine are cleared, the curtain call's button stands over the company's name (its foot at y 96).
  const canRevisit = bill.every(row => state.clearedIds.includes(row.id));
  sidebar(game, w, w.text('map'), w.text('starTotal', { n: total, m: bill.length * 3 }), canRevisit ? 97 : 0);
  const levelName = label(game, '', 150, 365, 19, gold, 'center', true);
  let index = 0;
  const pageSize = 9;
  const pages = Array.from({length: Math.ceil(bill.length / pageSize)}, () => game.sprite(undefined,game.ui));
  const pos = (i: number) => ({ x: 470 + (i % 3) * 165, y: 146 + Math.floor((i % pageSize) / 3) * 85 });
  const focus = game.sprite(g => g.lineStyle(3, 0x963f37, 1).drawRoundRect(-80, -40, 160, 80, 5), game.ui);
  const selectedRecord = label(game, '', 594, 384, 21, ink, 'center', true);
  let enterButton: ReturnType<typeof button> | undefined;
  function availability(i: number) {
    const row = bill[i];
    if (state.clearedIds.includes(row.id)) return 'cleared';
    if (i === 0 || state.clearedIds.includes(bill[i - 1].id)) return 'available';
    return row.act !== bill[i - 1].act ? 'needActBoss' : 'needPrevious';
  }
  function select(i: number) {
    index = wrap(i, bill.length);
    const row = bill[index], status = availability(index);
    mapChoice = row.id;
    pages.forEach((page, i) => { page.visible = i === Math.floor(index/pageSize); });
    Object.assign(focus, pos(index));
    levelName.text = localized(w, row);
    const known = content.secrets.some(s => s.levelId === row.id && state.discoveredIds.includes(s.id));
    const record = w.text('stageRecord', { best: state.bestStars[row.id] ?? 0, wicks: state.wickBook[row.id]?.length ?? 0, max: row.wicks.length });
    selectedRecord.text = status === 'available' || status === 'cleared' ? record + (known ? '   ·   ' + w.text('foundRoute') : '') : w.text(status);
    if (enterButton) {
      enterButton.text = w.text(status === 'cleared' ? 'replay' : 'enter');
      if (status === 'available' || status === 'cleared') enterButton.enable();
      else enterButton.disable(w.text(status));
    }
  }
  function enter() {
    const status = availability(index);
    if (status === 'available' || status === 'cleared') openRun(game,w, draftHero || content.heroes[heroIndex()].id, bill[index].id);
    else w.ui.toast(w.text(status));
  }
  // Below the carved valance, which covers the cloth down to about y 74 here.
  label(game, w.text('completion', { n: state.clearedIds.length, m: bill.length }), 315, 89, 21, wine, 'left', true);
  line(game, 315, 102, 879, wine, .4);
  bill.forEach((row, i) => {
    const {x, y} = pos(i);
    const page = pages[Math.floor(i/pageSize)];
    if (i % 3 === 0) label(game, actLabel(row, w.language), 339, y, 21, wine, 'center', true, page);
    const status = availability(i), live = status === 'available' || status === 'cleared';
    const hit = game.sprite(g => g.beginFill(live ? wine : 0xa47d48, live ? .98 : .18)
      .drawRoundRect(-76, -38, 152, 76, 3).endFill(), page);
    hit.x = x; hit.y = y;
    const print = w.slot2d('place-' + row.place.slice(6), { layer: hit, x: 0, y: 0, width: 152, height: 76,
      role: 'decoration', fallbackDraw() {} });
    print.alpha = live ? .83 : .36;
    game.sprite(g => g.beginFill(live ? 0x302128 : 0x332a2a, live ? .84 : .75)
      .drawRect(-76,-24,152,48).endFill(),hit);
    const words = localized(w, row);
    const names=printLines(game,words,140,18,true);
    names.forEach((name,j)=>label(game,name,0,names.length>1 ? -23+j*22 : -12,18,cream,'center',true,hit));
    const marksY=names.length>1?23:16;
    if (live) {
      sealRow(game, w, hit, -30, marksY, 18, state.bestStars[row.id] ?? 0, true);
      const wickIds = state.wickBook[row.id] ?? [];
      wickSockets(game, hit, 36, marksY, row.wicks.map(wick => wickIds.includes(wick.id)), true);
    } else paperGlyph(game,w,hit,'ui-marks',1,0,marksY,22);
    const record = w.text('stageRecord', { best: state.bestStars[row.id] ?? 0, wicks: state.wickBook[row.id]?.length ?? 0, max: row.wicks.length });
    game.onTap(hit, () => { select(i); game.sfx.play('select'); if (!live) w.ui.toast(w.text(status)); },
      { name: localized(w, row) + ' · ' + w.text(status) + (live ? ' · ' + record : '') });
  });
  if (pages.length > 1) {
    const pageTurn = (delta: number) => select(wrap(Math.floor(index/pageSize)+delta,pages.length)*pageSize);
    button(game,w,w.text('prevPage'),554,60,116,()=>pageTurn(-1));
    button(game,w,w.text('nextPage'),678,60,116,()=>pageTurn(1));
  }
  const initial = mapChoice || content.levels.find(l => !state.clearedIds.includes(l.id))?.id || currentLevel().id;
  select(Math.max(0, bill.findIndex(row => row.id === initial)));
  let hero = Math.max(0, content.heroes.findIndex(h => h.id === (draftHero || state.heroId)));
  const castName = () => w.text('leadChoice', { name: localized(w, content.heroes[hero]) });
  function changeCast() {
    hero = wrap(hero + 1, content.heroes.length);
    draftHero = content.heroes[hero].id;
    if (!state.levelId) selectHero(draftHero);
    castButton.text = castName();
  }
  // The cast button is wide enough for the longest lead in English, "Lead · Tassel Needle".
  const castButton = button(game, w, castName(), 421, 459, 234, changeCast);
  const actions = [enter, () => { talentReturn = 'map'; go(w, 'talents'); }, () => go(w, 'title')];
  const moveFocus = (offset: number) => { select(index + offset); game.sfx.play('select'); };
  controls = { cast: changeCast, enter, talents: actions[1], back: actions[2] };
  enterButton = button(game, w, w.text(availability(index) === 'cleared' ? 'replay' : 'enter'), 806, 459, 200, enter, true);
  select(index);
  button(game, w, w.text('talents'), 617, 459, 138, actions[1]);
  button(game, w, w.text('back'), 151, 459, 154, actions[2]);
  const revisit=()=>go(w,'end');
  if(canRevisit) button(game,w,w.text('end'),149,58,176,revisit);
  const strip = actionStrip(game, [
    ...(canRevisit ? [{x:149,y:58,width:176,run:revisit}] : []),
    { x: 806, y: 459, width: 200, run: enter }, { x: 617, y: 459, width: 138, run: actions[1] },
    { x: 421, y: 459, width: 234, run: changeCast }, { x: 151, y: 459, width: 154, run: actions[2] }
  ]);
  updateScene = () => {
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
  sidebar(game, w, w.text('talents'), w.text('starTotal', { n: total, m: content.levels.length * 3 }));
  let index = Math.max(0, content.heroes.findIndex(h => h.id === (draftHero || state.heroId)));
  const tabWidth = Math.min(193,579/content.heroes.length);
  const tabX = (i: number) => 315 + (i+.5)*tabWidth;
  const portraits = content.heroes.map((hero, i) => {
    const x = tabX(i);
    const name = localized(w, hero);
    const tab = button(game, w, name, x, 142, tabWidth-20, () => show(i));
    // The name stands right of the portrait, on two lines where one is too narrow (Tassel Needle in English).
    const words = (tab.sprite as typeof tab.sprite & { label?: PlayText }).label;
    if (words) {
      const room = (tabWidth-20)/2 + 40 - 10, lines = printLines(game, name, room, theme.font.caption, true);
      words.x = 20;
      if (lines.length > 1) {
        words.text = lines[0];
        words.y = -13;
        game.text(lines.slice(1).join(' '), { x: 20, y: 11, size: words.size, color: words.color, align: 'center',
          baseline: 'middle', bold: true, layer: tab.sprite });
      }
    }
    return w.slot2d('hero-' + hero.slot.slice(5), { layer: tab.sprite, x: -63, y: -2, width: 41, height: 57, role: 'decoration', fallbackDraw() {} });
  });
  const marker = game.sprite(g => g.lineStyle(3, wine, 1).moveTo(-63, 0).lineTo(64, 0), game.ui);
  marker.y = 179;
  const pages = content.heroes.map(h => {
    const page = game.sprite(undefined, game.ui), values = talentStats(h.id, total);
    const talents=content.talents.filter(t => t.heroId === h.id);
    const sheets=Array.from({length:Math.ceil(talents.length/2)},()=>game.sprite(undefined,page));
    let sheet=0;
    function turnLeaf(delta: number) {
      sheet=wrap(sheet+delta,sheets.length);
      sheets.forEach((pane,i)=>{pane.visible=i===sheet;});
    }
    talents.forEach((t, n) => {
      const y = 238 + (n % 2) * 96, active = total >= t.stars;
      const card = game.sprite(g => g.lineStyle(1, wine, .48)
        .beginFill(active ? 0xffebaa : 0xf6d69d, .78).drawRoundRect(319, y - 44, 566, 86, 4).endFill(), sheets[Math.floor(n/2)]);
      const emblem = w.slot2d('thread-' + t.slot.slice('thread-'.length), { layer: card, x: 366, y, width: 70, height: 70, role: 'decoration', fallbackDraw() {} });
      emblem.alpha = active ? 1 : .58;
      label(game, localized(w, t), 419, y - 21, 23, ink, 'left', true, card);
      const change = Number((t.to - t.from).toFixed(2));
      const delta = (change > 0 ? '+' : '−') + Math.abs(change);
      label(game, (w.language === 'en' ? t.statEn : t.statZh) + '   ' + t.from + ' → ' + t.to,
        419, y + 6, 18, ink, 'left', false, card);
      const actual = t.stat === 'dodgeCooldown' ? w.text('timeValue', { n: values[t.stat] }) : values[t.stat];
      label(game, w.text('activeValue', { n: actual }) + '    Δ ' + delta, 419, y + 28, 17, wine, 'left', false, card);
      label(game, w.text(active ? 'activeThread' : 'threadGap', { n: Math.max(0, t.stars - total) }),
        866, y - 16, 18, active ? 0x385341 : wine, 'right', true, card);
      label(game, w.text('talentGate', { n: t.stars }), 866, y + 13, 17, wine, 'right', false, card);
    });
    if (sheets.length) turnLeaf(0);
    return {page,turnLeaf,count:sheets.length};
  });
  const paginated=pages.some(page=>page.count>1);
  const prev=paginated && button(game,w,w.text('prevPage'),400,457,135,()=>pages[index].turnLeaf(-1));
  const next=paginated && button(game,w,w.text('nextPage'),552,457,135,()=>pages[index].turnLeaf(1));
  function show(i: number) {
    index = wrap(i, content.heroes.length);
    marker.x = tabX(index);
    if (prev && next) prev.sprite.visible=next.sprite.visible=pages[index].count>1;
    portraits.forEach((portrait, j) => { portrait.alpha = index === j ? 1 : .65; });
    pages.forEach(({page}, j) => { page.visible = j === index; });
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
  w.slot2d('ui-ledger',{layer:game.ui,x:601,y:253,width:605,height:313,role:'decoration',fallbackDraw() {}});
  box(game,316,96,572,296,0xffe5b5,.90);
  sidebar(game, w, w.text(won ? 'resultWin' : 'resultLoss'), localized(w, level));
  label(game, w.text('starTotal', { n: total, m: content.levels.length * 3 }), 150, 362, 18, gold, 'center', true);
  const seconds = result?.seconds ?? state.elapsed;
  const damage = result?.damage ?? state.damageTaken, wicks = result?.wicks ?? state.pickedIds.length;
  const tenths = (s: number) => (Math.ceil(s * 10) / 10).toFixed(1);
  const goals = [
    { title: 'elapsedLabel', value: w.text('timeValue', { n: tenths(seconds) }) + ' / ≤ ' + target.seconds,
      met: seconds <= target.seconds, deficit: w.text('nextTime', { n: tenths(Math.max(0, seconds - target.seconds)) }) },
    { title: 'damageLabel', value: damage + ' / ≤ ' + target.damage,
      met: damage <= target.damage, deficit: w.text('nextDamage', { n: damage - target.damage }) },
    { title: 'wicksLabel', value: wicks + ' / ' + target.wicks,
      met: wicks >= target.wicks, deficit: w.text('nextWicks', { n: target.wicks - wicks }) }
  ];
  const locationPrint = w.slot2d('place-' + level.place.slice(6), { layer: game.ui, x: 403, y: 135, width: 177, height: 70,
    role: 'decoration', fallbackDraw() {} });
  locationPrint.alpha = .18;
  const cameo = puppet(game, w, h.slot, 349, 128, 64, 82, localized(w, h));
  w.act(cameo.actor, won ? 'cheer' : 'hit');
  label(game, localized(w, level), 401, 114, 26, ink, 'left', true);
  const bestLine = label(game, w.text('sealRecord', { best, gain: result?.gained ?? 0 }), 401, 148, 17, wine);
  if (result && result.gained > 0) {
    bestLine.alpha = .55;
    game.tween(bestLine).to({ alpha: 1 }, .45, 'quadOut');
  }
  if (result) {
    sealRow(game, w, game.ui, 785, 130, 55, result.stars, false, stampedReceipt !== result);
    stampedReceipt = result;
  }
  else label(game, w.text('unscored'), 876, 130, 19, wine, 'right');
  line(game, 320, 175, 879, wine, .66);
  label(game, w.text('gradeHeader'), 579, 192, 17, wine, 'center');
  goals.forEach((goal, i) => {
    const y = 224 + i * 39;
    line(game, 321, y + 19, 876, wine, .24);
    if(i<2) paperGlyph(game,w,game.ui,'ui-marks',4+i,341,y,25);
    else w.slot2d('wick',{layer:game.ui,x:341,y,width:23,height:26,role:'decoration',fallbackDraw() {}});
    label(game, w.text(goal.title), 362, y, 20, ink, 'left', true);
    label(game, goal.value, 578, y, 21, ink, 'center');
    label(game, goal.met ? '✓' : goal.deficit, 867, y, goal.met ? 23 : 18, goal.met ? 0x385341 : 0x872e23, 'right', goal.met);
  });
  const missingCount = goals.filter(g => !g.met).length;
  const needed = result?.stars === 1 ? target.twoGoals : target.threeGoals;
  const tip = !won ? (w.language === 'en' ? level.lossEn : level.lossZh) : !result ? w.text('unscored')
    : result.stars === 3 ? w.text('allSeals') : w.text('nextSeal', { n: needed - (3 - missingCount) });
  const tipLines=printLines(game,tip,540,20,true);
  tipLines.forEach((words,i)=>label(game,words,599,345+(i-(tipLines.length-1)/2)*23,20,wine,'center',true));
  const newlyThreaded = result ? content.talents.filter(t => total >= t.stars && total - result.gained < t.stars) : [];
  if (won) {
    const news = newlyThreaded.length
    ? w.text('newThreads', { names: newlyThreaded.map(t => localized(w, t)).join(' · ') })
    : (w.language === 'en' ? level.clearEn : level.clearZh);
    const lines=printLines(game,news,550,18);
    lines.forEach((words,i)=>label(game,words,599,377+(i-(lines.length-1)/2)*20,18,ink,'center'));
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
  w.scenes.register('title', { label: w.text('title'), pause: false, front: { y: 513, resume }, setup: title, update: step });
  w.scenes.register('map', { label: w.text('map'), pause: false, setup: mapScreen, update: step });
  w.scenes.register('talents', { label: w.text('talents'), pause: false, setup: talentScreen, update: step });
  w.scenes.register('result', { label: w.text('resultWin'), pause: false, setup: resultScreen, update: step });
  w.scenes.register('end', { label: w.text('end'), pause: false, setup: endScreen, update: step });
}
