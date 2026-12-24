import { rowsOf } from '../content.ts';
import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext, WingScene } from '@egret/wing/runtime';
import { H, W } from '../stage.ts';
import { landfallChord, music, sound } from '../audio.ts';
import { chapterFinished, currentLevel, galleryReady, highestOpenLevel, layoutRevision, report, state } from '../state.ts';
import { applyAction, initialBoard, starsFor, trace } from '../rules.ts';
import { art, backdrop, brass, cream, glass, label, mist, mounted, pageButton, paintPlate, pill, tablePrint, theme, type Words } from './chrome.ts';
import { chapterPlates, type Plate, chapterNumeral, fitPainting, gallerySpread, paneExposure } from '../assembly.ts';
import { createLamp } from './light.ts';
import { createChart, type ChartChapter, type ChartPlate } from './chart.ts';
import { inlayNativePause } from './pause-inlay.ts';
import { paintingLights } from './painting-light.ts';
import { broad } from './pen.ts';
import { holdMounted, prepareFrame, registerPage } from './presentation.ts';
import { deckLayer, fit, headLayer, room } from './room.ts';
import { createSheet } from './sheet.ts';
import { paragraph } from './words.ts';

interface Chapter {
  id:string; order:number; zh:string; en:string; paintingZh:string; paintingEn:string; backdrop:string;
  paintEffect?:string; verseZh:string; verseEn:string; art:string; rows:number; cols:number;
  galleryTitleZh?:string; galleryTitleEn?:string; galleryCaptionZh?:string; galleryCaptionEn?:string;
  galleryOpenZh?:string; galleryOpenEn?:string;
}
interface FolioActions {play(index:number,replay?:boolean):void; next():void; home():void; go(scene:string):void}
export let paintingUnveiled = false;
interface Choice {x:number; y:number; width:number; height:number; select:()=>void}
const ink = 0x101e4d;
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
function galleryButton(w:WingContext,last:Chapter) {
  return localized(w,last.galleryOpenZh,last.galleryOpenEn) || w.text('folioTitle');
}

function createPage(game:PlayGame,wing:WingContext) {
  // The numbers of a page are those of the design. Its heading goes to the top of the window, the rest stays under the thumb.
  const layer = deckLayer(game), head = headLayer(game);
  const choices: Choice[] = [];
  let focus = 0;
  let keyboard = false;
  let lastFocusTone=-Infinity;
  let indicated=-1;
  let ring: Sprite;
  const words = (text:string,x:number,y:number,size:number,look:Words={},on:Sprite=layer) =>
    label(game,on,text,x,y,size,{align:'center',rim:2.5,...look});
  /** Words in as many lines as they need to stay within `width`, `leading` apart. */
  const lines = (text:string,x:number,y:number,size:number,width:number,leading:number,look:Words={}) =>
    paragraph(game,layer,text,x,y,size,width,leading,{align:'center',...look});
  /** The heading of a page. A long phone has room for larger letters; long words are set smaller until they fit `width`. */
  function heading(over:string,title:string,under='',width=400) {
    const small=over ? words(over,W/2,0,17,{color:brass,shadow:true},head) : undefined;
    const big=words(title,W/2,0,36,{bold:true,rim:3.5,shadow:true},head);
    const low=under ? words(under,W/2,0,19,{shadow:true},head) : undefined;
    const most=36*width/big.width;
    fit(game,head,()=>{
      const more=room.spare;
      if(small)small.y=14+more*.09;
      big.size=Math.floor(Math.min(most,36+Math.min(12,more*.08)));
      big.y=(over ? 34 : 26)+more*.1+(over ? Math.min(4,more*.03) : 0);
      if(low)low.y=big.y+big.size*1.32;
    });
    return {small,big,low};
  }
  function paintFocus() {
    if (!ring) ring = game.sprite(undefined,layer);
    const g = ring.graphics.clear();
    const target = choices[focus];
    if (!target || !keyboard) return;
    game.toFront(ring);
    if(indicated!==focus && game.time-lastFocusTone>=.10) {
      sound(game,'tap',.83);
      lastFocusTone=game.time;
    }
    indicated=focus;
    const width=target.width+8,height=target.height+10;
    g.lineStyle(2.6,0xfff0c4,.98).drawRoundRect(target.x-width/2,target.y-height/2+1,width,height,Math.min(44,height*.6)).endFill();
  }
  function press(text:string,x:number,y:number,width:number,select:()=>void,primary=false,why='') {
    const role=primary ? 'primary' : 'secondary';
    const height=theme.height[role];
    const face=pageButton(wing,text,{x,y,width,height,role,disabled:Boolean(why),why,layer,size:primary?22:17},select);
    if(primary && !why) focus=choices.length;
    choices.push({x,y,width,height,select:()=>{if(face.disabled) wing.ui.toast(face.why);else {sound(game,'tap');select();}}});
    return face;
  }
  /** `leave` is called instead of a step that would go past the first or the last button. */
  function step(leave?:(back:boolean)=>void) {
    if (!choices.length) return;
    let dx=0, dy=0;
    if (game.keys.pressed('left','pad:left')) dx=-1;
    else if (game.keys.pressed('right','pad:right')) dx=1;
    else if (game.keys.pressed('up','pad:up')) dy=-1;
    else if (game.keys.pressed('down','pad:down')) dy=1;
    if (game.keys.pressed('Tab','pad:r1','pad:l1')) {
      const back=game.keys.pressed('pad:l1') || game.keys.down('shift');
      if(leave && (back ? focus===0 : focus===choices.length-1)) {leave(back);return;}
      focus=(focus+(back ? choices.length-1 : 1)) % choices.length;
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
      if(leave && dy<0 && next===focus) {leave(true);return;}
      focus=next; keyboard=true; paintFocus();
    } else if (game.keys.pressed('enter','space','pad:a')) choices[focus].select();
  }
  /** Puts the ring of the arrow keys on a button, or hides it. */
  function point(index:number,shown=true) {
    focus=Math.max(0,Math.min(choices.length-1,index));keyboard=shown;
    if(!shown) indicated=-1;
    paintFocus();
  }
  return {layer,head,choices,words,lines,heading,press,step,point,remove() {game.remove(layer);game.remove(head);}};
}
type Page = ReturnType<typeof createPage>;

