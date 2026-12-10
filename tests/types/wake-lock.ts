// SPDX-License-Identifier: Apache-2.0
// A strict consumer of keeping the screen awake, from the browser kit and from play: the page's own document and
// navigator fit the kit, and six things it may not write.
import {createBrowserWakeLock} from '@egret/engine/web/kit';
import type {BrowserWakeLock,BrowserWakeLockOptions,BrowserWakeLockStatus} from '@egret/engine/web/kit';
import type {PlayGame} from '@egret/engine/play';
declare const game:PlayGame;
const page:BrowserWakeLockOptions={document,navigator};
const lock:BrowserWakeLock=createBrowserWakeLock(page);
const asked:Promise<BrowserWakeLockStatus>=lock.keepAwake(true),now:BrowserWakeLockStatus=lock.status;void asked;void now;
lock.keepAwake(false).then((status:BrowserWakeLockStatus)=>{void status;});lock.dispose();
createBrowserWakeLock().dispose();
const played:Promise<BrowserWakeLockStatus>=game.keepAwake(true),shown:BrowserWakeLockStatus=game.wakeLock;void played;void shown;
switch(game.wakeLock){case 'off':case 'pending':case 'held':case 'hidden':case 'denied':case 'unavailable':break;default:{const never:never=game.wakeLock;void never;}}
// @ts-expect-error on or off is true or false
lock.keepAwake('on');
// @ts-expect-error what came of it is read, not written
lock.status='held';
// @ts-expect-error what came of it is one of six words
const other:BrowserWakeLockStatus='asleep';void other;
// @ts-expect-error the game's lock is read, not written
game.wakeLock='off';
// @ts-expect-error keeping awake says whether
game.keepAwake();
// @ts-expect-error a wake lock is of the screen
createBrowserWakeLock({navigator:{wakeLock:{request:(type:'system')=>Promise.reject(type)}}});
