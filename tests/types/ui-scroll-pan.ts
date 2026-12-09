// SPDX-License-Identifier: Apache-2.0
// A strict consumer of the pan of a scroll control and of the target of a managed list: what it may write, and four things it may not.
import {createScrollControl} from '@egret/engine/ui';
import type {ScrollControl,ScrollPanOptions,VirtualListHandle} from '@egret/engine/ui';
import type {PointerInput} from '@egret/engine/input';
import type {DisplayObject} from '@egret/engine';
declare const input:PointerInput,viewport:DisplayObject,list:VirtualListHandle<string>;
const pan:ScrollPanOptions={input,target:viewport,pointerTypes:['touch','mouse'],slop:8};
const rows:ScrollPanOptions={input,target:list.target};
const scroll:ScrollControl=createScrollControl({viewportLength:120,contentLength:600,pan,onPanChange:(panning:boolean)=>{void panning;}});
createScrollControl({viewportLength:60,contentLength:600,pan:rows,onScroll:(offset:number)=>{list.setScrollOffset(offset);}});
const now:boolean=scroll.panning;void now;
// @ts-expect-error a pan needs its input
createScrollControl({viewportLength:1,contentLength:2,pan:{target:viewport}});
// @ts-expect-error a pointer is a mouse, a finger or a pen
createScrollControl({viewportLength:1,contentLength:2,pan:{input,target:viewport,pointerTypes:['finger']}});
// @ts-expect-error whether it pans is read, not written
scroll.panning=true;
// @ts-expect-error the target of a list is read, not replaced
list.target=viewport;
