// SPDX-License-Identifier: Apache-2.0
// A strict consumer of the 2D trail of the particles entry: what it may write, and five things it may not.
import {createTrail2D} from '@egret/engine/particles';
import type {Trail2D,Trail2DOptions,Trail2DPoint,Trail2DSnapshot} from '@egret/engine/particles';
import type {AssetLease,DisplayObject,Scope,Texture} from '@egret/engine';
declare const scope:Scope,texture:AssetLease<Texture>,hero:DisplayObject;
const options:Trail2DOptions={texture,lifetime:0.4,startWidth:12,endWidth:0,startAlpha:1,endAlpha:0,
 startColor:0x66ccff,endColor:0x2244aa,minDistance:3,maxPoints:128,target:hero,emitting:true,blendMode:'add'};
const trail:Trail2D=scope.use(createTrail2D(options));
const plain:Trail2D=createTrail2D();
trail.moveTo(10,20);trail.update(1/60);trail.stop();trail.start();trail.clear();plain.dispose();
const points:readonly Trail2DPoint[]=trail.points(),age:number|undefined=points[0]?.age,picture:Trail2DSnapshot=trail.snapshot();
const head:number=trail.x+trail.y,on:boolean=trail.emitting;void age;void picture;void head;void on;
// @ts-expect-error a trail lives a number of seconds
createTrail2D({lifetime:'long'});
// @ts-expect-error a width is a number
createTrail2D({startWidth:'wide'});
// @ts-expect-error the head is moved with moveTo
trail.x=5;
// @ts-expect-error a target is a display object
createTrail2D({target:{x:1,y:2}});
// @ts-expect-error a snapshot is read, not written
picture.points=0;
