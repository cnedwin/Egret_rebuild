// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {PNG} from 'pngjs';
import {encodeProjectFrame} from '../../../scene/project-frame.mjs';
import {createIosImages} from '../../images.mjs';
import {openGame} from './board.mjs';
import {prepare} from './prepare.mjs';

test('the portable board captures seven genuine frame variants and restores the current page after reopening',
  {skip:process.platform !== 'darwin'}, async () => {
    const temp = await mkdtemp(join(tmpdir(), 'egret-advanced-board-'));
    let game;
    try {
      const folder = join(temp,'project');
      await prepare(folder);
      const jpeg = await readFile(join(folder,'wide.jpg'));
      const converted = join(temp,'decoded.png');
      execFileSync('/usr/bin/sips',['-s','format','png',join(folder,'wide.jpg'),'--out',converted]);
      const lossy = await readFile(converted);
      const saved = new Map(), lifetime = new AbortController();
      const images = createIosImages({decodeImage(buffer) {
        const bytes = Buffer.from(buffer);
        const parsed = PNG.sync.read(bytes.equals(jpeg) ? lossy : bytes);
        return {width:parsed.width,height:parsed.height,pixels:new Uint8Array(parsed.data)};
      }}, lifetime.signal);
      const host = {surface:{}, close:async () => {}, signal:lifetime.signal, images,
        assets:{readBytes:name=>readFile(join(folder,name))},
        storage:{getItem:key=>saved.get(key) ?? null, setItem:(key,value)=>saved.set(key,value)},
        setTimeout(fn,ms) {const id=setTimeout(fn,ms);return ()=>clearTimeout(id);}};
      game = await openGame(host);
      const versions = [3,4,5,6,2,2,2];
      let png;
      for (const [i,version] of versions.entries()) {
        const frame = game.capture(i), [page] = game.currentPages();
        const bytes = encodeProjectFrame(frame,i,new Map([[page.source,page.slot]]));
        assert.equal(Buffer.from(bytes).toString('ascii',0,4),'EGR'+version);
        assert.equal(page.slot,1);
        if (i === 4) png = page.pixels();
        if (i === 5) {
          assert.deepEqual([...page.pixels().slice(20,24)],[210,48,179,255]);
          assert.deepEqual([...png.slice(20,24)],[255,0,0,255]);
        }
        if (i < 6) {
          game.input({type:'down',id:1,x:64,y:48}); game.input({type:'up',id:1,x:64,y:48});
        }
      }
      assert.deepEqual([game.currentPages()[0].width,game.currentPages()[0].height],[6,2]);
      await game.close(); game = await openGame(host);
      assert.equal(game.currentPages()[0].width,6);
    } finally {
      try {await game?.close();} finally {await rm(temp,{recursive:true,force:true});}
    }
  });
