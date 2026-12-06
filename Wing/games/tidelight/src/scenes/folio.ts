import { rowsOf } from '../content.ts';
import type { PlayGame, Sprite } from '@egret/2d';
import { wrapPlayWords } from '@egret/2d';
import type { WingContext, WingScene } from '@egret/wing/runtime';
import { landfallChord, music, sound } from '../audio.ts';
import { chapterFinished, currentLevel, galleryReady, highestOpenLevel, layoutRevision, report, state } from '../state.ts';
import { applyAction, initialBoard, starsFor, trace } from '../rules.ts';
import { art, backdrop, label, theme, paintPlate, tablePrint } from './chrome.ts';
import { chapterPlates, type Plate, chapterNumeral, fitPainting, gallerySpread, paneExposure } from '../assembly.ts';
import { inlayNativePause } from './pause-inlay.ts';
import { holdMounted, prepareFrame, registerPage } from './presentation.ts';

interface Chapter {
  id:string; order:number; zh:string; en:string; paintingZh:string; paintingEn:string;
  paintEffect?:string; verseZh:string; verseEn:string; art:string; rows:number; cols:number;
  galleryTitleZh?:string; galleryTitleEn?:string; galleryCaptionZh?:string; galleryCaptionEn?:string;
  galleryOpenZh?:string; galleryOpenEn?:string;
}
interface FolioActions {play(index:number,replay?:boolean):void; next():void; home():void; go(scene:string):void}
export let paintingUnveiled = false;
interface Choice {x:number; y:number; width:number; height:number; select:()=>void}
const brass = 0xdcae70, ivory = 0xf7e9cc, mist = 0xaac5c3, ink = 0x0d1b28;
function chapters(wing:WingContext) {
  const overrides=rowsOf<Plate>(wing,'panels');
  return [...rowsOf<Chapter>(wing,'chapters')].sort((a,b)=>a.order-b.order).map(ch=>{
    const panes=chapterPlates(ch,state.levels,overrides);
    return {...ch,rows:Math.max(ch.rows,...panes.map(p=>p.row+1))};
  });
}
function chapterFor(wing:WingContext) {
  const all=chapters(wing);
  return all.find(ch=>ch.id===currentLevel()?.chapter) ?? all[0];
}
function plates(wing:WingContext,ch:Chapter) {
  return chapterPlates(ch,state.levels,rowsOf<Plate>(wing,'panels'));
}
function localized(wing:WingContext, zh:string, en:string) { return wing.language === 'en' ? en : zh; }
function captionLines(text:string,units:number) {
  const lines=wrapPlayWords(text,units);
  for(let i=1;i<lines.length;i++) {
    const hanging=lines[i].match(/^[，。！？、；：）》】〕〉”’」』]+/);
    if(hanging){lines[i-1]+=hanging[0];lines[i]=lines[i].slice(hanging[0].length);}
  }
  return lines.filter(Boolean);
}
function galleryButton(w:WingContext,last:Chapter) {
  return localized(w,last.galleryOpenZh,last.galleryOpenEn) || w.text('folioTitle');
}

