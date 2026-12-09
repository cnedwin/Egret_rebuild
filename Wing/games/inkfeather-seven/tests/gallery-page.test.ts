import test from 'node:test';
import assert from 'node:assert/strict';
import { galleryPage } from '../src/galleryPage.ts';

test('翼谱保留已展示的图页，六张剑招到齐后一次提交，新选择淘汰旧详情', async()=>{
  const shown:string[]=[], pages=galleryPage(()=>true);
  let complete!:()=>void;
  const art=new Promise<void>(ok=>{complete=ok;});
  pages.show(false,()=>art,()=>shown.push('剑招一'));
  pages.show(false,()=>art,()=>shown.push('剑招四'));
  assert.deepEqual(shown,[]);
  complete();await art;
  assert.deepEqual(shown,['剑招四']);
  pages.show(true,()=>assert.fail('热图页不应再请求资源'),()=>shown.push('强化'));
  assert.deepEqual(shown,['剑招四','强化']);
});

test('翻开合笔谱、切换语言或离开场景后，旧异步图页不会再次覆盖画面', async()=>{
  for(const action of ['book','language','back']) {
    let active=true, applied=0, complete!:()=>void;
    const pages=galleryPage(()=>active);
    const art=new Promise<void>(ok=>{complete=ok;});
    pages.show(false,()=>art,()=>applied++);
    if(action==='book') pages.cancel(); else active=false;
    complete();await art;
    assert.equal(applied,0,action);
  }
});
