import { createSkinUi, type Graphics, type PlayGame, type SkinBox, type SkinLabel, type SkinPressState,
  type SkinRow, type SkinScrollBarParts, type SkinUi, type Sprite, type TextRun } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { brass, cream, mist, night } from './chrome.ts';
import { broad } from './pen.ts';

/** A plate in the window of its chapter. */
export interface ChartPlate {
  /** Its place among all levels. */
  readonly index:number;
  readonly stars:number;
  readonly state:'done'|'open'|'locked';
  /** What a screen reader says of it. */
  readonly name:string;
}
export interface ChartChapter {
  readonly numeral:string;
  readonly name:string;
  /** How many plates and stars it has. The numbers in it stand out. */
  readonly counts:string;
  readonly art:string;
  readonly cols:number;
  readonly rows:number;
  /** Whether its whole painting can be seen. */
  readonly whole:boolean;
  readonly plates:readonly {readonly col:number;readonly row:number;readonly plate:ChartPlate}[];
}
export interface ChartWork {
  readonly selected:number;
  /** What the button says that shows a finished painting. */
  readonly view:string;
  select(plate:ChartPlate):void;
  refuse(plate:ChartPlate):void;
  open(chapter:number):void;
  /** Another chapter has come into the middle of the chart. */
  turn(chapter:number):void;
}
/** One row of the list: the heading of a chapter, or one strip of its painting. */
interface Strip {readonly chapter:number;readonly row:number}
/** Where the arrow keys can stand, in reading order: on the button that shows a finished painting, and on every plate. */
interface Stop {readonly strip:number;readonly chapter:number;readonly col:number;readonly plate?:ChartPlate}
type Look=(g:Graphics,width:number,height:number)=>void;

const made=new WeakMap<PlayGame,SkinUi>();
/** The interface kit of the engine in the pictures of this bay: one for the whole game, whichever page is open. */
export function bayUi(game:PlayGame,wing:WingContext):SkinUi {
  const locale=wing.language==='zh'?'zh-CN':'en';
  let ui=made.get(game);
  if(!ui || ui.locale!==locale) {
    // A picture that a creator put in a slot of the workbench is the one that is shown here, too.
    ui=createSkinUi(game,{locale,picture:name=>wing.asset(name)??undefined,skins:{scrollBar:thread}});
    made.set(game,ui);
  }
  return ui;
}
/** A thread of light down the edge: it shows how far the chart goes on, and only while it moves. */
function thread(ui:SkinUi,root:SkinBox):SkinScrollBarParts {
  root.natural({minWidth:5,minHeight:40});
  return {thumb:ui.shape({in:root,width:4,height:46,color:0xffdf9c,opacity:.85,radius:2})};
}
/** A face drawn under the other parts of a box, and drawn again when the box takes another size or `again` is called. */
function face(ui:SkinUi,root:SkinBox,draw:Look) {
  const node=ui.game.sprite(undefined,root);
  const again=()=>{
    const {width,height}=root.area,g=node.graphics.clear();
    if(width<=0 || height<=0)return;
    g.smoothing=.8/ui.density;
    draw(g,width,height);
  };
  root.onSize(again);
  return {node,again};
}
/** Its numbers stand out in the words around them. */
function counted(words:string,color:number,size:number):TextRun[] {
  return words.split(/(\d+)(?=\/)/).filter(Boolean).map((text,i)=>
    /^\d+$/.test(text) ? {text,color:0xffe3a8,size:size+4,bold:true} : {text,color});
}
/** One line that grows smaller where its room ends, whichever language it is in. */
function fitLine(label:SkinLabel,text:string,size:number,room:number) {
  label.set({text,size});
  const wide=label.wish().width;
  if(wide>room)label.set({size:Math.floor(size*room/wide)});
}

/**
 * The sea chart: every chapter is a window of glass plates, one below the other in one list. However many chapters there
 * are, the list makes only the strips that are in sight. A tap selects a plate; the button of the page enters it.
 */
