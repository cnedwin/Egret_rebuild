// SPDX-License-Identifier: Apache-2.0
// A strict consumer of the glide of a scroll control: what it may write, and what it may not.
import {createScrollControl} from '@egret/engine/ui';
import type {ScrollControl,ScrollMomentumOptions,ScrollPanOptions} from '@egret/engine/ui';
import type {PointerInput} from '@egret/engine/input';
import type {DisplayObject} from '@egret/engine';
declare const input:PointerInput,viewport:DisplayObject;
const momentum:ScrollMomentumOptions={pointerTypes:['touch','pen'],timeConstant:0.5,maxSpeed:6000,minSpeed:20};
const pan:ScrollPanOptions={input,target:viewport,pointerTypes:['touch','pen'],momentum};
const scroll:ScrollControl=createScrollControl({viewportLength:120,contentLength:600,pan,onGlideChange:(gliding:boolean)=>{void gliding;}});
createScrollControl({viewportLength:120,contentLength:600,pan:{input,target:viewport,momentum:false}});
createScrollControl({viewportLength:120,contentLength:600,pan:{input,target:viewport,momentum:true}});
const now:boolean=scroll.gliding;void now;
// @ts-expect-error momentum is a switch or its options
createScrollControl({viewportLength:1,contentLength:2,pan:{input,target:viewport,momentum:'on'}});
// @ts-expect-error a pointer that glides is a mouse, a finger or a pen
createScrollControl({viewportLength:1,contentLength:2,pan:{input,target:viewport,momentum:{pointerTypes:['finger']}}});
// @ts-expect-error the time constant is a number of seconds
createScrollControl({viewportLength:1,contentLength:2,pan:{input,target:viewport,momentum:{timeConstant:'slow'}}});
// @ts-expect-error whether it glides is read, not written
scroll.gliding=false;
