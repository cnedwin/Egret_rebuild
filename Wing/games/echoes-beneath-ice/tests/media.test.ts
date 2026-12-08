import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import {catalog} from '../src/data.ts';

const root = new URL('../', import.meta.url);
// Wing 的规则副本只携带源码、测试和根目录 JSON；完整工程还须校验素材本体。
const rulesOnly = !['assets/', 'design.md', 'game.mjs'].some(path => existsSync(new URL(path, root)));

test('画作槽关联 PNG 或 JPEG，完整工程中的 PNG 原图符合 Wing 解码格式', () => {
    const game = JSON.parse(readFileSync(new URL('wing.game.json', root), 'utf8'));
    const chunks = new Set(['IHDR','IDAT','IEND','sRGB','gAMA','cHRM']);
    for (const slot of game.slots) {
        if (slot.kind !== 'sprite2d') continue;
        assert.match(slot.file, /^assets\/.+\.(?:png|jpg)$/, slot.id);
        if (rulesOnly) continue;
        const png = readFileSync(new URL(slot.file, root));
        // A full-screen scene with no transparency is kept as a JPEG.
        if (slot.file.endsWith('.jpg')) {
            assert.ok(png[0] === 0xff && png[1] === 0xd8, slot.id);
            continue;
        }
        assert.equal(png.subarray(1,4).toString(),'PNG',slot.id);
        assert.ok(png[24] === 8 && [2,6].includes(png[25]) && png[28] === 0, slot.id);
        let offset = 8;
        while (offset < png.length) {
            const size = png.readUInt32BE(offset);
            const type = png.toString('ascii', offset + 4, offset + 8);
            assert.ok(chunks.has(type), slot.id + ' / ' + type);
            offset += 12 + size;
        }
        assert.equal(offset,png.length,slot.id);
    }
});

test('六枚岸印分别关联六段拟音，完整工程中的录音为立体声且末拍铜钟超过两秒',()=>{
    const manifest=JSON.parse(readFileSync(new URL('../wing.game.json',import.meta.url),'utf8'));
    const takes=new Set<string>();
    const files=new Set<string>();
    for(const reward of catalog.rewards){
        const slot=manifest.slots.find(s=>s.id==='sfx-'+reward.echoSound);
        assert.equal(slot.kind,'audio_sfx');
        assert.deepEqual(slot.sounds,[reward.echoSound]);
        assert.equal(slot.file,'assets/'+reward.echoSound+'.wav');
        files.add(slot.file);
        if (rulesOnly) continue;
        const bytes=readFileSync(new URL('../'+slot.file,import.meta.url));
        assert.equal(bytes.toString('ascii',0,4),'RIFF');
        assert.equal(bytes.toString('ascii',8,12),'WAVE');
        assert.equal(bytes.readUInt16LE(20),1);
        assert.equal(bytes.readUInt16LE(22),2);
        assert.equal(bytes.readUInt32LE(24),44100);
        assert.equal(bytes.readUInt16LE(34),16);
        assert.equal(bytes.readUInt32LE(40),bytes.length-44);
        const seconds=(bytes.length-44)/bytes.readUInt32LE(28);
        assert.ok(reward.bossId==='bell'?seconds>2:seconds>0.5 && seconds<1);
        let peak=0, stereo=false;
        for(let i=44;i<bytes.length;i+=4){
            const left=bytes.readInt16LE(i),right=bytes.readInt16LE(i+2);
            peak=Math.max(peak,Math.abs(left),Math.abs(right));
            if(left!==right)stereo=true;
        }
        assert.ok(peak>10000 && peak<32000);
        assert.ok(stereo);
        takes.add(bytes.subarray(2048,4096).toString('base64'));
    }
    assert.equal(files.size,6);
    if (!rulesOnly) assert.equal(takes.size,6);
});