/** A box for a picture that stands on the line `foot` and grows upwards into the sky of a long phone, `most` times at the most. */
function growing(game:PlayGame,layer:Sprite,foot:number,height:number,most:number) {
  const box=game.sprite(undefined,layer);
  fit(game,box,()=>{
    box.x=W/2;box.y=foot;
    box.scaleX=box.scaleY=Math.min(most,1+room.spare*.8/height);
  });
  return box;
}

/** The painting of a chapter in its gilt frame. What a creator puts into the slot of the frame lies over the moulding. */
function framedPainting(game:PlayGame,wing:WingContext,layer:Sprite,ch:Chapter,x:number,y:number,width:number,height:number,band=9) {
  game.sprite(g=>mounted(g,x-width/2,y-height/2,width,height,band),layer);
  const painting=tablePrint(game,wing,ch.art,x,y,width,height,layer);
  return {painting,frame:()=>art(game,wing,'album-frame',x,y,width+4,height+4,layer)};
}

/** The chapter as far as it has been restored. It stands on the origin of `layer`; the plate `hide` is still on its way. */
function mosaic(game:PlayGame,wing:WingContext,layer:Sprite,ch:Chapter,size:number,hide?:string) {
  const width=size*ch.cols, height=size*ch.rows;
  const available=state.levels.filter(level=>level.chapter===ch.id);
  if(available.length) framedPainting(game,wing,layer,ch,0,-height/2,width,height);
  const panes=game.sprite(undefined,layer);
  for (const {row,col,level:id,id:panel} of plates(wing,ch)) {
    const level=available.find(l=>l.id===id && l.panel===panel);
    if(!level) continue;
    const recorded=state.records[level.id] && level.id!==hide,open=state.levels.indexOf(level)<highestOpenLevel();
    const x=-width/2+col*size,y=-height+row*size,g=broad(panes.graphics);
    if(!recorded) g.beginLinearGradientFill(0,y,0,y+size,open
      ? [{offset:0,color:0x14326c,alpha:.66},{offset:1,color:ink,alpha:.82}]
      : [{offset:0,color:0x112455,alpha:.93},{offset:1,color:0x0a1840,alpha:.95}]).drawRect(x,y,size,size).endFill();
    g.lineStyle(1.8,0x0b1a44,.8).drawRect(x,y,size,size).endFill();
    g.lineStyle(.8,open ? 0xffe0a8 : 0x6f92c0,open ? .55 : .3).drawRect(x+1.3,y+1.3,size-2.6,size-2.6).endFill();
  }
  return {width,height};
}

