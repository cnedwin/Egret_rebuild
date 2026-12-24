import { picture } from '../art.ts';
import type { Play3DGame, PlayTextOptions, Sprite } from '@egret/3d';
import type { WingContext, WingUiRole } from '@egret/wing/runtime';
import { session, selectedTrack, startNew, equipRibbon } from '../session.ts';
import { standings, compareTie, recordKey, raceClock, ribbonNeighbour, type EventChoice } from '../championship.ts';
import { playMood } from '../audio.ts';
import {createMenuFocus} from './menu-focus.ts';
import {corner,cover,edged,forButtons} from '../screen.ts';
import {buildCourse,sampleCourse} from '../course.ts';
import {featuresFor,sampleBranch} from '../course-features.ts';
type Wing=WingContext<Play3DGame>;
const ink=0x172c33, paper=0xfff1d9, gold=0xffcb78, muted=0xb6c9c6;
/** A side of the page: what is put in its layer keeps to that side of the screen, laid out as on the design. */
type Side={g:Play3DGame;layer:Sprite};
function panel({g,layer}:Side,x:number,y:number,width:number,height:number,c=ink){return g.rect(x+width/2,y+height/2,width,height,c,layer);}
function label({g,layer}:Side,s:string,x:number,y:number,size:number,c=paper,bold=false,options:PlayTextOptions={}){
  return edged(g,s,x,y,size,{color:c,bold,layer,...options});
}
function button({g,layer}:Side,w:Wing,s:string,x:number,y:number,width:number,role:WingUiRole,tap:()=>void,height=60,size=role==='primary'?23:18){
  return w.ui.button(s,{x,y,width,height:Math.max(64,height),role,size,layer:forButtons(layer)},()=>{g.sfx.play('silk-tap');tap();});
}
export function courseBackdrop(g:Play3DGame,w:Wing,kind:'atlas'|'ledger',opacity=.72){
  const path=kind==='atlas'?picture(w,'back-atlas'):picture(w,'back-ledger');
  const screen=w.scenes.scope.signal,wash=panel({g,layer:g.ui},0,0,960,540,0x10242c);
  cover(g,w,wash,true);
  // A driver can advance as soon as the scores appear. Decode first, then attach the cached image while the same
  // sheet is still shown; Wing places a picture whose screen has ended on no layer.
  if(path)void g.browser.loadTexture(path).then(async lease=>{
    try{
      if(screen.aborted)return;
      const image=await g.image(path,{x:480,y:270,width:960,height:540,layer:g.ui});
      if(screen.aborted)return;
      g.ui.setChildIndex(image,0);wash.alpha=opacity;cover(g,w,image);
    }finally{lease.release();}
  }).catch(()=>{});
}
export function registerCups(wing:Wing) {
  const padButtons=(g:Play3DGame)=>{
    const pad=g.keys.gamepad(),x=pad?.axis(0)??0,y=pad?.axis(1)??0;
    return [0,1,2,3,12,13,14,15].map((n,i)=>!!pad?.value(n) ||
      (i===4&&y<-.6)||(i===5&&y>.6)||(i===6&&x<-.6)||(i===7&&x>.6));
  };
  let held:boolean[]=[];
  function presses(g:Play3DGame){
    const next=padButtons(g),edges=next.map((down,i)=>down&&!held[i]);
    held=next;return edges;
  }
  let index=0,selectIndex:(n:number)=>void,launch:(mode:'cup'|'single')=>void,ready=false;
  let moveCourse:(horizontal:number,vertical:number)=>void;
  let retryMode:EventChoice['mode']|undefined;
  wing.scenes.register('courses',{
    label:wing.text('grid.map'),pause:false,icon:'🗺',
    async setup(g,w){
      const screen=w.scenes.scope.signal;
      held=padButtons(g);ready=false;playMood(g,'shed');courseBackdrop(g,w,'atlas');
      const left={g,layer:corner(g,w,{x:'left'})},right={g,layer:corner(g,w,{x:'right'})};
      const data=session.data,groups=data.cups.map(c=>({title:c[w.language],tracks:data.tracks.filter(t=>t.cupId===c.id)}));
      const singles=data.tracks.filter(t=>!data.cups.some(c=>c.id===t.cupId));
      if(singles.length)groups.push({title:w.text('singleGroup'),tracks:singles});
      const tracks=groups.flatMap(group=>group.tracks);
      const current=w.progress.has('auto')?session.course.track:selectedTrack();
      index=Math.max(0,tracks.findIndex(t=>t.id===current.id));
      label(left,w.text('cup.atlas'),36,24,35,paper,true);
      const itinerary=label(left,'',37,72,19,muted);
      panel(left,35,96,421,355,ink);
      const courses=tracks.map(buildCourse);
      const profiles=courses.map(course=>course.points.map(p=>p.y));
      const profileScale=Math.max(1,...profiles.map(p=>Math.max(...p)-Math.min(...p)));
      const profile=g.sprite(()=>{},left.layer);
      const maps:Sprite[]=[];
      const pictures=tracks.map(async(t,i)=>{
        const url=picture(w,'map-'+t.art);
        if(!url)return;
        const s=await g.image(url,{x:245.5,y:213,width:413,height:232,layer:left.layer}).catch(()=>undefined);
        if(s){maps[i]=s;s.visible=i===index;s.name=t[w.language];}
      });
      const overlay=g.sprite(()=>{},left.layer);
      const legendBacking=panel(left,39,97,413,27,ink);
      const legend=label(left,w.text('guide.mapKey'),48,99,18,paper,true);
      const trackLabel=label(left,'',46,333,27,gold,true),trackSpec=label(left,'',47,369,17,muted);
      const shortcut=label(left,'',47,397,18,paper);
      const routeNotes=label(left,'',47,423,19,paper);
      const best=label(right,'',483,32,18,gold);
      const columns:{title:string;rows:number[]}[]=[];
      let firstIndex=0;
      for(const group of groups){
        for(let offset=0;offset<group.tracks.length;offset+=3){
          const rows=group.tracks.slice(offset,offset+3).map((_,i)=>firstIndex+offset+i);
          columns.push({title:group.title,rows});
        }
        firstIndex+=group.tracks.length;
      }
      const cells=columns.map((column,c)=>{
        const x=482+c%2*229;
        const heading=label(right,column.title,x,87,w.language==='zh'?26:20,gold,true);
        const entries=column.rows.map((row,j)=>{
          const track=tracks[row],y=174+j*99;
          const cup=data.cups.find(c=>c.id===track.cupId);
          const round=cup?cup.tracks.indexOf(track.id)+1:j+1;
          const caption=label(right,w.text('cup.stationLaps',{n:round,laps:track.laps}),x+7,y-57,18,muted);
          const pick=button(right,w,track[w.language],x+100,y,197,'secondary',()=>selectIndex(row));
          const mark=panel(right,x-7,y-19,5,38,gold);
          return {caption,pick,mark,row};
        });
        return {heading,entries};
      });
      const currentColumn=()=>columns.findIndex(c=>c.rows.includes(index));
      moveCourse=(horizontal,vertical)=>{
        const col=currentColumn(),rows=columns[col].rows,j=rows.indexOf(index);
        if(horizontal){
          const next=columns[(col+horizontal+columns.length)%columns.length].rows;
          selectIndex(next[Math.min(j,next.length-1)]);
        }else selectIndex(rows[(j+vertical+rows.length)%rows.length]);
      };
      if(columns.length>2)button(right,w,w.text('nextPage'),859,38,148,'secondary',()=>{
        const next=(Math.floor(currentColumn()/2)+1)%Math.ceil(columns.length/2);
        selectIndex(columns[next*2].rows[0]);
      });
      selectIndex=(n)=>{
        retryMode=undefined;
        index=(n+tracks.length)%tracks.length;
        const t=tracks[index],course=courses[index],layout=featuresFor(course);
        itinerary.text=w.text('cup.itineraryGoal')+'  ·  '+w.text('race.limit',{s:t.timeLimitS});
        const xs=course.points.map(p=>p.x),zs=course.points.map(p=>p.z);
        const xmin=Math.min(...xs),xmax=Math.max(...xs),zmid=(Math.min(...zs)+Math.max(...zs))/2;
        const scale=274/(xmax-xmin)*413/640;
        const xy=(p:{x:number;z:number})=>[245.5-(p.z-zmid)*scale,97+47*232/360+(xmax-p.x)*scale] as const;
        const mapPen=overlay.graphics.clear();
        const branchPoint=(u:number)=>xy(sampleBranch(course,layout.branchStart+(layout.branchEnd-layout.branchStart)*u));
        for(const [width,color] of [[6,0x172c33],[3,0x72f1d4]]){
          mapPen.lineStyle(width,color).moveTo(...branchPoint(0));
          for(let j=1;j<=32;j++)mapPen.lineTo(...branchPoint(j/32));
        }
        for(const u of [0,1]){
          const [x,y]=branchPoint(u);
          mapPen.lineStyle(2,0x142f37).beginFill(0x72f1d4).drawCircle(x,y,4.5).endFill();
        }
        const [x,y]=xy(sampleCourse(course,layout.ramp));
        mapPen.lineStyle(2,0x523323).beginFill(0xffcd62).moveTo(x,y-9).lineTo(x+7,y-2).lineTo(x,y+7).lineTo(x-7,y-2).lineTo(x,y-9).endFill();
        mapPen.lineStyle(2,0xffdd81).moveTo(x,y+6).lineTo(x+3,y+10).lineTo(x,y+13);
        // The pictures of the maps arrive later than what is drawn over them.
        for(const over of [overlay,legendBacking,legend])left.layer.setChildIndex(over,left.layer.numChildren-1);
        maps.forEach((s,i)=>{s.visible=i===index;});cells.forEach(({heading,entries},col)=>{
          const visible=Math.floor(col/2)===Math.floor(currentColumn()/2);
          heading.visible=visible;
          for(const {caption,pick,mark,row} of entries){
            caption.visible=pick.sprite.visible=visible;mark.visible=visible&&row===index;
          }
        });
        const wind=session.data.difficulties.find(d=>d.id===session.loadout.difficultyId)!;
        const time=session.profile.records[recordKey(t.id,wind.id)];
        best.text=w.text('record.course',{wind:wind[w.language],time:time?raceClock(time):'—'});
        const heights=profiles[index],low=Math.min(...heights),rise=Math.max(...heights)-low;
        const pen=profile.graphics.clear();
        pen.lineStyle(1,0x557479).moveTo(307,360).lineTo(441,360);
        pen.lineStyle(2,gold);
        for(let i=0;i<=80;i++){
          const height=heights[Math.floor(i*heights.length/80)%heights.length];
          const x=307+i*134/80,y=359-(height-low)*23/profileScale;
          if(i===0)pen.moveTo(x,y);else pen.lineTo(x,y);
        }
        trackLabel.text=t[w.language];
        trackSpec.text=w.text('guide.profile',{length:t.lengthM,gates:t.gates.length,rise:Math.round(rise)});
        shortcut.text=[t.shortcutName?.[w.language],(t.wetBranch?w.text('guide.slickBand',{side:w.text(t.wetBranch[2]>=0?'guide.right':'guide.left'),a:Math.round(t.wetBranch[0]*100),b:Math.round(t.wetBranch[1]*100)}):t.shortcutRisk?.[w.language])].filter(Boolean).join('  ·  ');
        routeNotes.text=w.text('guide.lakeApproach',{saved:t.branch[2],at:Math.round(t.ramp[0]*100)});
        const cup=data.cups.find(c=>c.tracks.includes(t.id))!;
        const first=cup&&data.tracks.find(track=>track.id===cup.tracks[0]);
        singleButton.text=w.text('cup.single',{track:t[w.language]});
        cupButton.sprite.visible=!!first;
        if(first)cupButton.text=w.text('cup.enter',{track:first[w.language]});
      };
      launch=async mode=>{
        if(!ready||g.asking)return;
        if(mode==='cup'&&!data.cups.some(c=>c.id===tracks[index].cupId))mode='single';
        ready=false;
        const id=tracks[index].id;
        const cup=data.cups.find(c=>c.tracks.includes(id))!;
        const choice:EventChoice={mode,id:mode==='cup'?cup.id:id};
        if(retryMode!==mode && w.progress.has('auto') && !await g.confirm(w.text('grid.replace'),{yes:w.text('grid.restart'),no:w.text('grid.keep')})){ready=true;return;}
        if(w.scenes.current!=='courses')return;
        if(startNew(w,choice)){void w.scenes.goto('road');return;}
        selectIndex(index);
        retryMode=mode;
        const target=mode==='cup'?cup.tracks[0]:id;
        const name=data.tracks.find(t=>t.id===target)![w.language];
        (mode==='cup'?cupButton:singleButton).text=w.text('grid.retryVenue',{track:name});
        ready=true;
      };
      button(left,w,w.text('grid.back'),99,489,145,'secondary',()=>void w.scenes.goto('title'));
      button(left,w,w.text('guide.awards'),254,489,145,'secondary',()=>void w.scenes.goto('awards'));
      const singleButton=button(right,w,'',465,489,242,'secondary',()=>launch('single'));
      const cupButton=button(right,w,'',768,489,325,'primary',()=>launch('cup'),68,22);
      selectIndex(index);await Promise.all(pictures);
      // A screen left while its maps loaded takes no input: `ready` is the next one's.
      if(screen.aborted)return;
      selectIndex(index);ready=true;
    },
    update(_dt,g,w){
      if(!ready||g.asking)return;
      const [confirm,back,single,awards,up,down,left,right]=presses(g);
      if(left||g.keys.pressed('left','a'))moveCourse(-1,0);
      else if(right||g.keys.pressed('right','d'))moveCourse(1,0);
      else if(up||g.keys.pressed('up','w'))moveCourse(0,-1);
      else if(down||g.keys.pressed('down','s'))moveCourse(0,1);
      if(single)launch('single');
      else if(confirm||g.keys.pressed('enter','space'))launch(retryMode??'cup');
      else if(awards)void w.scenes.goto('awards');
      else if(back||g.keys.pressed('escape'))void w.scenes.goto('title');
    }
  });
  let ribbonPage=0,nextRibbonPage:(step:number)=>void;
  let navigateRibbon:(horizontal:number,vertical:number)=>void,equipFocused:()=>void;
  wing.scenes.register('awards',{
    label:wing.text('ribbon.title'),pause:false,icon:'🎗',
    async setup(g,w){
      held=padButtons(g);courseBackdrop(g,w,'ledger');playMood(g,'pier');
      const sides=(['left','right'] as const).map(x=>({g,layer:corner(g,w,{x})})),[left,right]=sides;
      label(left,w.text('ribbon.title'),36,27,40,paper,true);
      label(left,w.text('ribbon.rules'),37,84,19,muted);
      const status: (()=>void)[]=[];
      const choices:{id:string,column:number,row:number,mark:Sprite}[]=[];
      let selected=0;
      const focus=(index:number)=>{
        selected=index;
        choices.forEach((choice,i)=>{choice.mark.visible=i===selected;});
      };
      equipFocused=()=>{
        const choice=choices[selected];
        if(!choice)return;
        equipRibbon(w,choice.id);
        status.forEach(refresh=>refresh());
      };
      navigateRibbon=(horizontal,vertical)=>focus(ribbonNeighbour(choices,selected,horizontal,vertical));
      const badges:Promise<unknown>[]=[];
      const badge=({layer}:Side,id:string,x:number,y:number,size:number)=>{
        badges.push(g.image(picture(w,id),{x,y,width:size,height:size,layer}).catch(()=>undefined));
      };
      const columns=session.data.cups.flatMap(cup=>{
        const rewards=session.data.cupRewards.filter(r=>r.cupId===cup.id);
        return Array.from({length:Math.max(1,Math.ceil(rewards.length/3))},(_,i)=>({cup,rewards:rewards.slice(3*i,3*i+3)}));
      });
      const pages=Math.ceil(columns.length/2);
      ribbonPage=Math.min(ribbonPage,Math.max(0,pages-1));
      nextRibbonPage=step=>{
        if(pages<2)return;
        ribbonPage=(ribbonPage+step+pages)%pages;
        void w.scenes.goto('awards');
      };
      if(pages>1)button({g,layer:g.ui},w,w.text('nextPage'),481,488,180,'secondary',()=>nextRibbonPage(1));
      columns.slice(2*ribbonPage,2*ribbonPage+2).forEach(({cup,rewards},i)=>{
        const x=38+i*452,side=sides[i]!;
        panel(side,x,133,430,297);
        badge(side,cup.crest,x+30,166,42);
        label(side,cup[w.language],x+59,148,24,gold,true);
        const completed=session.profile.results[cup.id];
        // Right-aligned to the panel's edge, clear of a cup name as long as "Wind Relay Cup".
        if(completed)label(side,w.text('result.rank',{rank:completed.rank})+'  ·  '+w.text('cup.points',{n:completed.points}),
          x+412,152,17,muted,false,{align:'right'});
        rewards.forEach((r,j)=>{
          const y=206+j*74,owned=session.profile.ribbons.includes(r.id);
          badge(side,'swatch-'+r.art,x+27,y+23,43);
          label(side,r[w.language],x+55,y,20,paper,true);
          label(side,w.text(r.condition),x+55,y+27,17,muted);
          const state=label(side,'',x+177,y+10,18,gold);
          status.push(()=>{state.text=w.text(session.profile.equippedRibbon===r.id?'cup.wearing':owned?'cup.owned':'cup.locked');});
          if(owned){
            const mark=panel(side,x+4,y-5,5,58,gold);
            const index=choices.push({id:r.id,column:i,row:j,mark})-1;
            button(side,w,w.text('cup.equip'),x+352,y+21,116,'secondary',()=>{
              focus(index);equipFocused();
            },48);
          }
        });
      });
      focus(Math.max(0,choices.findIndex(c=>c.id===session.profile.equippedRibbon)));
      status.forEach(fn=>fn());
      button(left,w,w.text('grid.map'),140,488,200,'secondary',()=>void w.scenes.goto('courses'));
      button(right,w,w.text('grid.back'),820,488,213,'primary',()=>void w.scenes.goto('title'),68);
      await Promise.all(badges);
    },
    update(_dt,g,w){
      const [confirm,back,next,,up,down,left,right]=presses(g);
      if(next||g.keys.pressed('tab')){nextRibbonPage(1);return;}
      if(back||g.keys.pressed('escape')){void w.scenes.goto('title');return;}
      if(left||g.keys.pressed('left','a'))navigateRibbon(-1,0);
      else if(right||g.keys.pressed('right','d'))navigateRibbon(1,0);
      else if(up||g.keys.pressed('up','w'))navigateRibbon(0,-1);
      else if(down||g.keys.pressed('down','s'))navigateRibbon(0,1);
      if((confirm||g.keys.pressed('enter','space'))&&session.profile.ribbons.length){
        g.sfx.play('silk-tap');equipFocused();
      }
    }
  });
  let podiumMenu:ReturnType<typeof createMenuFocus>|undefined;
  let backFromPodium:()=>void;
  wing.scenes.register('podium',{
    label:wing.text('cup.podium'),pause:false,icon:'🪁',
    async setup(g,w){
      const screen=w.scenes.scope.signal;
      podiumMenu=undefined;
      const run=session.run,receipt=run?.receipt;
      const cup=run && session.data.cups.find(c=>c.id===run.cupId);
      if(!cup || !run || !receipt || run.rounds.length!==cup.tracks.length){
        void w.scenes.goto('title');return;
      }
      playMood(g,receipt.won?'pier':'reprise');g.sfx.play(receipt.won?'silk-win':'silk-lose');
      const rows=standings(run),player=rows[receipt.rank-1];
      cover(g,w,panel({g,layer:g.ui},0,0,960,540,0x112831),true);
      const left={g,layer:corner(g,w,{x:'left'})},right={g,layer:corner(g,w,{x:'right'})};
      // An English cup name runs to about x 250 at this size; the place and points start after it.
      const english=w.language==='en';
      label(left,cup[w.language],28,19,28,gold,true);
      label(left,w.text('result.rank',{rank:receipt.rank}),english?272:212,20,29,paper,true);
      label(left,w.text('cup.points',{n:receipt.points}),english?412:395,25,20,muted);
      const image=({layer}:Side,slot:string,x:number,y:number,width:number,height:number)=>{
        const url=picture(w,slot);
        return url?g.image(url,{x,y,width,height,layer}).catch(()=>undefined):undefined;
      };
      const painting=picture(w,'back-podium');
      if(painting)await g.image(painting,{x:265,y:208,width:482,height:271,layer:left.layer}).catch(()=>undefined);
      if(screen.aborted)return;
      // Ceremonial Gold / Silver / Bronze laurel & rank plaque pedestals anchored directly onto the three podium steps!
      const podiumX=[281,196,366], podiumFloor=[256,274,278], podiumSize=[122,102,98];
      const medalColors=[0xffd26e,0xd6e6ec,0xe09a63], plaqueFill=[0x3a2416,0x1d313a,0x33221c];
      const plaques=g.sprite(pen=>{
        // Gilded frame around the podium painting
        pen.lineStyle(2,gold,.55).drawRoundRect(23,72,484,273,8);
        rows.slice(0,3).forEach((_,i)=>{
          const cx=podiumX[i]!, fy=podiumFloor[i]!, sz=podiumSize[i]!;
          const medal=medalColors[i]!, bg=plaqueFill[i]!;
          const pw=i===0?96:80, ph=26;
          // Soft warm pedestal shadow + laurel crown riser under portrait cloud-scroll base
          pen.lineStyle().beginFill(0x0c181e,.58).drawEllipse(cx,fy-4,pw*.56,9).endFill();
          // Ceremonial name & rank plaque draped over the front of each wooden podium step
          pen.beginFill(bg,.94).drawRoundRect(cx-pw/2,fy-2,pw,ph,7).endFill();
          pen.lineStyle(1.8,medal,.92).drawRoundRect(cx-pw/2,fy-2,pw,ph,7);
          // Rank sash ribbon tabs flanking the plaque
          pen.lineStyle().beginFill(medal,.88)
            .moveTo(cx-16,fy+ph-2).lineTo(cx-10,fy+ph+12).lineTo(cx-3,fy+ph-2)
            .moveTo(cx+3,fy+ph-2).lineTo(cx+10,fy+ph+12).lineTo(cx+16,fy+ph-2).endFill();
          // Subtle golden halo ring behind top-3 half-body portrait
          pen.lineStyle(1.6,medal,i===0?.75:.48).drawCircle(cx,fy-sz*.48,sz*.43);
        });
      },left.layer);
      plaques.touchEnabled=false;
      const portraits=rows.slice(0,3).map(async (row,i)=>{
        const x=podiumX[i]!,floor=podiumFloor[i]!,size=podiumSize[i]!;
        const driver=session.data.drivers.find(d=>d.id===row.driverId)!;
        const portrait=await image(left,'portrait-'+driver.art,x,floor-size*.48,size,size);
        if(portrait)portrait.name=driver[w.language];
        const plate=label(left,(i+1)+' · '+driver[w.language],x,floor+2,17,medalColors[i]!,true,{align:'center'});
        plate.scaleX=Math.min(1,(i===0?92:76)/Math.max(1,plate.width));
      });
      label(left,w.text('cup.history'),28,358,18,gold,true);
      session.data.cups.forEach((c,i)=>{
        const past=session.profile.results[c.id];
        if(past)label(left,c[w.language]+' · '+w.text('result.rank',{rank:past.rank}),28,385+i*26,17,muted);
      });
      if(!receipt.awards.length)label(left,w.text(player.finishes?'cup.colorsKept':'cup.noRibbon'),269,357,17,muted);
      else g.sfx.play('silk-award');
      receipt.awards.forEach((id,j)=>{
        const r=session.data.cupRewards.find(a=>a.id===id)!;
        portraits.push((async()=>{await image(left,'swatch-'+r.art,285,369+j*26,28,28);})());
        label(left,r[w.language],311,357+j*26,17,paper);
      });
      const worn=session.data.cupRewards.find(r=>r.id===session.profile.equippedRibbon);
      if(worn)label(left,w.text('cup.wornRibbon',{name:worn[w.language]}),28,438,17,gold);
      panel(right,521,15,414,441,ink);
      label(right,w.text('cup.scores'),538,28,25,gold,true);
      rows.forEach((r,i)=>{
        const y=77+i*46,me=r.driverId===run.driverId;
        // Alternate rows stand on a lighter band, so that a name and its points far to the right are read as one line.
        if(me){panel(right,530,y-6,396,44,0x40564f);panel(right,530,y-6,3,44,gold);}
        else if(i%2)panel(right,530,y-6,396,44,0x1e3942);
        label(right,String(i+1).padStart(2,'0'),541,y,20,medalColors[i]??(me?gold:muted),i<3);
        const name=session.data.drivers.find(d=>d.id===r.driverId)![w.language];
        const tie=i?compareTie(rows[i-1],r):undefined;
        // A driver on the same points as the one above gets a note under the name: the rule that ordered the two, this
        // row's value and the value above. The name moves up a little so that both lines stay inside the row's band,
        // and the note keeps 17 units, readable on a phone, starting a little left of the name to end inside the band.
        label(right,name,630,tie?y-3:y,21,paper,me);
        label(right,w.text('cup.points',{n:r.points}),912,y,19,me?gold:paper,me,{align:'right'});
        if(tie){
          const value=(n:number)=>tie.field==='totalMs'?raceClock(n):String(n);
          label(right,w.text('cup.tieNote',{rule:w.text(tie.label),mine:value(tie.second),above:value(tie.first)}),
            624,y+19,17,muted);
        }
        portraits.push((async()=>{
          const face=await image(right,'portrait-'+session.data.drivers.find(d=>d.id===r.driverId)!.art,596,y+13,40,40);
          if(face)face.name=name;
        })());
      });
      const leave=(scene:string)=>{w.progress.erase('auto');void w.scenes.goto(scene);};
      podiumMenu=createMenuFocus(g,w);
      backFromPodium=()=>leave('title');
      podiumMenu.button(w.text('guide.awards'),{x:151,y:489,width:211,height:68,role:'primary',size:23,layer:forButtons(left.layer)},()=>leave('awards'),true);
      podiumMenu.button(w.text('grid.map'),{x:448,y:489,width:201,height:64,role:'secondary',size:18,layer:forButtons(left.layer)},()=>leave('courses'));
      podiumMenu.button(w.text('grid.back'),{x:811,y:489,width:218,height:64,role:'secondary',size:18,layer:forButtons(right.layer)},backFromPodium);
      await Promise.all(portraits);
    },
    update(){podiumMenu?.update(backFromPodium);}
  });
}