function createPage(game:PlayGame,wing:WingContext) {
  const layer = game.sprite(undefined,game.ui);
  const choices: Choice[] = [];
  let focus = 0;
  let keyboard = false;
  let lastFocusTone=-Infinity;
  let indicated=-1;
  let ring: Sprite;
  const keep = <T extends Sprite>(sprite:T):T => { layer.addChild(sprite); return sprite; };
  const words = (text:string,x:number,y:number,size:number,color=ivory,align:'center'|'left'|'right'='center',bold=false) =>
    keep(label(game,text,x,y,size,color,align,bold));
  function paintFocus() {
    if (!ring) ring = game.sprite(undefined,layer);
    const g = ring.graphics.clear();
    const target = choices[focus];
    if (!target || !keyboard) return;
    if(indicated!==focus && game.time-lastFocusTone>=.10) {
      sound(game,'tap',.83);
      lastFocusTone=game.time;
    }
    indicated=focus;
    const x = target.x-target.width/2-2, y=target.y-target.height/2-2;
    g.lineStyle(2,0xffdf9c,.95).drawRect(x,y,target.width+4,target.height+4);
  }
  function press(text:string,x:number,y:number,width:number,select:()=>void,primary=false,why='') {
    const role=primary ? 'primary' : 'secondary';
    const height=theme.height[role];
    wing.ui.button(text,{x,y,width,height,role,disabled:Boolean(why),why,layer,size:primary?20:17},select);
    if(primary && !why) focus=choices.length;
    choices.push({x,y,width,height,select:()=>{if(why) wing.ui.toast(why);else {sound(game,'tap');select();}}});
  }
  function step() {
    if (!choices.length) return;
    let dx=0, dy=0;
    if (game.keys.pressed('left','pad:left')) dx=-1;
    else if (game.keys.pressed('right','pad:right')) dx=1;
    else if (game.keys.pressed('up','pad:up')) dy=-1;
    else if (game.keys.pressed('down','pad:down')) dy=1;
    if (game.keys.pressed('Tab','pad:r1','pad:l1')) {
      focus=(focus+(game.keys.pressed('pad:l1') || game.keys.down('shift') ? choices.length-1 : 1)) % choices.length;
      keyboard=true;
      paintFocus();
    } else if (dx || dy) {
      const origin=choices[focus];
      let best=Infinity, next=focus;
      choices.forEach((c,index)=>{
        const x=c.x-origin.x,y=c.y-origin.y;
        const forward=x*dx+y*dy;
        if (forward<=1) return;
        const distance=forward+3*Math.abs(x*dy-y*dx);
        if (distance<best) {best=distance; next=index;}
      });
      focus=next; keyboard=true; paintFocus();
    } else if (game.keys.pressed('enter','space','pad:a')) choices[focus].select();
  }
  return {layer,choices,words,press,step,keep};
}
type Page = ReturnType<typeof createPage>;

function border(game:PlayGame,layer:Sprite,cx:number,cy:number,w:number,h:number,color:number,alpha:number) {
  return game.sprite(g=>g.lineStyle(1,color,alpha).drawRect(cx-w/2,cy-h/2,w,h),layer);
}

function giltFrame(game:PlayGame, wing:WingContext,layer:Sprite,x:number,y:number,width:number,height:number) {
  return art(game,wing,'album-frame',x,y,width+8,height+8,layer);
}

interface MosaicOptions {
  hide?:string;
  interactive?:boolean;
  select?:(index:number)=>void;
  selected?:number;
  reject?:(index:number)=>void;
}
function mosaic(game:PlayGame,wing:WingContext,page:Page,ch:Chapter,top:number,size:number,options:MosaicOptions={}) {
  const width=size*ch.cols, height=size*ch.rows, left=225-width/2;
  const available=state.levels.filter(level=>level.chapter===ch.id);
  const panelRows=plates(wing,ch);
  const ground=game.rect(225,top+height/2,width+10,height+10,0x21353b,page.layer);
  border(game,page.layer,225,ground.y,width+10,height+10,brass,.56);
  if (available.length) tablePrint(game,wing,ch.art,225,top+height/2,width,height,page.layer);
  if (options.interactive) giltFrame(game,wing,page.layer,225,top+height/2,width,height);
  const glass=options.interactive ? undefined : game.sprite(undefined,page.layer).graphics;
  for (const plate of panelRows) {
    const level=available.find(l=>l.id===plate.level && l.panel===plate.id);
    if(!level) continue;
    const {row,col}=plate;
    const index=state.levels.indexOf(level);
    const recorded=state.records[level.id];
    const open=index<highestOpenLevel();
    const x=left+(col+.5)*size,y=top+(row+.5)*size;
    const opacity=recorded && level.id!==options.hide ? .07 : open ? .77 : .92;
    if(glass) {
      glass.lineStyle(1,open ? brass : mist,open ? .67 : .18).beginFill(ink,opacity)
        .drawRect(x-size/2+.5,y-size/2+.5,size-1,size-1).endFill();
      continue;
    }
    const face=game.rect(x,y,size-1,size-1,ink,page.layer);
    face.alpha=opacity;
    border(game,page.layer,x,y,size-1,size-1,open ? brass : mist,open ? .67 : .18);
    if(index===options.selected) {
      border(game,page.layer,x,y,size-5,size-5,0xffdb8e,1);
      border(game,page.layer,x,y,size-9,size-9,brass,.82);
    }
    const number=String(index+1).padStart(2,'0');
    page.words(number,x-size/2+9,y-size/2+12,13,open?ivory:0x778e92,'left',true);
    if (recorded) {
      const starY = y + size / 2 - 12;
      const badge = game.rect(x, starY, recorded.stars * 17 + 6, 20, ink, page.layer);
      badge.alpha = .9;
      for(let n=0;n<recorded.stars;n++) art(game,wing,'ui-star',x+(n-(recorded.stars-1)/2)*17,starY,16,16,page.layer);
    } else if (!open) {
      const lock=art(game,wing,'ui-lock',x,y+1,16,16,page.layer);
      lock.alpha=.52;
    } else {
      game.sprite(g=>{
        const r=5;
        g.lineStyle(1,brass,.9).moveTo(x,y-r).lineTo(x+r,y).lineTo(x,y+r).lineTo(x-r,y).lineTo(x,y-r);
      },page.layer);
    }
    const select = () => { if(open) options.select?.(index); else options.reject?.(index); };
    // Registered above the painted glass so a tap also works directly on the plate number.
    const hit=game.rect(x,y,size-2,size-2,0xffffff,page.layer);
    hit.alpha=.001;
    const name=wing.text('chapterLevel',{chapter:localized(wing,ch.zh,ch.en),n:index+1});
    game.onTap(hit,select,{name:name+' · '+(recorded?wing.text('completed'):open?localized(wing,level.zh,level.en):wing.text('locked'))});
    page.choices.push({x,y,width:size-4,height:size-4,select});
  }
}

