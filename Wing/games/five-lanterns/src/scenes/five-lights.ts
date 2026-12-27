import { createCamera2D, type PlayGame, type Sprite } from '@egret/2d';
import { elementRules } from '../data.ts';
import { Gallery, ink, paper } from './board-view.ts';
import { generationCue, glowOpacity, glowSeconds, type LastGateCue } from '../light-cue.ts';
import { H, W } from '../stage.ts';
import { arrivalLights } from './bridge-light.ts';
import { drawnStand, duelPlaces, type Stand } from './stand.ts';
import { glint } from './lights.ts';
import type { Shelf } from './shelf.ts';

const clamp = (n:number) => Math.max(0,Math.min(1,n));
const turn = Math.PI*2;

export class FiveLights {
  private camera:ReturnType<typeof createCamera2D>;
  private layer:Sprite;
  private age=0;
  private duration=0;
  private paint?: (age:number)=>void;
  private calm=false;
  private ending?:{cue:LastGateCue; age:number; duration:number; paint:(age:number)=>void; river?:Sprite; night?:Sprite};

  constructor(private game:PlayGame, private art:Gallery, duel:Sprite, private shelf:Shelf, scope:PlayGame['scope']) {
    this.camera=scope.use(createCamera2D({world:duel,width:W,height:H}));
    this.layer=game.sprite(undefined,game.ui);
    this.layer.touchChildren=this.layer.touchEnabled=false;
  }

  private view:Stand=drawnStand;
  /** The shades reach every edge of the window and the camera leans in on the duel, wherever that stands. */
  stand(view:Stand) {this.view=view;}
  private cover(color:number,layer:Sprite) {
    const {x,y,width,height}=this.view.screen;
    return this.game.rect(x+width/2,y+height/2,width+4,height+4,color,layer);
  }

  get active() {return this.age<this.duration;}
  get finale() {return !!this.ending;}
  get holdingFinale() {return !!this.ending && this.ending.age<this.ending.duration;}

  private clear() {
    while(this.layer.numChildren) this.shelf.remove(this.layer.getChildAt(0) as Sprite);
    this.camera.setZoom(1);
    this.camera.lookAt(W/2,H/2);
    this.camera.update(0);
    this.paint=undefined;
  }

  private begin(seconds:number, calm:boolean) {
    this.clear();
    this.age=0;
    this.calm=calm;
    this.duration=seconds;
    if(this.calm) {
      const veil=this.cover(0xffdfa4,this.layer);
      veil.alpha=0;
      this.paint=t=>{veil.alpha=glowOpacity(t);};
    }
  }

