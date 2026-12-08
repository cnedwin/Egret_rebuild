import test from 'node:test';
import assert from 'node:assert/strict';
import {catalog} from '../src/data.ts';
import {duelButtonSize,phoneTheme,shoreLabelWidth} from '../src/interfaceLayout.ts';

const phones=[[568,320],[667,375],[844,390]];
type Target={x:number;y:number;width:number;height:number};
function checkTargets(targets:Target[],scale:number) {
  for(const [index,a] of targets.entries()){
    assert.ok(Math.min(a.width,a.height)*scale>=44);
    for(const b of targets.slice(0,index)){
      assert.ok(Math.abs(a.x-b.x)>=(a.width+b.width)/2 || Math.abs(a.y-b.y)>=(a.height+b.height)/2);
    }
  }
}

test('横屏读字：注释至少 12 CSS 像素，正文至少 14，主操作大于次要操作',()=>{
  for(const [w,h] of phones){
    const scale=Math.min(w/960,h/540),{font,height}=phoneTheme(scale);
    assert.ok(font.caption*scale>=12 && font.body*scale>=14);
    assert.ok(height.primary>height.secondary && height.primary>height.text);
    assert.ok(Math.min(height.secondary,height.text)*scale>=44);
  }
});

test('六岸的中英文标签和四个战斗热区在任一键领亮时均独立可点',()=>{
  for(const [w,h] of phones){
    const scale=Math.min(w/960,h/540),touch=phoneTheme(scale).height.secondary;
    for(const english of [false,true]){
      checkTargets(catalog.arenas.map(({chartMarker:[,,x,y]})=>({x,y,width:shoreLabelWidth(english),height:touch})),scale);
    }
    for(const lead of catalog.touchButtons){
      checkTargets(catalog.touchButtons.map(({id,x,y,r})=>{
        const size=duelButtonSize(r,id===lead.id,false,touch);
        return {x,y,width:size,height:size};
      }),scale);
    }
  }
});
