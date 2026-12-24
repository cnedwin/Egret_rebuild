import assert from 'node:assert/strict';
import {test} from 'node:test';
import {cut,markOf} from '../src/softGearCut.ts';
import type {Piece} from '../src/softGearCut.ts';
import {kept} from '../src/softGearMesh.ts';

for(const piece of Object.keys(cut) as Piece[])test(`软装备 ${piece} 随附的网格可以直接使用`,t=>{
  const mesh=kept[piece];
  // 版型改过时游戏会现算，画面照样正确，只是安装包启动会慢几秒，所以这里只提醒。
  if(mesh?.mark!==markOf(piece))return t.skip('版型改过了：运行 node tests/soft-gear-mesh.mjs 重新生成网格，安装包启动会更快');
  // 每个点有位置六字节、法线三字节、颜色三字节，飘带另有骨骼八字节；每个三角形六字节。
  const bytes=mesh.vertices*(mesh.jointed?20:12)+mesh.faces*6;
  assert.equal(mesh.data.replace(/=+$/,'').length,Math.ceil(bytes*4/3),'网格数据不完整');
});