  generation(cue:NonNullable<ReturnType<typeof generationCue>>, title:string) {
    this.begin(cue.seconds, cue.kind==='glow');
    if(cue.kind==='glow') return;
    const {from,seconds}=cue;
    const {screen,drop}=this.view, duel=duelPlaces(this.view).middle;
    const g=this.game, cx=W/2, cy=H/2+drop, radius=122;
    const seal=g.sprite(undefined,this.layer);
    const ground=g.sprite(p=>p.beginRadialGradientFill(cx,cy,315,[
      {offset:0,color:0x121722,alpha:.66},{offset:.65,color:0x222029,alpha:.32},
      {offset:1,color:0x141824,alpha:.12}],465).drawRect(screen.x,screen.y,screen.width,screen.height).endFill(),seal);
    const wave=g.sprite(p=>p.lineStyle(5,elementRules[from].color,.15).drawCircle(0,0,147)
      .lineStyle(1,paper,.58).drawCircle(0,0,151),seal);
    wave.x=cx; wave.y=cy;
    const rings:Sprite[]=[];
    const sparks:Sprite[]=[];
    let elem=from;
    for(let i=0;i<5;i++) {
      const color=elementRules[elem].color, angle=-Math.PI/2+i*turn/5;
      const group=g.sprite(undefined,seal);
      const x=cx+Math.cos(angle)*radius, y=cy+Math.sin(angle)*radius;
      g.sprite(p=>{
        p.lineStyle(5,color,.22).drawArc(cx,cy,radius,angle+.25,angle+turn/5-.25)
          .lineStyle(1.4,color).drawArc(cx,cy,radius,angle+.25,angle+turn/5-.25).lineStyle(0);
        glint(p,x,y,58,color);
        p.lineStyle(2,color).beginFill(0x211f22,.92).drawCircle(x,y,22).endFill()
          .lineStyle(.9,paper,.9).drawCircle(x,y,26);
      },group);
      this.art.bead(group,elem,x,y,35,35);
      group.alpha=0;
      rings.push(group);
      const spark=g.sprite(p=>p.beginFill(color,.3).drawCircle(0,0,6).endFill()
        .beginFill(0xffefd2).drawCircle(0,0,2.4).endFill(),seal);
      sparks.push(spark);
      elem=elementRules[elem].generates;
    }
    const crest=g.sprite(p=>p.beginFill(0x1d2026,.9).drawRoundRect(cx-60,cy-25,120,66,12).endFill()
      .lineStyle(1,0xc99b61,.8).drawRoundRect(cx-60,cy-25,120,66,12)
      .lineStyle(1.5,paper,.9).moveTo(cx-5,cy-5)
      .lineTo(cx+2,cy).lineTo(cx-5,cy+5),seal);
    this.art.bead(crest,from,cx-31,cy,36,36);
    this.art.bead(crest,elementRules[from].generates,cx+31,cy,36,36);
    this.shelf.text(title,{x:cx,y:cy+27,size:18,bold:true,align:'center',baseline:'middle',color:0xffe3a0,layer:crest,
      stroke:3,strokeColor:0x4a1608});
    this.paint=t=>{
      const envelope=clamp(t/.08)*clamp((seconds-t)/.28);
      ground.alpha=envelope; seal.alpha=clamp((seconds-t)/.22);
      wave.scaleX=wave.scaleY=.64+2.6*(1-(1-t/seconds)**2);
      wave.alpha=envelope*(1-t/seconds);
      rings.forEach((ring,i)=>{ring.alpha=clamp((t-i*.12)/.085);});
      sparks.forEach((spark,i)=>{
        const u=clamp((t-i*.12)/.12);
        const angle=-Math.PI/2+(i+u)*turn/5;
        spark.x=cx+Math.cos(angle)*radius;
        spark.y=cy+Math.sin(angle)*radius;
        spark.alpha=Math.sin(u*Math.PI);
      });
      crest.alpha=clamp((t-.12)/.12);
      const push=.049*Math.sin(Math.PI*t/seconds)**2;
      this.camera.setZoom(1+push);
      this.camera.lookAt(cx,H/2-(H/2-duel)*push/(1+push));
      this.camera.update(0);
    };
    this.paint(0);
  }

  get cue() {
    if(this.holdingFinale) return this.ending!.cue;
    if(this.active) return this.calm ? 'generation-glow' : 'generation-rings';
    return 'idle';
  }

  step(dt:number) {
    const end=this.ending;
    if(end) {
      if(this.game.reducedMotion && end.river) {
        this.game.remove(end.river);
        this.game.remove(end.night!);
        end.river=undefined;
        end.cue='ferry-glow';
        end.duration=end.age+glowSeconds;
        end.paint=()=>{};
        this.begin(glowSeconds,true);
      }
      end.age=Math.min(end.duration,end.age+dt);
      end.paint(end.age);
    }
    if(!this.active) return;
    if(this.game.reducedMotion && !this.calm) this.begin(glowSeconds,true);
    this.age=Math.min(this.duration,this.age+dt);
    this.paint?.(this.age);
    if(!this.active) this.clear();
  }

  lastGate(cue:LastGateCue, backdrop:string) {
    if(cue==='ferry-glow') {
      if(!this.calm || !this.active) this.begin(glowSeconds,true);
      this.ending={cue,age:0,duration:this.duration-this.age,paint:()=>{}};
      return;
    }
    const g=this.game;
    const night=this.cover(0x101825,g.ui);
    const river=g.sprite(undefined,g.ui), print=g.sprite(undefined,river);
    river.touchChildren=river.touchEnabled=night.touchEnabled=false;
    river.y=405+this.view.drop;
    // The run is over: the words and buttons that asked for another move go dark under the print.
    const {screen}=this.view, foot=screen.y+screen.height-river.y;
    if(foot>285) river.graphics.beginFill(ink).drawRect(0,285,W,foot-285).endFill();
    print.clipRect={x:0,y:0,width:W,height:286};
    this.art.picture(print,backdrop,225,140,470,300,'cover');
    const glow=arrivalLights(g,print);
    const rules=g.sprite(p=>p.lineStyle(1,0xdfb275,.9)
      .moveTo(0,1).lineTo(W,1).moveTo(0,284).lineTo(W,284),river);
    const paint=(t:number)=>{
      const rise=clamp((t-.2)/.37);
      night.alpha=.27*rise;
      river.alpha=rise;
      rules.alpha=.65*rise;
      glow(clamp((t-.38)/.22),t);
    };
    this.ending={cue,age:0,duration:1.24,paint,night,river};
    paint(0);
  }
}