function totalStars(wing:WingContext) { return wing.text('totalStars',{n:Number(report().totalStars)}); }

function filePane(game:PlayGame,w:WingContext,page:Page,ch:Chapter,top:number,maxHeight:number,duration:number) {
  const level=currentLevel();
  const size=fitPainting(ch,390,maxHeight).cell;
  mosaic(game,w,page,ch,top,size,{hide:level.id});
  const plate=plates(w,ch).find(p=>p.id===level.panel)!;
  const x=225+(plate.col+.5-ch.cols/2)*size,y=top+(plate.row+.5)*size;
  const piece=paintPlate(game,w,plate,ch,225,394,380,page.layer);
  const factor=size/380;
  if(game.reducedMotion) {
    piece.x=x;piece.y=y;piece.scaleX=factor;piece.scaleY=factor;piece.alpha=.05;
    return ()=>game.tween(piece).to({alpha:1},duration,'quadOut');
  }
  return ()=>game.tween(piece).to({x,y,scaleX:factor,scaleY:factor},duration,'quadOut');
}

/** File a routine plate on the workbench during a continuous demonstration. */
export async function fileOnDesk(game:PlayGame,w:WingContext,done:(page:Sprite)=>void) {
  const ch=chapterFor(w),level=currentLevel();
  const release=holdMounted(game,undefined,true);
  let page:Page,startFiling:()=>void;
  try {
    await prepareFrame(game,w,tracked=>{
      page=createPage(game,tracked);
      game.rect(225,436,394,478,ink,page.layer);
      page.words(w.text('tileFiled'),225,232,22,ivory,'center',true);
      startFiling=filePane(game,tracked,page,ch,283,240,.28);
      const earned=starsFor(state.moves,level.par);
      for(let i=0;i<earned;i++) art(game,tracked,'ui-star',225+(i-(earned-1)/2)*38,561,28,28,page.layer);
      page.words(w.text('steps',{n:state.moves})+'   /   '+w.text('par',{n:level.par}),225,611,17,brass);
    });
  } finally {release();}
  if(w.scenes.current!=='level' || currentLevel()!==level || page.layer.isDisposed) return;
  startFiling();
  game.after(.32,()=>{
    if(w.scenes.current!=='level' || currentLevel()!==level) return;
    done(page.layer);
  });
}

