import test from 'node:test';
import assert from 'node:assert/strict';
import {catalog} from '../src/data.ts';
import {duelButtonSize,phoneTheme,shoreLabelWidth,wrapText} from '../src/interfaceLayout.ts';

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

test('折行：中文行首不落句读，末行不剩一两个字；英文末行不只剩一个字母；每行不超过给定字数',()=>{
  const forms=catalog.swordForms,shores=catalog.arenas;
  // Each text with the widths the screens wrap it at: descriptions, names, chart notes and the chart's form + note.
  const texts:[string,string,number[]][]=[
    ...forms.map(f=>[f.descZh,f.descEn,[11,12,16,22,23,34]] as [string,string,number[]]),
    ...forms.map(f=>[f.nameZh,f.nameEn,[12,18]] as [string,string,number[]]),
    ...shores.map(s=>[s.noteZh,s.noteEn,[14,29]] as [string,string,number[]]),
    ...shores.map(s=>[s.nameZh,s.nameEn,[12]] as [string,string,number[]]),
    ...forms.flatMap(f=>shores.map(s=>[f.nameZh+' · '+s.noteZh,f.nameEn+' · '+s.noteEn,[14,29]] as [string,string,number[]]))
  ];
  for(const [zh,en,widths] of texts)for(const width of widths){
    const lines=wrapText(zh,width,false).split('\n');
    for(const line of lines)assert.ok(Array.from(line).length<=width,zh+' / '+width);
    for(const line of lines.slice(1))assert.doesNotMatch(line,/^[，。、；：！？）」』》]/,zh);
    if(lines.length>1)assert.ok(Array.from(lines.at(-1)!).length>=3,zh+' / '+width);
    assert.equal(lines.join(''),zh);
    const english=wrapText(en,width,true).split('\n');
    for(const line of english)assert.ok(line.length<=width || !line.includes(' '),en+' / '+width);
    assert.equal(english.join(' '),en);
  }
  assert.equal(wrapText('跨出积水尺线，等交叉的两刺落完。',14,false),'跨出积水尺线，等交叉的两刺\n落完。');
  assert.equal(wrapText('Perfect parry (L) → J',19,true),'Perfect parry (L)\n→ J');
});
