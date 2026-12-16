import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { firstStreet } from './fixture.ts';
import { content } from '../src/data.ts';
import { state } from '../src/state.ts';
import { isOriginalPrint } from '../src/scenes/prints.ts';
import { makeKeeper } from '../src/scenes/keeper-paper.ts';
import { makePuppet } from '../src/scenes/folded-cast.ts';

const idle={count:0,row:-1,locked:false,tension:0};

// 只记录实际挂载的绘图层和原生动作，无需渲染器或解码图片。
function stage(id:string,source:string,asset=source){
  const actor={id},actions:string[]=[],nodes:{scaleY:number}[]=[];
  let cuts=0;
  const game={world:{},sprite(draw?:unknown){
    if(draw)cuts++;
    const layer={scaleY:1};
    nodes.push(layer);
    return layer;
  }};
  const wing={slots:{[id]:source},asset:()=>asset,
    slot2d(slot:string){assert.equal(slot,id);return actor;},
    act(target:unknown,name:string){assert.equal(target,actor);actions.push(name);}
  };
  return {game:game as unknown as Parameters<typeof makeKeeper>[0],
    wing:wing as unknown as Parameters<typeof makeKeeper>[1],actor,actions,nodes,cuts:()=>cuts};
}

test('本地与预览原稿均匹配，同名外部图、换槽、骨骼和空资源不匹配',()=>{
  const {slots}=JSON.parse(readFileSync(new URL('../slots.json',import.meta.url),'utf8'));
  const cast=slots.filter(({id}:{id:string})=>/^(hero|imp|boss)-/.test(id));
  assert.equal(cast.length,12);
  for(const {id,file,url} of cast){
    assert.ok(isOriginalPrint(stage(id,'./'+file,url+'?v=8#frame').wing,id),id);
    assert.ok(isOriginalPrint(stage(id,new URL('../'+file,import.meta.url).href).wing,id));
    for(const other of ['skins/'+file,'https://skins.invalid/'+file,'assets/other.png','assets/'+id+'.skel','blob:replacement','']){
      assert.equal(isOriginalPrint(stage(id,file,other).wing,id),false,other);
      assert.equal(isOriginalPrint(stage(id,other,url).wing,id),false,other);
    }
  }
});

test('同槽换守灯人后不挂旧袖、发带或掌花，仍调用原生发射动作',()=>{
  firstStreet();
  const saved=content.hero;
  try {
    for(const hero of Object.values(content.heroes)){
      content.hero=hero;
      for(const original of [true,false]){
        const s=stage(hero.slot,original?'assets/'+hero.slot+'.png':'skins/new.png');
        const keeper=makeKeeper(s.game,s.wing,()=>{});
        keeper.launch();
        keeper.update(.016,0,0,0,idle);
        assert.ok(s.nodes[1].scaleY<1);
        keeper.beat();
        keeper.update(.016,1,0,0,{...idle,locked:true});
        assert.deepEqual(s.actions,['attack']);
        assert.equal(s.cuts()>0,original,hero.slot);
      }
    }
  } finally {content.hero=saved;}
});

test('同槽骨骼替身不挂旧眼睛、铃铛、裂纹或甲片，原生演员与受击回弹保留',()=>{
  firstStreet();
  for(const def of Object.values(content.enemies)){
    const e={...state.enemies[0],kind:def.id,hp:1,maxHp:def.hp,armor:0};
    for(const original of [true,false]){
      const s=stage(def.slot,original?'assets/'+def.slot+'.png':'actors/rig.json');
      const puppet=makePuppet(s.game,s.wing,s.game.world,e,0,()=>{});
      assert.equal(puppet.actor,s.actor);
      puppet.struck(1);
      puppet.pose(0,.33,idle);
      assert.ok(s.nodes[0].scaleY<1);
      puppet.pose(.33,.016,idle);
      assert.equal(s.nodes[0].scaleY,1);
      assert.equal(s.cuts()>0,original,def.id);
    }
  }
});