// A cleared plate can still have an unfinished replay. Selecting it resumes that draft.
function selectingFinishedDraft(index:number) {
  if (index === state.current) return state.won;
  const level = state.levels[index];
  if (!state.records[level.id]) return false;
  const draft = state.drafts[level.id];
  if (!draft) return true;
  let board = initialBoard(level);
  for (const action of draft.history) {
    const next = applyAction(level,board,action);
    if (!next) return false;
    board = next;
  }
  return trace(level,board).won;
}

export function registerFolio(wing:WingContext,actions:FolioActions):void {
  paintingUnveiled=false;
  let active:Page;
  let back:()=>void;
  let endingRecorded=false;
  let animate:((dt:number)=>void)|undefined;
  const goMap=()=>actions.go('map');
  function update(dt:number,game:PlayGame) {
    animate?.(dt);
    if (game.keys.pressed('pad:b','Backspace','backspace') && back) back();
    else active?.step();
  }
  // The editor may open a result or ending directly on an unfinished save.
  // Show its actual chart and a route back to the draft.
  function unfinished(game:PlayGame,w:WingContext,ch:Chapter) {
    const page=active=createPage(game,w);
    const levels=state.levels.filter(l=>l.chapter===ch.id);
    const n=levels.filter(l=>state.records[l.id]).length;
    page.words(w.text('folioTitle'),225,54,32,ivory,'center',true);
    page.words(localized(w,ch.paintingZh,ch.paintingEn),225,124,22,brass);
    mosaic(game,w,page,ch,185,fitPainting(ch,390,365).cell);
    page.words(w.text('chapterProgress',{n,total:levels.length})+'    ·    '+totalStars(w),225,578,17);
    page.press(w.text('resume'),225,650,258,()=>actions.play(highestOpenLevel()-1),true);
    page.press(w.text('backFolio'),225,732,192,goMap);
    back=goMap;
  }
  registerPage(wing,'map',{
    label:wing.text('map'),
    setup(game,w) {
      animate=undefined;
      inlayNativePause(game,w);
      music(game,'folio'); 
      const all=chapters(w);
      let index=Math.max(0,all.findIndex(ch=>ch.id===currentLevel()?.chapter));
      let scenery:Sprite | undefined;
      let zoom=false;
      let selected=-1;
      let page:Page|undefined;
      function render() {
        if (page) game.remove(page.layer);
        page=createPage(game,w);
        active=page;
        const ch=all[index], pool=state.levels.filter(l=>l.chapter===ch.id);
        if(scenery) game.remove(scenery);
        scenery=backdrop(game,w,ch.id);
        const earned=pool.map(l=>state.records[l.id]).filter(Boolean);
        const total=pool.length, starSum=earned.reduce((sum,rec)=>sum+rec.stars,0);
        page.words(w.text('folioTitle'),225,69,30,ivory,'center',true);
        page.words(localized(w,ch.zh,ch.en)+'   /   '+String(ch.order).padStart(2,'0'),225,123,19,brass,'center',true);
        page.words(w.text('chapterProgress',{n:earned.length,total})+'    ·    '+w.text('chapterStars',{n:starSum,total:total*3}),225,164,15,mist);
        const opened=pool.map(level=>state.levels.indexOf(level)).filter(i=>i<highestOpenLevel());
        if(!opened.includes(selected)) selected=opened.at(-1) ?? -1;
        const previous=pool.length ? state.levels.indexOf(pool[0])-1 : -1;
        const lockedReason=previous>=0 ? w.text('needPlate',{n:previous+1}) : w.text('passChapter');
        if (zoom) {
          const {width,height}=fitPainting(ch,390,350);
          tablePrint(game,w,ch.art,225,371,width,height,page.layer);
          giltFrame(game,w,page.layer,225,371,width,height);
        } else {
          mosaic(game,w,page,ch,190,fitPainting(ch,390,350).cell,{interactive:true,selected,select:i=>{
            sound(game,'tap');selected=i;render();
          },reject:i=>w.ui.toast(w.text('needPlate',{n:i}))});
        }
        page.words(totalStars(w),225,550,17,mist);
        const turn=(delta:number)=>{index=(index+delta+all.length)%all.length;selected=-1;zoom=false;render();};
        page.press(w.text('prevChapter'),80,604,137,()=>turn(-1));
        page.press(w.text('nextChapter'),370,604,137,()=>turn(1));
        if(!zoom) page.press(w.text('viewPlate'),225,604,137,()=>{zoom=true;render();},false,
          chapterFinished(ch.id)?'':w.text('needPainting',{n:total-earned.length}));
        if(zoom) page.press(w.text('map'),225,683,288,()=>{zoom=false;render();},true);
        else page.press(selected<0?w.text('passChapter'):w.text('openPlate',{n:selected+1}),225,683,288,
          ()=>actions.play(selected,selectingFinishedDraft(selected)),true,selected<0?lockedReason:'');
        if(galleryReady(all)) {
          page.press(w.text('back'),100,762,166,actions.home);
          page.press(galleryButton(w,all.at(-1)),313,762,222,()=>actions.go('end'));
        } else page.press(w.text('back'),225,762,168,actions.home);
        back=actions.home;
      }
      render();
    },update
  });

  registerPage(wing,'result',{
    pause:false,label:wing.text('cleared'),
    setup(game,w) {
      animate=undefined;
      music(game,'folio'); backdrop(game,w,currentLevel().chapter);
      const page=active=createPage(game,w);
      const level=currentLevel(), ch=chapterFor(w);
      if (!state.won || !state.records[level.id]) {
        game.remove(page.layer);
        unfinished(game,w,ch);
        return;
      }
      const record=state.records[level.id];
      const earned=starsFor(state.moves,level.par);
      page.words(w.text('chapterLevel',{chapter:localized(w,ch.zh,ch.en),n:state.current+1}),225,72,16,brass);
      page.words(w.text('cleared'),225,121,35,ivory,'center',true);
      page.words(localized(w,level.zh,level.en),225,168,17,mist);
      filePane(game,w,page,ch,228,215,game.reducedMotion ? .42 : .65)();
      page.words(w.text('tileFiled'),225,469,14,mist);
      for(let i=0;i<3;i++){
        const star=art(game,w,'ui-star',177+i*48,519,33,33,page.layer);
        const restrained=game.reducedMotion;
        star.alpha=.12;
        if(i<earned) game.after(.65+i*.10,()=>{
          if(w.scenes.current!=='result' || page!==active) return;
          sound(game,'star');
          if(!restrained){star.y+=7;game.tween(star).to({y:519,alpha:1},.22,'quadOut');}
          else game.tween(star).to({alpha:1},.2,'quadOut');
        });
      }
      page.words(w.text('earnedStars',{n:earned}),225,553,15,brass);
      page.words(w.text('steps',{n:state.moves})+'   /   '+w.text('par',{n:level.par})+'   /   '+w.text('best',{n:record.bestByRevision[layoutRevision(level)] ?? state.moves}),225,590,17);
      const next=state.levels[state.current+1];
      page.press(w.text(next?.chapter===ch.id?'next':'viewPlate'),225,651,298,actions.next,true);
      page.press(w.text('replay'),135,734,153,()=>actions.play(state.current,true));
      page.press(w.text('map'),315,734,153,goMap);
      back=goMap;
    },update
  });
  const exhibition:WingScene = {
    pause:false,label:wing.text('folioTitle'),
    setup(game,w) {
      animate=undefined;
      paintingUnveiled=false;
      const ch=chapterFor(w);
      backdrop(game,w,ch.id);
      const available=state.levels.filter(level=>level.chapter===ch.id);
      const whole=chapterFinished(ch.id);
      if (!whole) {music(game,'folio');unfinished(game,w,ch);return;}
      music(game,'daybreak');
      const page=active=createPage(game,w);
      page.words(w.text('folioTitle'),225,22,14,brass);
      const heading=localized(w,ch.paintingZh,ch.paintingEn);
      page.words(heading,225,46,33,ivory,'center',true);
      const size=fitPainting(ch,390,413).cell, top=130, left=225-ch.cols*size/2;
      const width=ch.cols*size,height=ch.rows*size;
      game.rect(225,top+height/2,width+10,height+10,0x222e31,page.layer);
      const painting=tablePrint(game,w,ch.art,225,top+height/2,width,height,page.layer);
      const pieces=game.sprite(undefined,page.layer);
      const glass=plates(w,ch).map(p=>({
        row:p.row,col:p.col,sprite:paintPlate(game,w,p,ch,left+(p.col+.5)*size,top+(p.row+.5)*size,size,pieces)
      }));
      // A dim contact print keeps all fifteen designs visible while the
      // individual glass textures are transferred to the new scene.
      painting.alpha=.56;
      giltFrame(game,w,page.layer,225,top+height/2,width,height);
      const seams=game.sprite(undefined,page.layer);
      const lens=game.sprite(undefined,page.layer);
      lens.blendMode='add';
      const petals=[
        [.352,.264,0xf49cb0], [.478,.215,0xc4d8ff], [.620,.252,0xbcdeb6],
        [.694,.332,0xffc18b], [.519,.384,0xf5bce5], [.353,.353,0x9be1dc],
        [.445,.305,0xffeab3]
      ];
      let elapsed=0;
      function develop(dt:number) {
        elapsed+=dt;
        const g=seams.graphics.clear();
        if(pieces.visible) {
          if(elapsed>=1.4) {
            pieces.visible=false;painting.alpha=1;
          } else for(const {row,col,sprite} of glass) {
            const pose=paneExposure(row,col,elapsed,game.reducedMotion);
            sprite.scaleX=sprite.scaleY=pose.scale;
            sprite.alpha=pose.opacity;
            if(pose.seam>0) g.lineStyle(1.2,brass,.8*pose.seam)
              .drawRect(left+col*size,top+row*size,size,size);
          }
        }
        // The beacon in the restored engraving keeps watch after the seams fade.
        const light=lens.graphics.clear();
        if (ch.paintEffect==='beacon' && elapsed>1 && !game.reducedMotion) {
          const pulse=.5+.5*Math.sin(elapsed*2.2);
          const x=left+width*.868,y=top+height*.108;
          const horizon=top+height*(.28+.066*Math.sin(elapsed*.77));
          light.beginFill(0xffdf9b,.028+.035*pulse).moveTo(x,y)
            .lineTo(left+2,horizon-4).lineTo(left+2,horizon+6).lineTo(x,y).endFill();
          light.beginFill(0xffe5ab,.13+.15*pulse).drawCircle(x,y,5+pulse*2).endFill();
          light.beginFill(0xffefcd,.5+.45*pulse).drawCircle(x,y,1.7).endFill();
        }
        if(ch.paintEffect==='sails' && elapsed>1 && !game.reducedMotion) {
          // The morning star and its reflection run along the restored rigging.
          const x=left+width*.872,y=top+height*.052;
          const breath=(1+Math.cos(elapsed*2.5))*.5;
          light.lineStyle(.9,0xffe9bf,.25+.60*breath)
            .moveTo(x-3-breath*2,y).lineTo(x+3+breath*2,y)
            .moveTo(x,y-3-breath*3).lineTo(x,y+3+breath*3);
          for(let n=0;n<4;n++) {
            const px=left+width*(.62+.16*Math.sin(elapsed*.81+n*2.3));
            const py=top+height*(.71+n*.048);
            const sparkle=(1+Math.cos(elapsed*1.7+n*1.2))*.5;
            light.lineStyle(1,0xffdb92,.18+.32*sparkle).moveTo(px-2-sparkle*3,py).lineTo(px+2+sparkle*3,py);
          }
        }
        if(ch.paintEffect==='petals' && elapsed>1 && !game.reducedMotion) {
          petals.forEach(([u,v,tone],i)=>{
            const glint=Math.max(0,Math.cos(elapsed*1.65-i*.89))**5;
            if(glint<.015) return;
            const x=left+u*width,y=top+v*height;
            light.lineStyle(.9,tone,.85*glint)
              .moveTo(x-5*glint,y+2*glint).lineTo(x+5*glint,y-2*glint)
              .moveTo(x-glint,y-4*glint).lineTo(x+glint,y+4*glint);
          });
        }
        if(ch.paintEffect==='ferry' && elapsed>1 && !game.reducedMotion) {
          const glow=.5+.5*Math.cos(elapsed*1.55);
          const x=left+width*.578,y=top+height*.483;
          light.beginFill(0xffcb73,.07+.07*glow).drawCircle(x,y,6+2*glow).endFill();
          for(let i=0;i<3;i++) {
            const px=left+width*(.52+.075*Math.sin(elapsed*.76+i*1.8)),py=top+height*(.74+.051*i);
            const r=1.5+2.1*(1+Math.cos(elapsed*1.6+i*2));
            light.lineStyle(.9,0xffda93,.38).moveTo(px-r,py).lineTo(px+r,py);
          }
        }
        if(elapsed>=1.4 && !paintingUnveiled) {
          paintingUnveiled=true;
          sound(game,'bind');
          w.emitEvent('milestone',heading);
          w.commercial.track('chapter_complete',{level:state.current+1,chapter:ch.id,seconds:Math.round(elapsed),plates:available.length,stars:Number(report().totalStars)});
        }
      }
      animate=develop;
      develop(0);
      const caption=localized(w,ch.verseZh,ch.verseEn);
      game.rect(225,594,414,102,ink,page.layer).alpha=.87;
      const lines=captionLines(caption,w.language==='en'?34:24);
      lines.forEach((line,i)=>page.words(line,225,(lines.length>1?554:572)+i*21,w.language==='en'?13:17,ivory));
      page.words(w.text('chapterProgress',{n:available.length,total:available.length})+'    ·    '+totalStars(w),225,620,17,brass);
      const next=state.levels[state.current+1];
      if (next && next.chapter!==ch.id) {
        page.press(w.text('nextChapter'),225,686,280,()=>actions.play(state.current+1),true);
        page.press(w.text('backFolio'),225,763,180,goMap);
      } else if(galleryReady(chapters(w))) {
        page.press(galleryButton(w,ch),225,686,280,actions.next,true);
        page.press(w.text('map'),225,763,180,goMap);
      } else {
        page.press(w.text('backFolio'),225,686,280,goMap,true);
        page.press(w.text('replay'),225,763,180,()=>actions.play(state.levels.findIndex(l=>l.chapter===ch.id),true));
      }
      back=goMap;
    },update
  };
  registerPage(wing,'chapter',exhibition);
  registerPage(wing,'end',{
    pause:false,label:wing.text('folioTitle'),
    setup(game,w) {
      animate=undefined;
      paintingUnveiled=false;
      const all=chapters(w),last=all.at(-1);
      // An editor's direct scene jump also works with unfinished and legacy saves.
      if(!galleryReady(all)) {
        const ch=all.find(part=>!chapterFinished(part.id)) ?? chapterFor(w);
        backdrop(game,w,ch.id);music(game,'folio');unfinished(game,w,ch);
        return;
      }
      music(game,'daybreak',true);
      backdrop(game,w,last.id);
      const title=localized(w,last.galleryTitleZh,last.galleryTitleEn) || w.text('folioTitle');
      const caption=localized(w,last.galleryCaptionZh,last.galleryCaptionEn);
      const totals=report(),max=state.levels.length;
      const plates=w.text('chapterProgress',{n:Number(totals.albumTiles),total:max});
      const stars=w.text('chapterStars',{n:Number(totals.totalStars),total:max*3});
      let selection=all.length-1,zoom=false,elapsed=0;
      let page:Page, gleam:Sprite;
      let sweep={left:26,width:398,height:166};
      const primaryY=746, secondaryY=667;
      function render() {
        if(page) game.remove(page.layer);
        page=active=createPage(game,w);
        const dark=game.rect(225,451,430,677,0x0b2029,page.layer);
        dark.alpha=.93;
        if(title!==w.text('folioTitle')) page.words(w.text('folioTitle'),225,21,14,brass);
        page.words(title,225,47,w.language==='en'?30:36,ivory,'center',true);
        const ch=all[selection];
        const painting=localized(w,ch.paintingZh,ch.paintingEn);
        if(zoom) {
          const {width,height}=fitPainting(ch,398,404);
          tablePrint(game,w,ch.art,225,322,width,height,page.layer);
          giltFrame(game,w,page.layer,225,322,width,height);
          page.words(chapterNumeral(ch.order)+'   '+painting,225,535,w.language==='en'?21:25,ivory,'center',true);
          const verse=localized(w,ch.verseZh,ch.verseEn);
          captionLines(verse,w.language==='en'?38:23).forEach((line,i)=>page.words(line,225,570+i*20,15,mist));
          page.press(w.text('prevChapter'),105,secondaryY,165,()=>{selection=(selection+all.length-1)%all.length;render();});
          page.press(w.text('nextChapter'),345,secondaryY,165,()=>{selection=(selection+1)%all.length;render();});
          page.press(w.text('back'),225,primaryY,242,()=>{zoom=false;render();},true);
          gleam=undefined;
          back=()=>{zoom=false;render();};
          return;
        }
        page.words(plates+'     ·     '+stars,225,127,16,brass,'center',true);
        const {first,count,leaf,width,left}=gallerySpread(all.length,selection);
        const top=170,height=166;
        const frameWidth=count===1 ? fitPainting(all[first],leaf,height).width : width;
        sweep={left:225-frameWidth/2,width:frameWidth,height};
        game.rect(225,top+height/2,frameWidth+9,height+9,ink,page.layer);
        all.slice(first,first+count).forEach((part,offset)=>{
          const i=first+offset,x=left+(offset+.5)*leaf;
          const thumbnail=fitPainting(part,leaf,height);
          tablePrint(game,w,part.art,x,top+height/2,thumbnail.width,thumbnail.height,page.layer);
          const numeral=chapterNumeral(part.order);
          page.words(numeral,x,top+height+8,15,i===selection?ivory:mist,'center',i===selection);
          if(i===selection) game.rect(x,top+height+30,31,2,brass,page.layer);
          const choose=()=>{sound(game,'tap');selection=i;render();};
          const hit=game.rect(x,top+height/2+13,leaf,height+26,0xffffff,page.layer);
          hit.alpha=.001;
          game.onTap(hit,choose,{name:numeral+' · '+localized(w,part.paintingZh,part.paintingEn)});
          page.choices.push({x,y:top+height/2+13,width:leaf,height:height+26,select:choose});
        });
        border(game,page.layer,225,top+height/2,frameWidth+6,height+6,brass,.93);
        gleam=game.sprite(undefined,page.layer);
        if(caption) captionLines(caption,w.language==='en'?29:23).forEach((line,i)=>page.words(line,225,383+i*20,16,ivory));
        const {width:widthDetail,height:h}=fitPainting(ch,160,194);
        tablePrint(game,w,ch.art,105,530,widthDetail,h,page.layer);
        giltFrame(game,w,page.layer,105,530,widthDetail,h);
        page.words(chapterNumeral(ch.order)+'   /   '+localized(w,ch.zh,ch.en),198,451,14,brass,'left',true);
        const nameLines=captionLines(painting,w.language==='en'?11:9);
        nameLines.forEach((line,i)=>page.words(line,197,482+i*26,w.language==='en'?22:25,ivory,'left',true));
        const verse=captionLines(localized(w,ch.verseZh,ch.verseEn),w.language==='en'?21:13);
        verse.forEach((line,i)=>page.words(line,198,489+nameLines.length*26+i*20,15,mist,'left'));
        page.press(w.text('viewPlate'),225,primaryY,268,()=>{zoom=true;render();},true);
        if(count<all.length) {
          page.press(w.text('prevChapter'),77,secondaryY,140,()=>{selection=(selection+all.length-1)%all.length;render();});
          page.press(w.text('nextChapter'),373,secondaryY,140,()=>{selection=(selection+1)%all.length;render();});
        }
        page.press(w.text('map'),225,secondaryY,count<all.length?108:170,goMap);
        back=goMap;
      }
      render();
      animate=dt=>{
        elapsed+=dt;
        if(gleam) {
          const g=gleam.graphics.clear();
          if(!game.reducedMotion && elapsed<1.4) {
            const x=sweep.left+sweep.width*Math.min(1,elapsed/1.4);
            g.lineStyle(2,0xffe7af,.72).moveTo(x,169).lineTo(x,169+sweep.height).endFill();
          }
        }
        if(elapsed>=1.4 && !paintingUnveiled) {
          paintingUnveiled=true;
          if(!endingRecorded) {
            endingRecorded=true;landfallChord(game);w.emitEvent('win',title);
            w.commercial.track('campaign_complete',{level:state.current+1,plates:Number(totals.albumTiles),stars:Number(totals.totalStars)});
          }
        }
      };
    },update
  });
}
