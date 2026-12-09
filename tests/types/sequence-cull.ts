// SPDX-License-Identifier: Apache-2.0
// A strict consumer of culling for sequence controllers: what it may write, and what it may not.
import {createSequenceController,createSequenceCullView} from '@egret/engine/animation';
import type {SequenceController,SequenceControllerOptions,SequenceControllerStatus,SequenceCullView} from '@egret/engine/animation';
import type {Bitmap,Engine,Rectangle2D,Scope,SequenceClip} from '@egret/engine';
declare const engine:Engine,scope:Scope,bitmap:Bitmap,clip:SequenceClip;
const area:Rectangle2D={x:0,y:0,width:640,height:360};
const view:SequenceCullView=createSequenceCullView(area,32);
const empty:SequenceCullView=createSequenceCullView();
const options:SequenceControllerOptions={profile:'egret.sequence-control/1',totalPlays:'infinite',cull:view};
const controller:SequenceController=createSequenceController(engine,scope,bitmap,clip,options);
view.set({x:0,y:0,width:960,height:540});
view.set(area,8);
empty.set();
const shown:Rectangle2D|undefined=view.view;void shown;
const margin:number=view.margin;void margin;
const status:SequenceControllerStatus=controller.getStatus();
const culled:boolean=status.culled;void culled;
// @ts-expect-error a cull option is a view made by createSequenceCullView, not a rectangle
createSequenceController(engine,scope,bitmap,clip,{profile:'egret.sequence-control/1',cull:area});
// @ts-expect-error a margin is a number of stage units
createSequenceCullView(area,'wide');
// @ts-expect-error a view is a rectangle
view.set({x:0,y:0});
// @ts-expect-error a view cannot be forged
const forged:SequenceCullView={view:area,margin:0,set(){}};void forged;
// @ts-expect-error whether the last tick was culled is read, not written
status.culled=false;