export function createChart(game:PlayGame,wing:WingContext,layer:Sprite,chapters:readonly ChartChapter[],work:ChartWork) {
  const ui=bayUi(game,wing);
  let selected=work.selected,chapter=0,bound=-1;
  // Where the arrow keys stand, and the column they keep as they go up and down.
  let cursor:Stop|undefined,lane=0;
  const strips:Strip[]=chapters.flatMap((ch,at)=>[{chapter:at,row:-1},...Array.from({length:ch.rows},(_,row)=>({chapter:at,row}))]);
  const stops:Stop[]=strips.flatMap(({chapter:at,row},strip)=>{
    const ch=chapters[at];
    if(row<0)return ch.whole ? [{strip,chapter:at,col:ch.cols-1}] : [];
    return ch.plates.filter(one=>one.row===row).sort((a,b)=>a.col-b.col).map(({col,plate})=>({strip,chapter:at,col,plate}));
  });
  const placeOf=(index:number)=>stops.find(one=>one.plate?.index===index);

  /** What a reader names and a finger presses in a part: what is painted in a skin is only its face. */
  function target(root:SkinBox,run:()=>void) {
    const area=game.button('-',{layer:root,x:0,y:0,width:10,height:10,size:10},run);
    const lie=()=>{
      const {width,height}=root.area;
      area.x=width/2;area.y=height/2;
      area.graphics.clear().beginFill(0xffffff,.001).drawRect(-width/2,-height/2,width,height).endFill();
      area.hitArea={x:-width/2,y:-height/2,width,height};
    };
    area.label.visible=false;area.label.scaleX=area.label.scaleY=0;
    root.onSize(lie);lie();
    return (words:string)=>{if(area.label.text!==words)area.label.text=words;};
  }

  const root=ui.box({in:layer,x:0,y:0,width:416,height:500});
  face(ui,root,(g,w,h)=>{
    g.beginFill(0x040b28,.4).drawRoundRect(-1,5,w+2,h,34).endFill();
    g.beginLinearGradientFill(0,0,0,h,[
      {offset:0,color:0x1d4b80,alpha:.95},{offset:.2,color:0x102f63,alpha:.94},{offset:1,color:0x0a1c48,alpha:.95}
    ]).drawRoundRect(0,0,w,h,32).endFill();
    g.lineStyle(1.4,0xa7ddf4,.75).drawRoundRect(1.4,1.4,w-2.8,h-2.8,30).endFill();
  });
  const tabs=ui.tabs<ChartChapter>({
    in:root,left:9,right:9,top:9,height:44,gap:7,align:'stretch',justify:'grow',selected:0,items:[...chapters],
    item:(kit,box)=>{
      let look:[SkinPressState,boolean]=['up',false];
      const plank=face(kit,box,(g,w,h)=>{
        const [state,on]=look,down=state==='down';
        g.beginLinearGradientFill(0,0,0,h,on
          ? [{offset:0,color:0xffe8b0},{offset:1,color:0xf79a63}]
          : [{offset:0,color:down?0x1a4377:0x2f6ba0},{offset:1,color:down?0x12305f:0x173f78}]).drawRoundRect(0,0,w,h,20).endFill();
        g.lineStyle(1.2,on?0xfff7dc:0x9fd4ee,on?.95:.6).drawRoundRect(.8,.8,w-1.6,h-1.6,18.4).endFill();
      });
      box.natural({width:60});
      const words=kit.label({in:box,centerX:0,centerY:0,align:'center',bold:true,maxLines:1});
      const read=target(box,()=>turnTo((box as SkinRow<ChartChapter>).index));
      return {
        update(ch:ChartChapter){fitLine(words,wing.language==='en'?ch.numeral:ch.name,wing.language==='en'?20:17,84);read(ch.numeral+' · '+ch.name);},
        show(state:SkinPressState,on=false){look=[state,on];plank.again();words.color=on?0x231e48:cream;},
      };
    },
  });
  const area=ui.scroll({in:root,left:9,right:9,top:60,bottom:10,horizontal:false,
    skin:(kit,box)=>({barY:kit.scrollBar({in:box,right:-7,top:4,bottom:4,vertical:true})}),
    onStart:()=>{bound=-1;},onScroll:follow,onEnd:()=>{bound=-1;follow();}});

  const heading=(kit:SkinUi,box:SkinBox)=>{
    face(kit,box,(g,w,h)=>{
      g.beginLinearGradientFill(0,h-26,0,h-4,[{offset:0,color:0xffe8b0},{offset:1,color:0xe58a52}]).drawCircle(24,h/2+3,19).endFill();
      g.lineStyle(1.4,0xfff7dc,.9).drawCircle(24,h/2+3,17).endFill();
    });
    const numeral=kit.label({in:box,left:4,width:40,centerY:3,align:'center',size:18,bold:true,color:0x231e48,fontFamily:'Georgia'});
    const name=kit.label({in:box,left:54,top:9,bold:true,color:cream,maxLines:1});
    const counts=kit.label({in:box,left:54,top:38,size:15,color:mist,maxLines:1});
    const view=kit.box({in:box,right:2,top:15,width:104,height:42});
    let down=false;
    const key=face(kit,view,(g,w,h)=>{
      g.beginFill(0x040b28,.5).drawRoundRect(0,3,w,h,20).endFill();
      g.beginLinearGradientFill(0,0,0,h,[{offset:0,color:down?0x25609a:0x4b95c4},{offset:1,color:0x17407a}]).drawRoundRect(0,0,w,h,20).endFill();
      g.lineStyle(1.3,0xb9ecf6,.92).drawRoundRect(1,1,w-2,h-2,18).endFill();
    });
    const words=kit.label({in:view,centerX:0,centerY:0,bold:true,color:cream,maxLines:1});
    const mark=kit.box({in:view,left:-1,right:-1,top:-1,bottom:-1});
    face(kit,mark,(g,w,h)=>g.lineStyle(3.4,0xffffff).drawRoundRect(1.7,1.7,w-3.4,h-3.4,20).endFill());
    const read=target(view,()=>work.open((box as SkinRow<Strip>).item!.chapter));
    return {
      update(strip:Strip) {
        const ch=chapters[strip.chapter];
        box.natural({height:70});
        numeral.text=ch.numeral;
        fitLine(name,ch.name,23,ch.whole?224:320);
        counts.text=counted(ch.counts,mist,15);
        view.place({visible:ch.whole});
        mark.place({visible:!!cursor && !cursor.plate && cursor.chapter===strip.chapter});
        fitLine(words,work.view,17,90);
        read(work.view+' · '+ch.name);
      },
      show(state:SkinPressState){const now=state==='down';if(now!==down){down=now;key.again();}},
    };
  };

  /** One plate: the painting shows through it as clearly as the plate has been restored. */
  function pane(kit:SkinUi,box:SkinBox) {
    let shown:ChartPlate|undefined,state:SkinPressState='up';
    const cell=kit.button({in:box,sound:false,skin:(own,root)=>{
      const glass=face(own,root,(g,w,h)=>{
        if(!shown)return;
        const {state:has,stars}=shown,down=state==='down';
        broad(g);
        if(has==='locked')g.beginFill(0x0c1b47,.86).drawRect(0,0,w,h).endFill();
        else if(has==='open')g.beginLinearGradientFill(0,0,0,h,[{offset:0,color:0x14326c,alpha:.5},{offset:1,color:0x0c1b47,alpha:.72}]).drawRect(0,0,w,h).endFill();
        if(stars)g.beginLinearGradientFill(0,h-48,0,h,[{offset:0,color:night,alpha:0},{offset:1,color:night,alpha:.74}]).drawRect(0,h-48,w,48).endFill();
        if(down)g.beginFill(0xffffff,.2).drawRect(0,0,w,h).endFill();
        g.smoothing=.8/own.density;
        // The lead between the plates, with the light on its edge.
        g.lineStyle(3,0x0b1a44,.95).drawRect(0,0,w,h).endFill();
        g.lineStyle(1,has==='locked'?0x5d7fae:0xffe0a8,has==='locked'?.35:.75).drawRect(2.2,2.2,w-4.4,h-4.4).endFill();
        if(has==='open') {
          const heart=h/2+3, smooth=g.smoothing;
          broad(g).lineStyle(0).beginRadialGradientFill(w/2,heart,38,[{offset:0,color:0xffd08c,alpha:.66},{offset:.45,color:0xffc981,alpha:.18},
            {offset:1,color:0xffc981,alpha:0}]).drawCircle(w/2,heart,38).endFill();
          g.smoothing=smooth;
          g.lineStyle(2,0xffe3a8).beginFill(0xffb878,.5).moveTo(w/2-7,h/2-10).lineTo(w/2+13,h/2+3).lineTo(w/2-7,h/2+16).lineTo(w/2-7,h/2-10).endFill();
        }
      });
      const number=own.label({in:root,left:10,top:7,size:21,bold:true,stroke:2.5,strokeColor:night});
      const lock=own.picture({in:root,picture:'ui-lock',width:30,height:30,centerX:0,centerY:5,alpha:.75});
      const row=own.box({in:root,centerX:0,bottom:8,layout:'row',gap:1});
      const stars=[0,1,2].map(()=>own.picture({in:row,picture:'ui-star',width:25,height:25}));
      return {glass,number,lock,stars,row,show(now){if(now!==state){state=now;glass.again();}}};
    }});
    const parts=cell.parts as {glass:{again():void};number:SkinLabel;lock:SkinBox;stars:SkinBox[];row:SkinBox};
    const ring=kit.box({in:cell,left:0,right:0,top:0,bottom:0});
    face(kit,ring,(g,w,h)=>{
      g.lineStyle(6,0xffb060,.36).drawRect(3,3,w-6,h-6).endFill();
      g.lineStyle(3.2,0xffe9b4).drawRect(3,3,w-6,h-6).endFill();
    });
    const mark=kit.box({in:cell,left:0,right:0,top:0,bottom:0});
    face(kit,mark,(g,w,h)=>g.lineStyle(3,0xffffff).drawRoundRect(9,9,w-18,h-18,14).endFill());
    const read=target(cell,()=>{if(shown)choose(shown);});
    return {cell,put(plate:ChartPlate|undefined) {
      cell.place({visible:!!plate});
      const changed=shown!==plate;
      shown=plate;
      if(!plate)return;
      ring.place({visible:plate.index===selected});
      mark.place({visible:plate===cursor?.plate});
      if(!changed)return;
      parts.number.set({text:String(plate.index+1).padStart(2,'0'),color:plate.state==='locked'?0x93a9ca:cream});
      parts.lock.place({visible:plate.state==='locked'});
      parts.row.together(()=>parts.stars.forEach((star,i)=>star.place({visible:i<plate.stars,collapse:true})));
      read(plate.name);
      parts.glass.again();
    }};
  }
  const strip=(kit:SkinUi,box:SkinBox)=>{
    const window_=kit.box({in:box,left:0,right:0,top:0,bottom:0,clip:true});
    const painting=kit.picture({in:window_,x:0,y:0});
    const panes=Array.from({length:Math.max(...chapters.map(ch=>ch.cols))},()=>pane(kit,box));
    return {
      update({chapter:at,row}:Strip) {
        const ch=chapters[at],size=(area.area.width||398)/ch.cols;
        box.natural({height:size});
        painting.set({picture:ch.art});
        painting.place({x:0,y:-row*size,width:size*ch.cols,height:size*ch.rows});
        panes.forEach((one,col)=>{
          one.cell.place({x:col*size,y:0,width:size,height:size});
          one.put(ch.plates.find(p=>p.row===row && p.col===col)?.plate);
        });
      },
    };
  };
  const list=ui.list<Strip>({in:area,items:strips,selects:false,gap:0,padding:[0,0,8,0],
    itemFor:one=>one.row<0?heading:strip});

  function choose(plate:ChartPlate) {
    if(plate.state==='locked') {work.refuse(plate);return;}
    selected=plate.index;
    list.refresh();
    work.select(plate);
  }
  /** Which chapter is in the middle of the window: its tab lights up, and its bay is behind the chart. */
  function follow() {
    const size=(area.area.width||398);
    let foot=0,at=0;
    const middle=area.scrollY+area.area.height*.45;
    for(const [i,ch] of chapters.entries()) {
      foot+=70+size/ch.cols*ch.rows;
      at=i;
      if(foot>middle)break;
    }
    if(at===chapter || bound>=0 && at!==bound)return;
    bound=-1;chapter=at;tabs.selected=at;
    work.turn(at);
  }
  function turnTo(at:number) {
    if(!chapters[at])return;
    game.sfx.play('tap');
    bound=at;
    list.scrollToItem(strips.findIndex(one=>one.chapter===at),game.reducedMotion?0:.42,'start');
    if(at!==chapter) {chapter=at;tabs.selected=at;work.turn(at);}
  }
  /** Brings a plate into the middle of the window. */
  function show(index:number,seconds=0) {
    const place=placeOf(index);
    if(!place)return;
    bound=-1;
    list.scrollToItem(place.strip,seconds,'center');
    follow();
  }
  /** Puts the white frame of the arrow keys on a stop and brings it into the middle of the window. */
  function stand(stop:Stop) {
    cursor=stop;
    list.refresh();
    bound=-1;
    list.scrollToItem(stop.strip,game.reducedMotion?0:.18,'center');
    follow();
  }
  return {
    show,
    /** The arrow keys come into the chart, at the plate that is selected. */
    enter() {const stop=placeOf(selected);if(stop) {lane=stop.col;stand(stop);}},
    leave() {cursor=undefined;list.refresh();},
    /** One step of the arrow keys. False when it leads out of the chart, below the last row. */
    move(dx:number,dy:number):boolean {
      const here=cursor;
      if(!here)return false;
      if(dx) {
        const stop=stops[stops.indexOf(here)+dx] ?? here;
        lane=stop.col;stand(stop);
        return true;
      }
      const rest=stops.filter(one=>dy>0?one.strip>here.strip:one.strip<here.strip);
      if(!rest.length)return dy<0;
      const strip=(dy>0?rest[0]:rest[rest.length-1]).strip,row=rest.filter(one=>one.strip===strip);
      stand(row.find(one=>one.col===lane) ?? row[row.length-1]);
      return true;
    },
    /** The chapter before or after, at the first place in it. */
    leaf(by:number) {
      const at=Math.max(0,Math.min(chapters.length-1,(cursor?.chapter ?? chapter)+by));
      cursor=stops.find(one=>one.chapter===at);lane=0;
      list.refresh();
      turnTo(at);
    },
    press() {
      if(cursor?.plate)choose(cursor.plate);
      else if(cursor)work.open(cursor.chapter);
    },
    /** Gives the chart its place in the window. */
    lay(x:number,y:number,width:number,height:number) {
      root.place({x,y,width,height});
      list.refresh();
    },
    ready:ui.load([...new Set([...chapters.map(ch=>ch.art),'ui-star','ui-lock'])]),
  };
}
export type Chart=ReturnType<typeof createChart>;
