import {place,shift} from '../edges.ts';
import {enemyKind} from '../data.ts';
import {state,type Guard} from '../state.ts';
import {group,ink,plate,type Game} from './paper.ts';

const danger=0xff7053,brass=0xffbe63,lit=0xa9f6dc;

// Sight and warning are separate: a guard behind the player can be winding up
// while the lamp is still identifying someone else. No names outside the beam.
export function fieldMarks(g:Game,hud:ReturnType<typeof group>,touch:boolean){
  const mark=group(g,hud);
  const point=[0,0,0],screen={x:0,y:0,depth:0,inFront:false,onScreen:false};
  function pointer(color:number){
    return g.sprite(p=>{
      p.lineStyle(8,ink,.94).moveTo(-10,6).lineTo(0,-4).lineTo(10,6);
      p.lineStyle(4,color).moveTo(-10,6).lineTo(0,-4).lineTo(10,6);
    },mark);
  }
  const aim=pointer(brass),lock=pointer(lit),impact=pointer(danger);
  const dial=group(g,mark);
  plate(g,-22,-4,44,8,ink,.96,dial);
  const fuse=plate(g,0,-2,40,4,danger,1,dial);fuse.x=-20;
  const wound=g.sprite(p=>{
    p.lineStyle(4,danger).moveTo(-23,-7).lineTo(-23,7).moveTo(23,-7).lineTo(23,7);
  },mark);
  mark.visible=false;
  function show(guard:Guard|undefined,angle:number,centered:boolean,hurt:boolean){
    mark.visible=!!guard;
    if(!guard)return;
    const kind=enemyKind(guard.kind);
    point[0]=guard.x;point[1]=kind.eyeHeight;point[2]=guard.z;
    place(g,point,screen);
    // If a guard slips behind a thumb zone, keep the pointer in the clear
    // strip instead of laying a false target over the button or player's body.
    const near=shift(g,'left','top'),far=shift(g,'right','bottom');
    const left=(touch?366:32)+near.x,right=(touch?622:928)+far.x,top=near.y,foot=Math.min(0,far.y);
    const clear=screen.onScreen && screen.x>=left && screen.x<=right && screen.y>=160+top && screen.y<=407+foot;
    mark.x=Math.max(left,Math.min(right,screen.x));
    mark.y=Math.max((touch?164:137)+top,Math.min(380+foot,screen.y-20));
    const warning=guard.windup>0;
    aim.visible=!warning&&!hurt&&!centered;
    lock.visible=!warning&&!hurt&&centered;
    impact.visible=warning||hurt;
    const head=impact.visible?impact:centered?lock:aim;
    head.rotation=clear?180:angle;
    head.y=warning?-4:0;
    dial.visible=warning;
    dial.y=-17;
    if(warning)fuse.scaleX=Math.max(.01,guard.windup/(guard.pulse?kind.pulseTell:kind.windup));
    wound.visible=hurt;
    if(hurt&&!g.reducedMotion)wound.alpha=.65+.35*Math.cos(state.elapsed*9);
    else wound.alpha=1;
  }
  // The notebook appears on the same tick as the latch opens. Briefly edge
  // the revealed items there, without delaying controls or pausing the street.
  const reveal=g.sprite(p=>{
    p.lineStyle(4,lit).moveTo(48,133).lineTo(34,133).lineTo(34,154);
    p.moveTo(264,133).lineTo(278,133).lineTo(278,154);
    p.moveTo(34,193).lineTo(34,207).lineTo(48,207);
    p.moveTo(264,207).lineTo(278,207).lineTo(278,193);
  },g.ui);
  reveal.visible=false;
  let openedAt=-1;
  function opened(){openedAt=state.elapsed;}
  function notebook(bag:boolean){
    const age=state.elapsed-openedAt;
    reveal.visible=bag && age<.55;
    if(reveal.visible)reveal.alpha=g.reducedMotion?1:Math.min(1,(.55-age)*3);
    if(!bag)openedAt=-1;
  }
  return {show,opened,notebook};
}
