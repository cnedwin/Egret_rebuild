import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {packagedArt} from '../src/data.ts';

const config=JSON.parse(readFileSync(new URL('../wing.game.json',import.meta.url),'utf8'));
const tables=JSON.parse(readFileSync(new URL('../tables.json',import.meta.url),'utf8'));
const slots=config.slots.filter((s:{file?:string})=>/\.(?:png|jpg)$/.test(s.file??''));

test('三地图签、工票、复鸣旧画、十枚操作图签与装备蓝图均有独立图槽',()=>{
  const expected=['bg-front','bg-home','bg-manifest','icon'];
  expected.push('bg-ending','decal-hole','decal-step');
  for(const control of ['exit','secure','roll','crouch','fire','reload','use','bag','chart','pause'])
    expected.push('hud-'+control);
  for(const table of ['maps','upgrades','weapons','loot','salvagers']){
    for(const row of tables[table].rows)expected.push(row.cardArt);
  }
  for(const id of expected){
    const matches=slots.filter((slot:{id:string})=>slot.id===id);
    assert.equal(matches.length,1,id);
    assert.equal(matches[0].kind,'sprite2d',id);
    assert.match(matches[0].file,new RegExp('^assets/'+id+'\\.(?:png|jpg)$'),id);
  }
});

// Without a picture from Wing, `art` (scenes/paper.ts) loads the packaged file by this same name.
test('每个图槽随附的文件就是代码在没有替换图时读取的文件',()=>{
  const listed=JSON.parse(readFileSync(new URL('../slots.json',import.meta.url),'utf8')).slots;
  for(const slot of [...config.slots,...listed])if(slot.kind==='sprite2d')assert.equal(slot.file,packagedArt(slot.id),slot.id);
});

// Wing 的隔离副本只分发规则与配置。完整工程中仍逐件读取原画，缺少任何一张都会报错。
test('随工程分发的原画使用 Wing 可读取的八位非交错 PNG 或基线 JPEG',{
  skip:existsSync(new URL('../assets/',import.meta.url))?false:'规则副本不含原画目录'
},()=>{
  for(const slot of slots){
    const data=readFileSync(new URL('../'+slot.file,import.meta.url));
    // 不透明的大图存成 JPEG：文件头 FF D8 FF，结尾 FF D9。
    if(slot.file.endsWith('.jpg')){
      assert.deepEqual([...data.subarray(0,3)],[0xff,0xd8,0xff],slot.id);
      assert.deepEqual([...data.subarray(-2)],[0xff,0xd9],slot.id);
      // Its frame is baseline (SOF0) with eight-bit samples.
      let frame=-1;
      for(let offset=2;offset+4<=data.length && data[offset]===0xff;offset+=2+data.readUInt16BE(offset+2)){
        const marker=data[offset+1];
        if(marker>=0xc0 && marker<=0xcf && ![0xc4,0xc8,0xcc].includes(marker)){frame=offset;break;}
        if(marker===0xda)break;
      }
      assert.ok(frame>0,slot.id);
      assert.equal(data[frame+1],0xc0,slot.id);
      assert.equal(data[frame+4],8,slot.id);
      continue;
    }
    assert.equal(data.readUInt32BE(0),0x89504e47,slot.id);
    if(slot.id==='icon')assert.equal(data.readUInt32BE(16),data.readUInt32BE(20));
    assert.equal(data[24],8,slot.id);
    assert.ok([2,6].includes(data[25]),slot.id);
    assert.deepEqual([...data.subarray(26,29)],[0,0,0],slot.id);
    const chunks:string[]=[];
    for(let offset=8;offset<data.length;){
      const name=data.toString('ascii',offset+4,offset+8);
      assert.ok(['IHDR','IDAT','IEND','sRGB','gAMA','cHRM'].includes(name),slot.id+' / '+name);
      chunks.push(name);
      offset+=12+data.readUInt32BE(offset);
      assert.ok(offset<=data.length,slot.id);
    }
    assert.equal(chunks[0],'IHDR',slot.id);
    assert.ok(chunks.includes('IDAT'),slot.id);
    assert.equal(chunks.at(-1),'IEND',slot.id);
  }
});
