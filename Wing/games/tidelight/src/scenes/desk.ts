import { starsFor, stoneDestinations, legalActions } from '../rules.ts';
import { rowsOf, optic, setting } from '../content.ts';
import type { PlayGame, PlayText, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { music, sound } from '../audio.ts';
import { currentLevel, perform, restart, snapshot, state, undo } from '../state.ts';
import type { Action } from '../rules.ts';
import { createBoard, boardCellAt, boardCellCenter, opticalWords } from './level.ts';
import { filterReading } from './filter.ts';
import { art, backdrop, brass, button, glass, label, night, pageButton, pill, ribbon, theme } from './chrome.ts';
import { createHintDialog, hintInstruction, type HintPhase } from './hint.ts';
import { inlayNativePause } from './pause-inlay.ts';
import { deckLayer, fit, headLayer, room } from './room.ts';
import { createSheet } from './sheet.ts';
import { breakLines, paragraph } from './words.ts';
import { mountPaperWake } from './paper-wake.ts';
import { harborLight } from './harbor.ts';
import { createTurnHold } from '../turn-preview.ts';
import { readComponents } from '../spectrum-reading.ts';
import { W } from '../stage.ts';

export interface DeskControls {
  /** What stands under the board. It moves down with it on a long phone. */
  readonly deck: Sprite;
  cell(cell: number): void;
  tray(pieceIndex?:number): void;
  movePiece(from: number, to: number, pieceIndex?:number): void;
  pushStone(from: number, to: number): void;
  rewind(): void;
  reset(): void;
  hint(): void;
  watchHint(): void;
  hintPhase(): HintPhase;
  dispose(): void;
  cancel(): void;
  resetPending(): boolean;
  update(dt: number): void;
}
export function saveGame(wing: WingContext): boolean {
  // A workbench demonstration must never replace a player's unfinished plate.
  return wing.autoplay ? wing.progress.save('preview',snapshot()) : wing.progress.save('auto',snapshot());
}

export function createDesk(game: PlayGame, wing: WingContext, front: boolean, go: (scene: string) => void, resume:()=>void): DeskControls {
  const level = currentLevel();
  const awaitingContinue = front && state.won;
  const t = (key: string, params?: Record<string,string|number>) => wing.text(key, params);
  const en = wing.language === 'en';
  let focus = state.board.find(p => p.cell >= 0 && !p.fixed)?.cell ?? level.prismSockets?.[0] ?? level.sockets[0] ?? 0;
  let keyboard = false;
  let selected: number | null = null;
  let chosenPiece = -1;
  let trayFocus = 0;
  let group = 0;
  let tool = 0;
  let confirming = false;
  let changing = false;
  let noteTime = 0;
  let inspectingWin=false;
  let elapsed = 0;
  const attempt=()=>({level:state.current+1,levelId:level.id,chapter:level.chapter,
    seconds:Math.round(elapsed),moves:state.moves,score:state.won ? starsFor(state.moves,level.par) : 0});
  let trayDragging = false;
  const tutorial = (en ? level.tutorialEn : level.tutorialZh) || t(level.tutorial);
  const hint = level.demo !== 'first' ? tutorial :
    en ? 'Tap to turn. Hold to preview.' : '轻点转镜，按住试光，让金光照进晶体。';
  const terms = opticalWords(wing);
  const chapter = rowsOf<Record<string,string>>(wing,'chapters').find(row=>row.id===level.chapter);
  const returnText = chapter?.[en?'returnEn':'returnZh'] || t('cleared');
  const developText = chapter?.[en?'developEn':'developZh'] || t('cleared');
  const text = (key: string) => t(key);
  const shore = backdrop(game, wing, level.chapter);
  const openWater = front && level.demo === 'first' && level.chapter === 'harbor' &&
    level.size === 5 && level.mirrors.length === 1 && !level.mirrors[0].portable;
  const head = headLayer(game), deck = deckLayer(game);
  const receiver={x:0,y:0};
  if(level.targets.length) fit(game,shore.layer,()=>{Object.assign(receiver,shore.at(boardCellCenter(level.targets[0].cell,level.size)));});
  const beacon=chapter?.backdrop==='harbor-night' && level.targets.length ?
    harborLight(game,shore.sheet,openWater,receiver) : undefined;
  beacon?.(0,false,state.trace.lit.length>0,-1);
  const header = chapter?.[en ? 'headerEn' : 'headerZh'] || t('introChapter');
  const heading = front ? t('title') : level[en ? 'en' : 'zh'];
  // One word with its outline and shadow reads over the night sky, the clouds and the sails alike.
  const align = front ? 'center' : 'left';
  const chapterInk = label(game, head, header, 0, 0, 17, {color:brass, align, rim:2.5, shadow:true});
  const headingInk = label(game, head, heading, 0, 0, 46, {align, bold:true, rim:4, shadow:true});
  // How wide the name is for each unit of its size: a long one, as many are in English, is set smaller before it meets the pause button.
  const span = headingInk.width / 46;
  const wake = openWater ? mountPaperWake(game, wing, head) : undefined;
  // A long phone has more sky over the board. The words grow into it: they are set larger, so they stay sharp.
  fit(game, head, () => {
    const more = room.spare;
    if (front) {
      const small = openWater ? 46 : theme.font.display, large = Math.min(62 - small, more * .15);
      chapterInk.size = 17 + Math.min(4, more * .025);headingInk.size = Math.round(small + large);
      chapterInk.x = headingInk.x = W / 2;
      chapterInk.y = (openWater ? 7 : 3) + more * .27;headingInk.y = (openWater ? 27 : 22) + more * .29;
      if (wake) wake.y = more * .06;
    } else {
      const large = Math.min(12, more * .1), end = Math.min(W, room.safe.x + room.safe.width) - 74;
      chapterInk.size = 17 + large * .25;headingInk.size = Math.floor(Math.min(theme.font.title + large, (end - 20) / span));
      chapterInk.x = headingInk.x = 20;
      chapterInk.y = 4 + large * .6;headingInk.y = 26 + large * .9;
    }
  });
  const statusY = openWater ? 104 : 80;
  pill(game, deck, statusY, [184, 318]);
  art(game, wing, 'ui-star', 333, statusY, 18, 18, deck);
  const name = t('lit', {n:state.trace.lit.length,total:level.targets.length});
  const chapterLine = label(game, deck, level.id+'  ·  '+name, 30, statusY - 9.5, 17);
  const moves = label(game, deck, t('steps',{n:state.moves}), 306, statusY - 9.5, 17, {align:'right', bold:true});
  label(game, deck, t('par', {n:level.par}), 421, statusY - 9.5, 17, {color:brass, align:'right'});
  const turns = createTurnHold(game,
    cell => !blocked() && !trayDragging && (selected === null || selected === cell),
    pressCell, opening => sound(game, opening ? 'guide' : 'tap', opening ? 1.12 : .76));
  const stopBack = wing.pause.back(() => turns.cancel(false));
  const board = createBoard(game, wing, {turns, cell:pressCell, drop:(from,to) => {
    if(state.board.some(piece=>piece.cell===from && piece.kind==='stone')) pushStone(from,to);
    else movePiece(from,to);
  }}, openWater);
  ribbon(game, deck, 225, 568, 420, 56);
  const notices=Array.from({length:3},()=>label(game,deck,'',225,560,17,{align:'center'}));
  let shownNotice: string | null = null;
  function setNotice(message: string) {
    if (message === shownNotice) return;
    shownNotice=message;
    // Three lines stand on the ribbon. A creator's longer text gets longer lines, which are then drawn narrower.
    const measure=(line:string)=>{notices[0].text=line;return notices[0].width;};
    notices[0].scaleX=1;
    let width=390,lines=breakLines(message,17,width,measure,true);
    while(lines.length>notices.length && width<1200) lines=breakLines(message,17,width*=1.15,measure,true);
    const positions=lines.length===1 ? [558] : lines.length===2 ? [548,569] : [540,558,576];
    for(const [i,node] of notices.entries()) {
      node.visible=Boolean(lines[i]);
      node.text=lines[i] ?? '';
      if (node.visible) {
        node.y=positions[i];
        node.scaleX=1;
        if (node.width > 390) node.scaleX=390/node.width;
      }
    }
  }
  setNotice(awaitingContinue ? t('cleared') : hint);
  const hasTray = level.mirrors.some(p => p.portable);
  const barY = 706;
  const tools = [
    button(game, deck, text('undo'), 67, barY, 98, rewind),
    button(game, deck, text('reset'), 172, barY, 98, requestReset),
    button(game, deck, text('hint'), 278, barY, 98, requestHint),
    button(game, deck, text('map'), 383, barY, 98, toMap)
  ];
  // English tool names need the whole width of each brass key.
  if (!en) ['ui-undo','ui-reset','ui-hint','ui-map'].forEach((id,i) => {
    art(game,wing,id,-27,0,21,21,tools[i].node);
    tools[i].node.label.x += 11;
  });
  const portable = state.board.flatMap((piece,i)=>piece.portable ? [i] : []);
  const trayEntries = (awaitingContinue ? [] : portable).map((index,ordinal) => {
    const spacing = 202/portable.length;
    const x = 16+(ordinal+.5)*spacing;
    const trayName=state.board[index].kind==='prism' ? terms.prism : text('tray');
    const words = portable.length===1 ? trayName : trayName+' '+(ordinal+1);
    const {node:control,waits} = button(game,deck,words,x,633,spacing-6,()=>chooseTray(index));
    const lining = art(game,wing,'kit-tray',0,0,spacing-14,37,control);
    lining.alpha=.55;
    control.addChildAt(lining,0);
    control.label.x+=portable.length===1 ? 9 : 0;
    const kitX=x-spacing*.34;
    const kit = art(game,wing,optic(wing,state.board[index].kind==='prism'?'prism':'mirror').slot,kitX,633,25,25,deck);
    const moveMark=art(game,wing,'ui-move',spacing*.36,0,22,22,control);
    moveMark.visible=state.board[index].cell>=0;
    const pin=game.sprite(g=>{
      g.lineStyle(2.4,0xffd783,.98).drawRoundRect(-spacing/2+4.5,-27,spacing-9,54,20).endFill();
    },control);
    pin.visible=false;
    game.gestures(control,{drag:event=>{
      if(blocked() || state.won) return;
      if(event.phase==='end' || event.phase==='cancel') {
        trayDragging=false;
        kit.x=kitX; kit.y=633; kit.scaleX=kit.scaleY=1;
        const cell=boardCellAt(event.x,event.y-room.drop,level.size);
        if(event.phase==='end' && cell>=0) movePiece(state.board[index].cell,cell,index);
        else clearSelection();
        return;
      }
      trayDragging=true;
      chosenPiece=index; selected=state.board[index].cell;
      kit.x=event.x; kit.y=event.y-room.drop; kit.scaleX=kit.scaleY=1.6;
    }});
    return {index,ordinal,control,waits,kit,trayName,pin,moveMark};
  });
  const savedFront=front && Boolean(wing.progress.latest());
  const besideTray=trayEntries.length>0;
  const primaryX = besideTray ? 332 : 225, primaryWidth = besideTray ? 206 : 284;
  const primary=pageButton(wing,actionName(),{x:primaryX,y:633,width:primaryWidth,role:'primary',layer:deck},()=>{
    if(blocked()) return;
    if(awaitingContinue) {go('result');return;}
    if(savedFront) {resume();return;}
    if(state.won) {wing.ui.toast(t('developing'));return;}
    if(selected===null && !state.board.some(p=>p.cell===focus) && portable.some(i=>state.board[i].cell<0)) {
      chooseTray(portable.find(i=>state.board[i].cell<0));return;
    }
    pressCell(focus);
  });
  if (!savedFront && !awaitingContinue) turns.bind(primary.sprite,
    () => primary.disabled ? -1 : focus,
    (x,y) => Math.abs(x-primaryX) <= primaryWidth/2 && Math.abs(y-room.drop-633) <= theme.height.primary/2);
  const readableCells=new Set([...level.sources,...level.targets,...(level.filters??[])].map(item=>item.cell));
  for(const cell of [...level.walls,...level.sockets,...(level.prismSockets??[]),
      ...(level.portals??[]).flat(),...(level.rails??[]).flat()]) readableCells.add(cell);
  function actionName() {
    if(awaitingContinue) return t('viewResult');
    if(savedFront) return t('continue');
    if(state.won) return t('cleared');
    const piece=state.board.find(p=>p.cell===focus);
    if(selected!==null) {
      if(selected===focus) return state.board[chosenPiece]?.kind==='stone' ? t('cancel') : t('rotate');
      if(state.board[chosenPiece]?.kind==='stone') return terms.push;
      return t(selected<0 ? 'place' : 'move');
    }
    if(piece && !piece.fixed) return piece.kind==='stone' ? terms.push : t('rotate');
    if(!piece && portable.some(i=>state.board[i].cell<0)) return t('tray');
    return t('inspect');
  }
  const keyLine = front ? [] : [{action:t('rotate'),key:'enter',pad:'a',touch:'↻'},{action:t('undo'),key:'z',touch:'↶'},
    {action:t('hint'),key:'h',pad:'y',touch:'?'}];
  const keyHints = front ? undefined : game.hints(keyLine);
  if (!front) inlayNativePause(game,wing);
  wing.pause.items([{text:t('saveMap'), tap:() => { wing.pause.close(); toMap(); }}]);
  // While a sheet asks something, the bay, the board and its tools wait behind it, out of focus.
  const behind=[game.world,head,deck];
  let priorPause=false;
  function wait(on:boolean) {
    if(!deck.isDisposed) {
      board.inputEnabled(!on);
      deck.touchChildren=!on;
      // The keys under the tools do nothing now, and the line that names them would lie over the sheet's dark.
      keyHints?.set(on ? [] : keyLine);
    }
    if(on) {priorPause=wing.pause.enabled;wing.pause.enabled=false;}
    else wing.pause.enabled=priorPause;
  }
  const question=createSheet(game,225,560,behind,body=>{
    game.sprite(g=>glass(g,225,560,396,208),body);
    const lines=paragraph(game,body,t('resetConfirm'),225,494,20,352,27,{align:'center'});
    if(lines.length>1) for(const line of lines) line.y-=14;
    pageButton(wing,t('reset'),{x:120,y:604,width:148,role:'danger',layer:body},requestReset);
    pageButton(wing,t('cancel'),{x:305,y:604,width:192,role:'primary',layer:body},cancel);
  });
  function showQuestion(on:boolean) {
    if(confirming===on) return;
    confirming=on;
    question.set(on);
    wait(on);
  }
  const hintDialog=createHintDialog(game,wing,message=>feedback(message,2),wait,behind);
  let shownHint=state.hintAction;
  let hintText=hintInstruction(wing);
  function blocked() {return confirming || changing || game.paused || wing.pause.paused || hintDialog.phase()!=='closed';}
  function requestHint() {if(state.won) wing.ui.toast(t('developing'));else if(!blocked()) hintDialog.open();}
  music(game,chapter!.music);
  function feedback(message: string, seconds = 1.4) {
    setNotice(message); noteTime = seconds;
  }
  function persist() {
    if (!saveGame(wing)) feedback(t('saveError'), 3);
  }
  function toMap() {
    if (blocked()) return;
    if (state.won && board.winTime() < board.returnStartsAt()+setting(wing,'returnDuration')+setting(wing,'developDuration')+setting(wing,'plateHold')-.09) {wing.ui.toast(t('developing'));return;}
    persist(); go('map');
  }
  function fail() {
    sound(game, 'blocked'); feedback(t('invalid')); wing.emitEvent('miss', t('invalid'));
  }
  function clearSelection() { selected=null; chosenPiece=-1; }
  function submit(action: Action) {
    if (blocked() || state.won) return;
    const priorStars = state.records[level.id]?.stars ?? 0;
    const previouslyLit = state.trace.lit;
    if (!perform(action)) { fail(); return; }
    sound(game, action.kind === 'push' ? 'scrape' : action.kind === 'rotate' ? 'rotate' : 'seat');
    wing.emitEvent('hit', action.kind === 'push' ? terms.push : action.kind === 'rotate' ? t('rotate') : t('place'));
    clearSelection();
    persist();
    if (state.won) {
      // Publish the return caption in update, alongside the committed crystal count.
      const gain = state.records[level.id].stars - priorStars;
      const lastCrystal = boardCellCenter(state.trace.lit.find(cell=>!previouslyLit.includes(cell)) ?? level.targets[0].cell,level.size);
      if(!game.reducedMotion) {game.hitStop(setting(wing,'crystalStop'));game.shake(setting(wing,'crystalShake'),setting(wing,'shakeDuration'));}
      if (openWater && gain > 0 && !game.reducedMotion) {
        // Let the player follow each star from the crystal to the score.
        for (let i = 0; i < gain; i++) {
          const star = art(game, wing, 'ui-star', lastCrystal.x, lastCrystal.y, 32, 32, deck);
          const offset = i - (gain - 1) / 2;
          game.tween(star)
            .to({x: lastCrystal.x + offset * 42, y: lastCrystal.y - 69 + 10 * Math.abs(offset)}, .24, 'quadOut')
            .to({y: lastCrystal.y - 77 + 10 * Math.abs(offset)}, .21 + .08 * i, 'quadOut')
            .to({x: 337, y: statusY, scaleX: .48, scaleY: .48, alpha: .12}, .28, 'quadOut');
          game.after(.8 + .08 * i, () => {if (!star.isDisposed) game.remove(star);});
        }
      } else if(gain>0) {
        const words=t('starGain',{n:gain});
        wing.juice.popup(Math.max(90,Math.min(360,lastCrystal.x)),lastCrystal.y-28+room.drop,words,
          {size:22,color:0xffe3a8,rise:game.reducedMotion ? 0 : 26});
        const shown=game.ui.getChildAt(game.ui.numChildren-1) as PlayText;
        if(shown.text===words) {shown.stroke=3.25;shown.strokeColor=night;}
      }
      wing.emitEvent('milestone', level[en?'en':'zh']);
      wing.emitEvent('win',level[en?'en':'zh']);
      wing.commercial.track('level_win',attempt());
      if (!priorStars && level.teaches) wing.commercial.track('tutorial_complete',{...attempt(),lesson:level.teaches});
      if (gain>0 && priorStars>0) wing.commercial.track('upgrade',{...attempt(),kind:'stars',before:priorStars,after:priorStars+gain});
      else if (!priorStars && state.levels[state.current+1]) wing.commercial.track('upgrade',{
        ...attempt(),kind:'level_unlock',unlocked:state.current+2
      });
    }
  }
  const spectra = rowsOf<{mask:number; zh:string; en:string}>(wing,'spectra');
  const colorName = (mask:number) => spectra.find(p=>p.mask===mask)?.[en?'en':'zh'] ?? terms.dark;
  function inspectCrystal(cell:number,required:number) {
    const received=state.trace.received[cell] ?? 0;
    const marks=readComponents(required,received);
    const missing=marks.filter(m=>m.state==='missing').map(m=>colorName(m.bit));
    const excess=marks.filter(m=>m.state==='excess').map(m=>colorName(m.bit));
    const lines=[t('required',{color:colorName(required)}),received ? t('received',{color:colorName(received)}) : terms.unlit];
    if(missing.length) lines.push(terms.missing+' '+missing.join(' + '));
    if(excess.length) lines.push(terms.excess+' '+excess.join(' + '));
    feedback(lines.join(' · '),4);
  }
  function pressCell(cell: number) {
    if (blocked()) return;
    const target = level.targets.find(p => p.cell === cell);
    if(state.won) {
      if(target && board.winTime()<board.returnStartsAt()+setting(wing,'returnDuration')+setting(wing,'developDuration')) {
        inspectingWin=true;inspectCrystal(cell,target.color);
      }
      return;
    }
    focus = cell;
    const gate=board.inspectPortal(cell);
    if(gate) {clearSelection();sound(game,'tap');feedback(gate,2.8);return;}
    if (selected !== null && chosenPiece >= 0) {
      const chosen=state.board[chosenPiece];
      if (chosen.cell !== cell) {
        if (chosen.kind==='stone') pushStone(chosen.cell,cell);
        else movePiece(chosen.cell,cell,chosenPiece);
        return;
      }
      clearSelection();
      if(chosen.kind==='stone') return;
    }
    const piece = state.board.findIndex(p => p.cell === cell);
    if (piece >= 0) {
      if(state.board[piece].kind==='stone') {
        chosenPiece=piece; selected=cell;
        focus=stoneDestinations(level,state.board,piece)[0] ?? cell;
        sound(game,'tap'); feedback(terms.push+'  ·  '+terms.rail); return;
      }
      if(state.board[piece].fixed) {sound(game,'tap'); feedback(state.board[piece].kind==='prism' ? terms.fixedPrism : terms.fixed); return;}
      submit({kind:'rotate',piece}); return;
    }
    const source = level.sources.find(p => p.cell === cell);
    const pane = level.filters?.find(p=>p.cell===cell);
    if(target) {
      inspectCrystal(cell,target.color);
    } else if(pane) {
      sound(game,'tap');feedback(filterReading(pane.color,cell,state.trace,terms,colorName),2.4);
    } else if(source) {
      feedback(terms.source+'  ·  '+colorName(source.color)+'  '+['↑','→','↓','←'][source.dir]);
    } else if(level.prismSockets?.includes(cell)) {
      feedback(terms.prismSocket);
    } else if(level.sockets.includes(cell)) feedback(t('teachSeat'));
    else if(level.walls.includes(cell)) feedback(terms.reef);
    else if(level.rails?.some(edge=>edge.includes(cell))) feedback(terms.rail);
  }
  function pushStone(from:number, to:number) {
    if (blocked() || state.won || from===to) return;
    const piece=state.board.findIndex(p=>p.cell===from && p.kind==='stone');
    if(piece>=0) submit({kind:'push',piece,to});
  }
  function movePiece(from: number,to:number, pieceIndex?:number) {
    if (blocked() || state.won) return;
    const piece = pieceIndex ?? state.board.findIndex(p => p.cell === from && p.portable);
    if (state.board[piece]?.portable && state.board[piece].cell===from && from !== to) submit({kind:'move',piece,to});
  }
  function chooseTray(pieceIndex?:number) {
    if(state.won) {wing.ui.toast(t('developing'));return;}
    if (trayDragging || blocked()) return;
    const index=pieceIndex ?? portable[trayFocus];
    const mirror=state.board[index];
    if (!mirror?.portable) return;
    if (chosenPiece===index) {
      if(mirror.cell>=0) movePiece(mirror.cell,-1,index);
      else clearSelection();
      return;
    }
    chosenPiece=index; selected=mirror.cell; trayFocus=portable.indexOf(index);
    const sockets=mirror.kind==='prism' ? level.prismSockets ?? [] : level.sockets;
    focus=sockets.find(c=>!state.board.some(p=>p.cell===c)) ?? Math.max(0,mirror.cell);
    group=0;
    sound(game,'tap'); feedback(mirror.kind==='prism' ? t(mirror.cell<0?'place':'move')+'  ·  '+terms.prismSocket :
      mirror.cell<0 ? t('teachSeat') : t('move')+'  ·  '+t('socketName'));
  }
  function rewind() {
    if(state.won) {wing.ui.toast(t('developing'));return;}
    if (blocked()) return;
    if (!undo()) {wing.ui.toast(t('noUndo'));return;}
    clearSelection(); sound(game,'undo'); feedback(t('undo')); persist();
  }
  function cancel() {
    if(turns.cancel(false)) return;
    if(hintDialog.phase()!=='closed') {hintDialog.cancel();return;}
    clearSelection(); showQuestion(false);
  }
  function requestReset() {
    if(state.won) {wing.ui.toast(t('developing'));return;}
    if (changing || hintDialog.phase()!=='closed') return;
    if (!confirming) { showQuestion(true); return; }
    wing.commercial.track('level_lose',{...attempt(),reason:'confirmed_restart'});
    showQuestion(false); restart(); elapsed=0;
    wing.commercial.track('level_start',attempt());
    clearSelection(); sound(game,'reset'); feedback(t('reset')); persist();
  }
  function update(dt: number) {
    question.step(dt);hintDialog.step(dt);
    if(changing) return;
    if (blocked() || game.keys.pressed('Tab','pad:r1','pad:l1','left','right','up','down',
        'pad:left','pad:right','pad:up','pad:down','z','pad:x','r','h','pad:y','m')) turns.cancel();
    if (game.keys.pressed('pad:b','Backspace','escape') && turns.cancel(false)) return;
    turns.update(dt);
    const preview = turns.preview();
    if(hintDialog.phase()!=='closed') { hintDialog.keys();return; }
    if (confirming) {
      if(game.keys.pressed('escape','enter','space','pad:a','pad:b')) cancel();
      else if(game.keys.pressed('r')) requestReset();
      return;
    }
    elapsed+=dt; noteTime-=dt;
    if(shownHint!==state.hintAction) {
      shownHint=state.hintAction;hintText=hintInstruction(wing);noteTime=0;
    }
    if (preview) {
      const lit = preview.trace.lit.length + '/' + level.targets.length;
      const exit = preview.key ? (preview.key === 'pad:a' ? 'B' : 'Esc') : '';
      setNotice(en ? 'Preview ' + lit + '\nRelease to turn. ' + (exit || 'Slide off') + ' to cancel.'
        : '试光 ' + lit + '  ·  松开转镜，' + (exit || '滑出') + '取消');
      noteTime = 0;
    } else if (noteTime <= 0 && !state.won) setNotice(hintText || hint);
    moves.text=t('steps',{n:state.moves});
    chapterLine.text=level.id+'  ·  '+t('lit',{n:state.trace.lit.length,total:level.targets.length});
    const title=preview && !savedFront ? (en ? 'Release to turn' : '松开转镜') : actionName();
    if(primary.text!==title) primary.text=title;
    let why='';
    if(state.won && !awaitingContinue) why=t('developing');
    else if(!savedFront && !awaitingContinue) {
      if(selected!==null && selected!==focus &&
          !legalActions(level,state.board).some(a=>a.piece===chosenPiece && a.to===focus)) why=t('invalid');
      else if(title===t('inspect') && !readableCells.has(focus) && !state.board.some(p=>p.cell===focus)) why=t('selectCell');
    }
    if(why && why!==primary.why) primary.disable(why);
    else if(!why && primary.disabled) primary.enable();
    tools[0].waits(state.moves===0 || state.won);
    tools[1].waits(state.won);
    tools[2].waits(state.won);
    tools[3].waits(state.won && !awaitingContinue);
    for (const {index,ordinal,control,waits,kit,trayName,pin,moveMark} of trayEntries) {
      const piece=state.board[index], active=chosenPiece===index;
      control.label.text=(piece.cell===-1 || active ? trayName : t('move'))+(portable.length>1?' '+(ordinal+1):'');
      waits(state.won);
      control.scaleX=control.scaleY=keyboard && group===1 && trayFocus===ordinal ? 1.06 : 1;
      kit.alpha=piece.cell===-1 || active ? 1 : .45;
      kit.visible=portable.length===1 || trayDragging;
      kit.rotation=piece.slash ? 0 : 90;
      moveMark.visible=piece.cell>=0 || active;
      const hinted=state.hintAction?.piece===index && (piece.cell===-1 || state.hintAction.to===-1);
      pin.visible=hinted || active;
      if(pin.visible) pin.alpha=game.reducedMotion || !hinted ? 1 : .72+.28*Math.sin(game.time*4);
    }
    board.update(dt, group===0 && !state.won ? focus : -1, selected, chosenPiece);
    beacon?.(elapsed,!!preview,(preview?.trace ?? state.trace).lit.length>0,board.winTime());
    if(state.won) {
      const time = board.winTime();
      const lead = board.returnStartsAt();
      if(!awaitingContinue && (!inspectingWin || noteTime<=0)) {
        const steadyMix = level.demo==='mix' && time<lead;
        setNotice(steadyMix ? t('received',{color:colorName(3)}) : time<lead+setting(wing,'returnDuration') ? returnText : developText);
      }
      if(awaitingContinue && game.keys.pressed('enter','space','pad:a')) go('result');
      else if(!awaitingContinue && !changing && time >= lead+setting(wing,'returnDuration')+setting(wing,'developDuration')+setting(wing,'plateHold')) {changing=true;go('result');}
      return;
    }

    if (game.keys.pressed('z','pad:x')) rewind();
    if (game.keys.pressed('h','pad:y')) {requestHint();return;}
    if (game.keys.pressed('r')) {requestReset();return;}
    if (game.keys.pressed('m')) toMap();
    if (game.keys.pressed('pad:b','Backspace')) cancel();
    if (game.keys.pressed('Tab','pad:r1','pad:l1')) { keyboard=true; group=(group+1)%(hasTray?3:2); }
    const dx=Number(game.keys.pressed('right','pad:right'))-Number(game.keys.pressed('left','pad:left'));
    const dy=Number(game.keys.pressed('down','pad:down'))-Number(game.keys.pressed('up','pad:up'));
    if(dx||dy) {
      keyboard=true;
      if(group===0) {
        const row=Math.max(0,Math.min(level.size-1,Math.floor(focus/level.size)+dy));
        const col=Math.max(0,Math.min(level.size-1,focus%level.size+dx));
        focus=row*level.size+col;
      } else if(hasTray && group===1) trayFocus=(trayFocus+dx+portable.length)%portable.length;
      else tool=(tool+dx+tools.length)%tools.length;
    }
    const onTools=group===(hasTray?2:1);
    for(let i=0;i<tools.length;i++) tools[i].node.scaleX=tools[i].node.scaleY=keyboard&&onTools&&tool===i?1.08:1;
    const actionKey = ['enter','space','pad:a'].find(key => game.keys.pressed(key));
    if(actionKey) {
      if(group===0 && savedFront) resume();
      else if(group===0) {
        if(!turns.key(actionKey,focus)) pressCell(focus);
      }
      else if(onTools) [rewind,requestReset,requestHint,toMap][tool]();
      else chooseTray();
    }
  }
  let ended=false;
  /** Ends what asks something over the desk. Whoever leaves the screen may call it, and the screen itself calls it, too. */
  function dispose() {
    if(ended) return;
    ended=true;
    turns.dispose();stopBack();showQuestion(false);question.drop();hintDialog.dispose();
  }
  return {deck,cell:pressCell,tray:chooseTray,movePiece,pushStone,rewind,reset:requestReset,cancel,resetPending:()=>confirming,update,
    hint:requestHint,watchHint:hintDialog.watch,hintPhase:hintDialog.phase,dispose};
}