function totalStars(wing:WingContext) { return wing.text('totalStars',{n:Number(report().totalStars)}); }

/** The finished plate leaves the workbench, as large as it lay there, and takes its place in the chapter. */
function filePane(game:PlayGame,w:WingContext,box:Sprite,ch:Chapter,maxHeight:number,duration:number) {
  const level=currentLevel();
  const size=fitPainting(ch,390,maxHeight).cell;
  const {width,height}=mosaic(game,w,box,ch,size,level.id);
  const plate=plates(w,ch).find(p=>p.id===level.panel)!;
  const x=-width/2+(plate.col+.5)*size,y=-height+(plate.row+.5)*size;
  const lamp=createLamp(game,box), flash=lamp.node;
  lamp.draw(light=>{light.glow(0,0,size*1.5,0xffdc9a,.75);light.star(0,0,size*1.7,0xffe2a4,1);});
  flash.x=x;flash.y=y;flash.alpha=0;
  const piece=paintPlate(game,w,plate,ch,0,0,380,box);
  const factor=size/380;
  if(game.reducedMotion) {
    piece.x=x;piece.y=y;piece.scaleX=piece.scaleY=factor;piece.alpha=.05;
    return ()=>game.tween(piece).to({alpha:1},duration,'quadOut');
  }
  const board=(Math.max(392,level.size*62+8)-8)/380;
  piece.y=(319-box.y)/box.scaleY;
  piece.scaleX=piece.scaleY=board/box.scaleX;
  return ()=>{
    game.tween(piece).to({x,y,scaleX:factor,scaleY:factor},duration,'cubicInOut');
    game.after(duration*.92,()=>{
      if(flash.isDisposed) return;
      flash.alpha=1;flash.scaleX=flash.scaleY=.5;
      game.tween(flash).to({alpha:0,scaleX:1.2,scaleY:1.2},.5,'quadOut');
    });
  };
}

