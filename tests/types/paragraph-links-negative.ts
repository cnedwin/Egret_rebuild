// SPDX-License-Identifier: Apache-2.0
import {createEventType} from '@egret/engine';
import {TextEvent} from '@egret/engine/paragraph';
import type {Paragraph, ParagraphLink, ParagraphStyleRun, TextShadow} from '@egret/engine/paragraph';
declare const paragraph: Paragraph;
declare const link: ParagraphLink;
const href: ParagraphStyleRun = {start:0,end:2,href:7};
const shadow: TextShadow = {alpha:0.5};
paragraph.activateLinksWith(createEventType<{readonly x:number;readonly y:number}>('game.press'));
link.href = 'event:other';
TextEvent.LINK = createEventType<ParagraphLink>('game.link');
paragraph.activateLink('event:gate');
void href; void shadow;
