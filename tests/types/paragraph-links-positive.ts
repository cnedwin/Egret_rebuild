// SPDX-License-Identifier: Apache-2.0
import type {EventType} from '@egret/engine';
import type {PointerInput} from '@egret/engine/input';
import {TextEvent} from '@egret/engine/paragraph';
import type {Paragraph, ParagraphLink, ParagraphRequestInput, ParagraphProviderCapabilities, TextShadow} from '@egret/engine/paragraph';
import type {TextShadow as RasterShadow} from '@egret/engine/text';
import type {BrowserGameLabelOptions, BrowserGameParagraphLabelOptions} from '@egret/engine/web/game';
declare const paragraph: Paragraph;
declare const input: PointerInput;
const shadow: TextShadow = {color:0x102030,alpha:0.5,offsetX:2,offsetY:2,blur:4};
const same: RasterShadow = shadow;
const request: ParagraphRequestInput = {text:'Open the gate',width:200,fontFamilies:['sans-serif'],fontSize:20,locale:'en',direction:'ltr',fillColor:0xffffff,density:2,runs:[{start:5,end:13,href:'event:gate'}],shadow};
const capabilities: ParagraphProviderCapabilities = {shadow:true,textGeometry:true};
paragraph.setRequest(request);
const link: EventType<ParagraphLink> = TextEvent.LINK;
const stop: () => void = paragraph.activateLinksWith(input.events.tap);
paragraph.on(TextEvent.LINK, event => { const href: string = event.payload.href; const text: string = event.payload.text; void href; void text; });
const found: ParagraphLink | undefined = paragraph.linkAt(4, 4);
const links: readonly ParagraphLink[] = paragraph.getLinks();
if (found) { const done: boolean = paragraph.activateLink(found); void done; }
const label: BrowserGameLabelOptions = {text:'Hi',shadow};
const cleared: BrowserGameLabelOptions = {shadow:undefined};
const paragraphLabel: BrowserGameParagraphLabelOptions = {shadow:{color:0}};
void same; void capabilities; void link; void stop; void links; void label; void cleared; void paragraphLabel;