/** File a routine plate on the workbench during a continuous demonstration. */
export async function fileOnDesk(game:PlayGame,w:WingContext,done:(page:Sprite)=>void) {
  const ch=chapterFor(w),level=currentLevel();
  const release=holdMounted(game,undefined,true);
  let page:Page,startFiling:()=>void;
  try {
    await prepareFrame(game,w,tracked=>{
      page=createPage(game,tracked);
      game.sprite(g=>glass(g,W/2,436,398,482),page.layer);
      page.words(w.text('tileFiled'),W/2,216,24,{bold:true,rim:0});
      const box=game.sprite(undefined,page.layer);
      box.x=W/2;box.y=526;
      startFiling=filePane(game,tracked,box,ch,258,.28);
      const earned=starsFor(state.moves,level.par);
      for(let i=0;i<earned;i++) art(game,tracked,'ui-star',W/2+(i-(earned-1)/2)*44,574,36,36,page.layer);
      page.words(w.text('steps',{n:state.moves})+'   /   '+w.text('par',{n:level.par}),W/2,615,18,{color:brass,rim:0});
    });
  } finally {release();}
  if(w.scenes.current!=='level' || currentLevel()!==level || page!.layer.isDisposed) return;
  startFiling!();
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
    animate?.(Math.min(dt,.1));
    if (game.keys.pressed('pad:b','Backspace','backspace') && back) back();
    else active?.step();
  }
  // The editor may open a result or ending directly on an unfinished save.
  // Show its actual chart and a route back to the draft.
  function unfinished(game:PlayGame,w:WingContext,ch:Chapter) {
    const page=active=createPage(game,w);
    const levels=state.levels.filter(l=>l.chapter===ch.id);
    const n=levels.filter(l=>state.records[l.id]).length;
    page.heading(localized(w,ch.zh,ch.en),w.text('folioTitle'),localized(w,ch.paintingZh,ch.paintingEn));
    const height=406;
    mosaic(game,w,growing(game,page.layer,556,height,1.4),ch,fitPainting(ch,390,height).cell);
    pill(game,page.layer,594,[W/2]);
    page.words(w.text('chapterProgress',{n,total:levels.length}),120,584.5,17,{rim:0});
    page.words(totalStars(w),330,584.5,17,{color:brass,rim:0});
    page.press(w.text('resume'),W/2,660,288,()=>actions.play(highestOpenLevel()-1),true);
    page.press(w.text('backFolio'),W/2,740,200,goMap);
    back=goMap;
  }
  registerPage(wing,'map',{
    label:wing.text('map'),
    setup(game,w) {
      inlayNativePause(game,w);
      music(game,'folio');
      const all=chapters(w),opened=highestOpenLevel();
      const page=active=createPage(game,w);
      const poolOf=(ch:Chapter)=>state.levels.filter(l=>l.chapter===ch.id);
      const chapterAt=(index:number)=>all.findIndex(ch=>ch.id===state.levels[index]?.chapter);
      const here=Math.max(0,all.findIndex(ch=>ch.id===currentLevel()?.chapter));
      // The last plate that is open in the chapter of the last game.
      let selected=poolOf(all[here]).map(level=>state.levels.indexOf(level)).filter(i=>i<opened).at(-1) ?? opened-1;

      // The bay of the chapter that is in sight lies behind the chart. Another one fades in as the chart is scrolled.
      const bays=new Map<string,Sprite>();
      let wanted='';
      async function scenery(id:string) {
        if(wanted===id) return;
        const first=!wanted;
        wanted=id;
        let bay=bays.get(id);
        if(!bay && !first) {
          const url=w.asset(all.find(ch=>ch.id===id)!.backdrop);
          const lease=url ? await game.browser.loadTexture(url).catch(()=>undefined) : undefined;
          if(wanted!==id || page.layer.isDisposed) {lease?.release();return;}
          if(lease) game.scope.use(lease);
        }
        if(!bay) bays.set(id,bay=backdrop(game,w,id).layer);
        const next=bay,others=[...bays.values()].filter(node=>node!==next);
        game.toFront(next);
        next.visible=true;
        if(first || game.reducedMotion) {next.alpha=1;for(const node of others) node.visible=false;return;}
        next.alpha=0;
        game.tween(next).to({alpha:1},.4,'quadOut');
        game.after(.42,()=>{if(wanted===id) for(const node of others) if(!node.isDisposed) node.visible=false;});
      }
      void scenery(all[here].id);

      page.heading('',w.text('folioTitle'),totalStars(w),w.language==='en'?292:300);
      const layers=[game.world,page.head,page.layer];
      let easel:Sprite,shownPainting:Sprite|undefined;
      const sheet=createSheet(game,W/2,400,layers,body=>{easel=body;});
      let priorPause=false,viewed=-1;
      function closePainting() {
        if(viewed<0) return;
        viewed=-1;sheet.set(false);
        page.layer.touchChildren=true;w.pause.enabled=priorPause;
      }
      // Two quick keys, the editor or a restart can leave the page while a painting stands over it.
      w.scenes.scope?.use({dispose:()=>{
        if(viewed>=0) w.pause.enabled=priorPause;
        sheet.drop();
      }});
      /** A finished painting, as large as the window has room for. */
      function openPainting(at:number) {
        const ch=all[at],pool=poolOf(ch),missing=pool.filter(l=>!state.records[l.id]).length;
        if(!chapterFinished(ch.id)) {w.ui.toast(w.text('needPainting',{n:missing}));return;}
        if(viewed>=0) return;
        viewed=at;sound(game,'bind');
        sheet.set(true);
        if(shownPainting) game.remove(shownPainting);
        const view=shownPainting=game.sprite(undefined,easel);
        const {width,height}=fitPainting(ch,Math.min(392,room.screen.width-40),556+room.spare*.8),foot=640;
        const {frame}=framedPainting(game,w,view,ch,W/2,foot-height/2,width,height);
        frame();
        light=paintingLights(game,view,ch.paintEffect,W/2-width/2,foot-height,width,height);
        lit=0;
        page.words(localized(w,ch.paintingZh,ch.paintingEn),W/2,662,26,{bold:true,rim:3.5},view);
        pageButton(w,w.text('back'),{x:W/2,y:740,width:240,role:'primary',layer:view},closePainting);
        priorPause=w.pause.enabled;w.pause.enabled=false;
        page.layer.touchChildren=false;
      }
      let light:((time:number)=>void)|undefined,lit=0;

      const plateOf=(level:typeof state.levels[number],ch:Chapter):ChartPlate=>{
        const index=state.levels.indexOf(level),record=state.records[level.id],open=index<opened;
        const name=w.text('chapterLevel',{chapter:localized(w,ch.zh,ch.en),n:index+1});
        return {index,stars:record?.stars ?? 0,state:record?'done':open?'open':'locked',
          name:name+' · '+(record?w.text('completed'):open?localized(w,level.zh,level.en):w.text('locked'))};
      };
      const data:ChartChapter[]=all.map(ch=>{
        const pool=poolOf(ch),earned=pool.map(l=>state.records[l.id]).filter(Boolean);
        return {
          numeral:chapterNumeral(ch.order),name:localized(w,ch.zh,ch.en),art:ch.art,cols:ch.cols,rows:ch.rows,whole:chapterFinished(ch.id),
          counts:w.text('chapterProgress',{n:earned.length,total:pool.length})+'   '+
            w.text('chapterStars',{n:earned.reduce((sum,one)=>sum+one.stars,0),total:pool.length*3}),
          plates:plates(w,ch).flatMap(({row,col,level:id,id:panel})=>{
            const level=pool.find(l=>l.id===id && l.panel===panel);
            return level ? [{row,col,plate:plateOf(level,ch)}] : [];
          }),
        };
      });
      const enter=page.press(w.text('openPlate',{n:selected+1}),W/2,690,288,()=>actions.play(selected,selectingFinishedDraft(selected)),true);
      if(galleryReady(all)) {
        page.press(w.text('back'),100,764,166,actions.home);
        page.press(galleryButton(w,all.at(-1)!),313,764,222,()=>actions.go('end'));
      } else page.press(w.text('back'),W/2,764,168,actions.home);
      const chart=createChart(game,w,page.layer,data,{
        selected,view:w.text('viewPlate'),open:openPainting,
        select(plate) {
          sound(game,'tap');selected=plate.index;
          enter.text=w.text('openPlate',{n:selected+1});
          if(inChart) {inChart=false;chart.leave();page.point(0);}
        },
        refuse(plate) {
          const pool=poolOf(all[chapterAt(plate.index)]);
          const shut=!pool.some(level=>state.levels.indexOf(level)<opened);
          w.ui.toast(shut ? w.text('passChapter') : w.text('needPlate',{n:plate.index}));
        },
        turn:at=>{void scenery(all[at].id);},
      });
      let inChart=false;
      fit(game,page.layer,()=>{
        const top=112-room.spare+Math.min(26,room.spare*.15);
        chart.lay(17,top,416,644-top);
      });
      chart.show(selected);
      // Arrow keys and a pad go through the plates, too: up from the buttons into the chart, and down out of it again.
      const keyStep=page.step;
      page.step=()=>{
        const pressed=(...keys:string[])=>game.keys.pressed(...keys);
        if(viewed>=0) {if(pressed('enter','space','pad:a','escape')) closePainting();return;}
        const into=()=>{inChart=true;page.point(0,false);};
        const leaf=Number(pressed('PageDown','pad:r2'))-Number(pressed('PageUp','pad:l2'));
        if(leaf) {into();chart.leaf(leaf);return;}
        if(!inChart) {keyStep(()=>{into();chart.enter();});return;}
        const dx=Number(pressed('right','pad:right'))-Number(pressed('left','pad:left'));
        const dy=Number(pressed('down','pad:down'))-Number(pressed('up','pad:up'));
        if(pressed('Tab','pad:r1','pad:l1')) {inChart=false;chart.leave();page.point(pressed('pad:l1') || game.keys.down('shift') ? page.choices.length-1 : 0);}
        else if(dx || dy) {
          sound(game,'tap',.83);
          if(!chart.move(dx,dy)) {inChart=false;chart.leave();page.point(0);}
        } else if(pressed('enter','space','pad:a')) chart.press();
      };
      animate=dt=>{
        sheet.step(dt);
        if(viewed>=0) {lit+=dt;light?.(lit);}
      };
      back=()=>{if(viewed>=0) closePainting();else actions.home();};
      return chart.ready;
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
        page.remove();
        unfinished(game,w,ch);
        return;
      }
      const record=state.records[level.id];
      const earned=starsFor(state.moves,level.par);
      page.heading(w.text('chapterLevel',{chapter:localized(w,ch.zh,ch.en),n:state.current+1}),w.text('cleared'),localized(w,level.zh,level.en));
      const height=312,duration=game.reducedMotion ? .42 : .65;
      filePane(game,w,growing(game,page.layer,458,height,1.5),ch,height,duration)();
      page.words(w.text('tileFiled'),W/2,474,17,{color:mist});
      for(let i=0;i<3;i++){
        const x=W/2+(i-1)*58,y=522;
        const lamp=createLamp(game,page.layer), burst=lamp.node;
        lamp.draw(light=>{light.glow(0,0,46,0xffcf7c,.75);light.star(0,0,54,0xffe2a4,1);});
        burst.x=x;burst.y=y;burst.alpha=0;
        const star=art(game,w,'ui-star',x,y,44,44,page.layer);
        const restrained=game.reducedMotion;
        star.alpha=.16;
        if(i<earned) game.after(duration+i*.12,()=>{
          if(w.scenes.current!=='result' || page!==active) return;
          sound(game,'star');
          if(restrained) {game.tween(star).to({alpha:1},.2,'quadOut');return;}
          star.alpha=1;star.scaleX=star.scaleY=.4;
          game.tween(star).to({scaleX:1,scaleY:1},.3,'backOut');
          burst.alpha=1;burst.scaleX=burst.scaleY=.5;
          game.tween(burst).to({scaleX:1.15,scaleY:1.15,alpha:.42},.4,'quadOut');
        });
      }
      page.words(w.text('earnedStars',{n:earned}),W/2,550,18,{color:brass,bold:true});
      pill(game,page.layer,593,[155,295]);
      [[86,w.text('steps',{n:state.moves})],[225,w.text('par',{n:level.par})],
        [364,w.text('best',{n:record.bestByRevision[layoutRevision(level)] ?? state.moves})]]
        .forEach(([x,line],i)=>page.words(String(line),Number(x),583.5,17,{rim:0,bold:i===0,color:i===1?brass:cream}));
      const next=state.levels[state.current+1];
      page.press(w.text(next?.chapter===ch.id?'next':'viewPlate'),W/2,662,300,actions.next,true);
      page.press(w.text('replay'),139,742,162,()=>actions.play(state.current,true));
      page.press(w.text('map'),311,742,162,goMap);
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
      const heading=localized(w,ch.paintingZh,ch.paintingEn);
      page.heading(w.text('folioTitle'),heading);
      const {width,height,cell:size}=fitPainting(ch,390,410),foot=538;
      const box=growing(game,page.layer,foot,height,1.42),top=-height,left=-width/2;
      const {painting,frame}=framedPainting(game,w,box,ch,0,-height/2,width,height);
      const pieces=game.sprite(undefined,box);
      const panes=plates(w,ch).map(p=>({
        row:p.row,col:p.col,sprite:paintPlate(game,w,p,ch,left+(p.col+.5)*size,top+(p.row+.5)*size,size,pieces)
      }));
      // A dim contact print keeps all fifteen designs visible while the
      // individual glass textures are transferred to the new scene.
      painting.alpha=.56;
      frame();
      const seams=game.sprite(undefined,box);
      seams.blendMode='add';
      const lights=paintingLights(game,box,ch.paintEffect,left,top,width,height);
      // One light runs over the glass as the last seam closes.
      const sheen=game.sprite(undefined,box);
      sheen.clipRect={x:left,y:top,width,height};
      const streak=game.sprite(g=>broad(g).beginLinearGradientFill(-54,0,54,0,[
        {offset:0,color:0xfff3cf,alpha:0},{offset:.5,color:0xfff8e2,alpha:.62},{offset:1,color:0xfff3cf,alpha:0}
      ]).drawRect(-54,-height,108,height*2).endFill(),sheen);
      streak.rotation=20;streak.y=-height/2;streak.blendMode='add';
      sheen.visible=false;
      let elapsed=0;
      function develop(dt:number) {
        elapsed+=dt;
        if(pieces.visible) {
          const g=broad(seams.graphics.clear());
          if(elapsed>=1.4) {
            pieces.visible=false;painting.alpha=1;
          } else for(const {row,col,sprite} of panes) {
            const pose=paneExposure(row,col,elapsed,game.reducedMotion);
            sprite.scaleX=sprite.scaleY=pose.scale;
            sprite.alpha=pose.opacity;
            if(pose.seam>0) g.lineStyle(5,0xffb878,.3*pose.seam).drawRect(left+col*size,top+row*size,size,size).endFill()
              .lineStyle(1.6,0xffe9bf,.9*pose.seam).drawRect(left+col*size,top+row*size,size,size).endFill();
          }
        }
        const sweep=(elapsed-1.1)/.9;
        sheen.visible=!game.reducedMotion && sweep>0 && sweep<1;
        if(sheen.visible) streak.x=left-110+(width+220)*sweep;
        lights(elapsed-1.4);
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
      game.sprite(g=>glass(g,W/2,600,414,100,24),page.layer);
      const lines=page.lines(caption,W/2,570,18,376,23);
      if(lines.length>1) for(const line of lines) line.y-=13;
      page.words(w.text('chapterProgress',{n:available.length,total:available.length})+'    ·    '+totalStars(w),W/2,615,17,{color:brass,rim:0});
      const next=state.levels[state.current+1];
      if (next && next.chapter!==ch.id) {
        page.press(w.text('nextChapter'),W/2,694,288,()=>actions.play(state.current+1),true);
        page.press(w.text('backFolio'),W/2,767,190,goMap);
      } else if(galleryReady(chapters(w))) {
        page.press(galleryButton(w,ch),W/2,694,288,actions.next,true);
        page.press(w.text('map'),W/2,767,190,goMap);
      } else {
        page.press(w.text('backFolio'),W/2,694,288,goMap,true);
        page.press(w.text('replay'),W/2,767,190,()=>actions.play(state.levels.findIndex(l=>l.chapter===ch.id),true));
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
      let selection=all.length-1,zoom=false,elapsed=0,tall=-1;
      let page:Page, streak:Sprite|undefined,sheen:Sprite|undefined;
      let sweep={left:26,width:398};
      let light:((time:number)=>void)|undefined,lit=0;
      const primaryY=752, secondaryY=676, foot=636;
      const en=w.language==='en';
      function render() {
        page?.remove();
        page=active=createPage(game,w);
        light=undefined;lit=0;
        // The card opens upwards into the sky of a long phone, and all that is on it takes that room.
        const more=room.spare,top=98-more+Math.min(22,more*.13);
        game.sprite(g=>glass(g,W/2,(top+foot)/2,430,foot-top,34),page.layer);
        page.heading(title!==w.text('folioTitle') ? w.text('folioTitle') : '',title);
        const ch=all[selection];
        const painting=localized(w,ch.paintingZh,ch.paintingEn),verse=localized(w,ch.verseZh,ch.verseEn);
        const turn=(by:number)=>{selection=(selection+by+all.length)%all.length;render();};
        if(zoom) {
          const {width,height}=fitPainting(ch,398,514-top-22),y=top+20+(514-top-22)/2;
          const {frame}=framedPainting(game,w,page.layer,ch,W/2,y,width,height);
          frame();
          light=paintingLights(game,page.layer,ch.paintEffect,W/2-width/2,y-height/2,width,height);
          page.words(chapterNumeral(ch.order)+'   '+painting,W/2,526,en?23:27,{bold:true,rim:0});
          page.lines(verse,W/2,566,17,390,21,{color:mist});
          page.press(w.text('prevChapter'),105,secondaryY,165,()=>turn(-1));
          page.press(w.text('nextChapter'),345,secondaryY,165,()=>turn(1));
          page.press(w.text('back'),W/2,primaryY,242,()=>{zoom=false;render();},true);
          streak=undefined;
          back=()=>{zoom=false;render();};
          return;
        }
        page.words(plates+'     ·     '+stars,W/2,top+13,17,{color:brass,bold:true,rim:0});
        const {first,count,leaf,width}=gallerySpread(all.length,selection);
        const over=top+46,height=166;
        const frameWidth=count===1 ? fitPainting(all[first],leaf,height).width : width;
        sweep={left:W/2-frameWidth/2,width:frameWidth};
        game.sprite(g=>mounted(g,W/2-frameWidth/2,over,frameWidth,height,6),page.layer);
        all.slice(first,first+count).forEach((part,offset)=>{
          const i=first+offset,x=W/2-width/2+(offset+.5)*leaf;
          const thumbnail=fitPainting(part,leaf,height);
          tablePrint(game,w,part.art,x,over+height/2,thumbnail.width,thumbnail.height,page.layer);
          const numeral=chapterNumeral(part.order);
          page.words(numeral,x,over+height+10,17,{color:i===selection?0xffe3a8:mist,bold:i===selection,rim:0});
          if(i===selection) game.sprite(g=>g.beginFill(0xffcf93).drawRoundRect(x-18,over+height+33,36,3,3).endFill(),page.layer);
          const choose=()=>{sound(game,'tap');selection=i;render();};
          const hit=game.rect(x,over+height/2+13,leaf,height+26,0xffffff,page.layer);
          hit.alpha=.001;
          game.onTap(hit,choose,{name:numeral+' · '+localized(w,part.paintingZh,part.paintingEn)});
          page.choices.push({x,y:over+height/2+13,width:leaf-8,height:height+24,select:choose});
        });
        // One light runs along the four paintings.
        sheen=game.sprite(undefined,page.layer);
        sheen.clipRect={x:sweep.left,y:over,width:sweep.width,height};
        streak=game.sprite(g=>broad(g).beginLinearGradientFill(-48,0,48,0,[
          {offset:0,color:0xfff3cf,alpha:0},{offset:.5,color:0xfff8e2,alpha:.6},{offset:1,color:0xfff3cf,alpha:0}
        ]).drawRect(-48,-160,96,320).endFill(),sheen);
        streak.rotation=18;streak.y=over+height/2;streak.blendMode='add';
        const captions=caption ? page.lines(caption,W/2,over+height+46,17,390,22) : [];
        // The painting that is selected, as large as the rest of the card lets it be.
        const start=over+height+60+captions.length*22;
        const detail=fitPainting(ch,Math.min(226,(foot-18-start)*.6),foot-18-start),x=32+detail.width/2,y=(start+foot-18)/2;
        const {frame}=framedPainting(game,w,page.layer,ch,x,y,detail.width,detail.height,6);
        frame();
        light=paintingLights(game,page.layer,ch.paintEffect,x-detail.width/2,y-detail.height/2,detail.width,detail.height);
        const column=x+detail.width/2+20,space=W-26-column;
        page.words(chapterNumeral(ch.order)+'  /  '+localized(w,ch.zh,ch.en),column,start,17,{align:'left',color:brass,bold:true,rim:0});
        const size=en?22:26,name=page.lines(painting,column,start+30,size,space,size+5,{align:'left',bold:true});
        page.lines(verse,column,start+42+name.length*(size+5),17,space,22,{color:mist,align:'left'});
        page.press(w.text('viewPlate'),W/2,primaryY,288,()=>{zoom=true;render();},true);
        if(count<all.length) {
          page.press(w.text('prevChapter'),77,secondaryY,140,()=>turn(-1));
          page.press(w.text('nextChapter'),373,secondaryY,140,()=>turn(1));
        }
        page.press(w.text('map'),W/2,secondaryY,count<all.length?108:190,goMap);
        back=goMap;
      }
      // A window that takes another shape has the page set again.
      const frame=game.sprite();
      fit(game,frame,()=>{if(tall!==room.spare) {tall=room.spare;render();}});
      animate=dt=>{
        elapsed+=dt;lit+=dt;
        light?.(lit);
        if(sheen && streak && !sheen.isDisposed) {
          sheen.visible=!game.reducedMotion && elapsed<1.4;
          if(sheen.visible) streak.x=sweep.left-60+(sweep.width+120)*elapsed/1.4;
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
